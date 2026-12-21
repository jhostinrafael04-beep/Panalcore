from __future__ import annotations

import ctypes
import errno
import logging
from logging.handlers import RotatingFileHandler
import os
import re
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import psutil

from core.almacenamiento import AlmacenamientoMemoria
from core.extractores import extraer_documento
from core.permisos import GestorPermisos, es_windows

LOG_OMITIDOS_NOMBRE = "bibliotecaria_omitidos.log"
LOG_OMITIDOS_MAX_BYTES = 2 * 1024 * 1024
LOG_OMITIDOS_BACKUPS = 2
LOG_OMITIDOS_MAX_TEXTO = 1024
_TAMANO_LOTE_COMMIT = 40
_INTERVALO_EMISION_SEG = 0.12

_ERRNOS_PERMISO_O_BLOQUEO = frozenset(
    {
        errno.EACCES,
        errno.EPERM,
        getattr(errno, "EBUSY", -1),
        getattr(errno, "ETXTBSY", -1),
    }
)
_WINERRORS_PERMISO_O_BLOQUEO = frozenset({5, 32, 33})
_RE_CONTROL_CHARS = re.compile(r"[\x00-\x1f\x7f\u2028\u2029]+")

_logger_lock = threading.Lock()


def _obtener_logger_omitidos(ruta_log: Path | None = None) -> logging.Logger:
    """Crea o reutiliza un logger rotativo para registrar archivos omitidos."""
    destino = (ruta_log or Path(LOG_OMITIDOS_NOMBRE)).resolve()
    nombre_logger = f"bibliotecaria.omitidos.{os.path.normcase(str(destino))}"
    with _logger_lock:
        logger = logging.getLogger(nombre_logger)
        if not logger.handlers:
            logger.setLevel(logging.WARNING)
            logger.propagate = False
            try:
                destino.parent.mkdir(parents=True, exist_ok=True)
                handler = RotatingFileHandler(
                    destino,
                    maxBytes=LOG_OMITIDOS_MAX_BYTES,
                    backupCount=LOG_OMITIDOS_BACKUPS,
                    encoding="utf-8",
                )
                handler.setFormatter(
                    logging.Formatter("%(asctime)s | %(message)s", datefmt="%Y-%m-%d %H:%M:%S")
                )
                logger.addHandler(handler)
            except OSError:
                logger.addHandler(logging.NullHandler())
        return logger


def _sanitizar_texto_log(valor: str, max_len: int = LOG_OMITIDOS_MAX_TEXTO) -> str:
    """Neutraliza caracteres de control/saltos de linea y acota longitud en el log."""
    limpio = _RE_CONTROL_CHARS.sub(" ", valor).strip()
    if len(limpio) > max_len:
        return f"{limpio[: max_len - 3]}..."
    return limpio


def _normalizar_ruta(ruta: str | Path) -> str:
    return os.path.normcase(os.path.normpath(os.fspath(ruta)))


def _es_error_permiso_o_bloqueo(exc: BaseException) -> bool:
    """Determina si una excepcion corresponde a falta de permisos o archivo en uso."""
    if isinstance(exc, PermissionError):
        return True
    if isinstance(exc, OSError):
        if exc.errno in _ERRNOS_PERMISO_O_BLOQUEO:
            return True
        winerror = getattr(exc, "winerror", None)
        if winerror in _WINERRORS_PERMISO_O_BLOQUEO:
            return True
    return False


@dataclass(frozen=True)
class EstadoIndexacion:
    activo: bool
    archivos_indexados: int
    archivos_procesados: int
    errores_omitidos: int
    carpeta_actual: str
    mensaje: str
    sin_cambios: int = 0
    sin_permiso: int = 0
    error_lectura: int = 0


def obtener_unidades_locales() -> list[Path]:
    """Detecta todas las unidades locales disponibles usando psutil y fallback de Windows."""
    unidades: list[Path] = []
    vistas: set[str] = set()

    try:
        for particion in psutil.disk_partitions(all=False):
            opciones = (particion.opts or "").lower()
            if "cdrom" in opciones or not particion.fstype:
                continue
            punto = Path(particion.mountpoint)
            clave = os.path.normcase(str(punto))
            if clave not in vistas and punto.exists():
                vistas.add(clave)
                unidades.append(punto)
    except (PermissionError, OSError):
        pass

    if es_windows():
        try:
            get_drive_type = ctypes.windll.kernel32.GetDriveTypeW
            for letra in "ABCDEFGHIJKLMNOPQRSTUVWXYZ":
                raiz = f"{letra}:\\"
                if get_drive_type(raiz) == 3:
                    clave = os.path.normcase(raiz)
                    if clave not in vistas:
                        vistas.add(clave)
                        unidades.append(Path(raiz))
        except (AttributeError, OSError):
            pass
    elif not unidades:
        unidades.append(Path.home())

    return unidades


def obtener_carpetas_prioritarias() -> list[Path]:
    """Devuelve primero las carpetas del usuario: Escritorio, Documentos, Descargas, Imagenes y OneDrive."""
    home = Path.home()
    candidatas: list[Path] = []
    for env_var in ("OneDrive", "OneDriveConsumer", "OneDriveCommercial"):
        valor = os.environ.get(env_var)
        if valor:
            candidatas.append(Path(valor))

    nombres = [
        "Desktop", "Escritorio",
        "Documents", "Documentos",
        "Downloads", "Descargas",
        "Pictures", "Imagenes", "Imágenes",
        "OneDrive",
    ]
    candidatas.extend(home / nombre for nombre in nombres)

    resultado: list[Path] = []
    vistas: set[str] = set()
    for ruta in candidatas:
        try:
            if ruta.is_dir():
                clave = _normalizar_ruta(ruta)
                if clave not in vistas:
                    vistas.add(clave)
                    resultado.append(ruta)
        except (PermissionError, OSError):
            continue
    return resultado


class IndexadorArchivos:
    """Indexa en segundo plano sin congelar la interfaz grafica."""

    def __init__(
        self,
        almacenamiento: AlmacenamientoMemoria,
        permisos: GestorPermisos,
        al_actualizar: Callable[[EstadoIndexacion], None] | None = None,
        ruta_log_omitidos: str | Path | None = None,
    ) -> None:
        self.almacenamiento = almacenamiento
        self.permisos = permisos
        self.al_actualizar = al_actualizar
        self.ruta_log_omitidos = Path(ruta_log_omitidos) if ruta_log_omitidos else Path(LOG_OMITIDOS_NOMBRE)
        self._logger_omitidos = _obtener_logger_omitidos(self.ruta_log_omitidos)
        self._detener = threading.Event()
        self._hilo: threading.Thread | None = None
        self._lock = threading.Lock()
        self._control_lock = threading.Lock()
        self._estado = EstadoIndexacion(
            activo=False,
            archivos_indexados=almacenamiento.contar_documentos(),
            archivos_procesados=0,
            errores_omitidos=0,
            carpeta_actual="",
            mensaje="En espera",
            sin_cambios=0,
            sin_permiso=0,
            error_lectura=0,
        )

    def estado_actual(self) -> EstadoIndexacion:
        with self._lock:
            return self._estado

    @staticmethod
    def _formatear_mensaje(
        base: str,
        sin_cambios: int,
        sin_permiso: int,
        error_lectura: int,
    ) -> str:
        if sin_cambios == 0 and sin_permiso == 0 and error_lectura == 0:
            return base
        return (
            f"{base} (sin cambios: {sin_cambios} | "
            f"sin permiso: {sin_permiso} | "
            f"error lectura: {error_lectura})"
        )

    def _registrar_omitido(self, categoria: str, ruta: str | Path, motivo: str) -> None:
        ruta_limpia = _sanitizar_texto_log(str(ruta))
        motivo_limpio = _sanitizar_texto_log(motivo)
        self._logger_omitidos.warning("%s | %s | %s", categoria, ruta_limpia, motivo_limpio)

    def _manejar_error_archivo(
        self,
        exc: BaseException,
        ruta: str | Path,
        etapa: str,
        sin_permiso: int,
        error_lectura: int,
    ) -> tuple[int, int]:
        if _es_error_permiso_o_bloqueo(exc):
            sin_permiso += 1
            self._registrar_omitido("sin_permiso", ruta, f"{etapa} bloqueado/sin permiso: {exc}")
        else:
            error_lectura += 1
            self._registrar_omitido("error_lectura", ruta, f"Error en {etapa}: {exc}")
        return sin_permiso, error_lectura

    def _emitir_estado(
        self,
        activo: bool,
        carpeta_actual: str,
        mensaje_base: str,
        procesados: int,
        sin_cambios: int,
        sin_permiso: int,
        error_lectura: int,
    ) -> None:
        errores_totales = sin_permiso + error_lectura
        mensaje = self._formatear_mensaje(mensaje_base, sin_cambios, sin_permiso, error_lectura)
        estado = EstadoIndexacion(
            activo=activo,
            archivos_indexados=self.almacenamiento.contar_documentos(),
            archivos_procesados=procesados,
            errores_omitidos=errores_totales,
            carpeta_actual=carpeta_actual,
            mensaje=mensaje,
            sin_cambios=sin_cambios,
            sin_permiso=sin_permiso,
            error_lectura=error_lectura,
        )
        with self._lock:
            self._estado = estado
        if self.al_actualizar is not None:
            try:
                self.al_actualizar(estado)
            except Exception:
                pass

    def esta_corriendo(self) -> bool:
        with self._control_lock:
            return self._hilo is not None and self._hilo.is_alive()

    def detener(self, timeout: float = 3.0) -> None:
        with self._control_lock:
            self._detener.set()
            hilo = self._hilo
        if hilo is not None and hilo.is_alive():
            hilo.join(timeout=timeout)

    def _iniciar_hilo_escaneo(self, raices: list[Path], forzar_reindex: bool, nombre_hilo: str) -> None:
        with self._control_lock:
            hilo_previo = self._hilo
            if hilo_previo is not None and hilo_previo.is_alive():
                self._detener.set()
                hilo_previo.join(timeout=2.0)
            self._detener.clear()
            self._hilo = threading.Thread(
                target=self._ejecutar_escaneo,
                args=(raices, forzar_reindex),
                name=nombre_hilo,
                daemon=True,
            )
            self._hilo.start()

    def iniciar_escaneo_pc(self, forzar_reindex: bool = False) -> None:
        raices = self._construir_lista_raices()
        self._iniciar_hilo_escaneo(raices, forzar_reindex, "BibliotecariaIndexador")

    def indexar_carpeta(self, carpeta: str | Path, forzar_reindex: bool = False) -> None:
        self._iniciar_hilo_escaneo([Path(carpeta)], forzar_reindex, "BibliotecariaCarpeta")

    def _construir_lista_raices(self) -> list[Path]:
        candidatas: list[Path] = []
        candidatas.extend(obtener_carpetas_prioritarias())
        candidatas.extend(Path(manual) for manual in self.permisos.obtener_rutas_manuales())
        candidatas.extend(obtener_unidades_locales())

        raices: list[Path] = []
        vistas: set[str] = set()
        for ruta in candidatas:
            clave = _normalizar_ruta(ruta)
            if clave not in vistas:
                vistas.add(clave)
                raices.append(ruta)
        return raices

    def _ejecutar_escaneo(self, raices: list[Path], forzar_reindex: bool) -> None:
        procesados = 0
        sin_cambios = 0
        sin_permiso = 0
        error_lectura = 0
        lote_sin_commit = 0
        visitadas: set[str] = set()
        excluidas = frozenset(_normalizar_ruta(r) for r in self.permisos.obtener_rutas_excluidas())
        max_bytes = self.permisos.max_bytes_lectura()
        usar_ocr = self.permisos.ocr_habilitado()
        normcase = os.path.normcase
        normpath = os.path.normpath
        ultimo_emit = 0.0

        self.permisos.registrar_evento(
            "INFO",
            f"Inicio de indexación ({len(raices)} raíces, forzar={forzar_reindex})",
        )
        self._emitir_estado(True, "", "Indexando…", procesados, sin_cambios, sin_permiso, error_lectura)

        try:
            for raiz in raices:
                if self._detener.is_set():
                    break
                pila: list[str] = [os.fspath(raiz)]
                while pila and not self._detener.is_set():
                    dirpath = pila.pop()
                    clave_dir = normcase(normpath(dirpath))
                    if clave_dir in visitadas or clave_dir in excluidas:
                        continue
                    visitadas.add(clave_dir)

                    subdirectorios: list[str] = []
                    try:
                        with os.scandir(dirpath) as entradas:
                            ahora = time.monotonic()
                            if ahora - ultimo_emit >= _INTERVALO_EMISION_SEG:
                                ultimo_emit = ahora
                                self._emitir_estado(
                                    True,
                                    dirpath,
                                    "Indexando…",
                                    procesados,
                                    sin_cambios,
                                    sin_permiso,
                                    error_lectura,
                                )
                            for entry in entradas:
                                if self._detener.is_set():
                                    break
                                ruta_str = entry.path
                                try:
                                    if entry.is_dir(follow_symlinks=False):
                                        clave_sub = normcase(normpath(ruta_str))
                                        if clave_sub not in visitadas and clave_sub not in excluidas:
                                            subdirectorios.append(ruta_str)
                                        continue
                                    if not entry.is_file(follow_symlinks=False):
                                        continue
                                    st = entry.stat(follow_symlinks=False)
                                except OSError as exc:
                                    sin_permiso, error_lectura = self._manejar_error_archivo(
                                        exc, ruta_str, "stat", sin_permiso, error_lectura
                                    )
                                    continue

                                if not forzar_reindex and not self.almacenamiento.necesita_reindexar(
                                    ruta_str,
                                    int(st.st_size),
                                    float(st.st_mtime),
                                ):
                                    sin_cambios += 1
                                    procesados += 1
                                    continue

                                ruta_archivo = Path(ruta_str)
                                try:
                                    doc = extraer_documento(
                                        ruta_archivo,
                                        stat_info=st,
                                        max_bytes=max_bytes,
                                        usar_ocr=usar_ocr,
                                    )
                                except Exception as exc:
                                    sin_permiso, error_lectura = self._manejar_error_archivo(
                                        exc, ruta_str, "extracción", sin_permiso, error_lectura
                                    )
                                    continue

                                if doc is None:
                                    error_lectura += 1
                                    self._registrar_omitido(
                                        "error_lectura",
                                        ruta_str,
                                        "Archivo corrupto, vacío, formato no legible o extractor devolvió None",
                                    )
                                    continue

                                try:
                                    self.almacenamiento.guardar_documento(doc, hacer_commit=False)
                                    lote_sin_commit += 1
                                    procesados += 1
                                    if lote_sin_commit >= _TAMANO_LOTE_COMMIT:
                                        self.almacenamiento.confirmar_lote()
                                        lote_sin_commit = 0
                                        ultimo_emit = time.monotonic()
                                        self._emitir_estado(
                                            True,
                                            dirpath,
                                            "Indexando…",
                                            procesados,
                                            sin_cambios,
                                            sin_permiso,
                                            error_lectura,
                                        )
                                except Exception as exc:
                                    sin_permiso, error_lectura = self._manejar_error_archivo(
                                        exc, ruta_str, "guardado", sin_permiso, error_lectura
                                    )
                    except OSError as err:
                        ruta_err = getattr(err, "filename", None) or dirpath
                        sin_permiso, error_lectura = self._manejar_error_archivo(
                            err, ruta_err, "acceso a carpeta", sin_permiso, error_lectura
                        )
                        continue

                    if subdirectorios:
                        pila.extend(reversed(subdirectorios))
        finally:
            if lote_sin_commit > 0:
                try:
                    self.almacenamiento.confirmar_lote()
                except Exception:
                    pass
            estado_final = "Detenida" if self._detener.is_set() else "Al día"
            self._emitir_estado(
                False,
                "",
                estado_final,
                procesados,
                sin_cambios,
                sin_permiso,
                error_lectura,
            )
            self.permisos.registrar_evento(
                "INFO",
                f"Indexación finalizada ({estado_final}): procesados={procesados}, "
                f"sin_cambios={sin_cambios}, sin_permiso={sin_permiso}, error_lectura={error_lectura}",
            )
