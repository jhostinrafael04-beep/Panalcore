from __future__ import annotations

import ctypes
import os
import sys
import threading
import tkinter as tk
from pathlib import Path
from tkinter import filedialog, messagebox, ttk

if not getattr(sys, "frozen", False):
    _RAIZ_MODULO = str(Path(__file__).resolve().parent.parent)
    if _RAIZ_MODULO not in sys.path:
        sys.path.insert(0, _RAIZ_MODULO)

try:
    import pystray
except ImportError:
    pystray = None  # type: ignore[assignment]

try:
    from PIL import Image, ImageDraw, ImageTk
except ImportError:
    Image = None  # type: ignore[assignment]
    ImageDraw = None  # type: ignore[assignment]
    ImageTk = None  # type: ignore[assignment]

from core.almacenamiento import AlmacenamientoMemoria, ResultadoBusqueda
from core.identidad import GestorIdentidad, NOMBRE_APP, obtener_directorio_base, obtener_ruta_recurso
from core.indexador import EstadoIndexacion, IndexadorArchivos
from core.permisos import GestorPermisos, asegurar_privilegios_admin, es_windows

COLOR_FONDO = "#11131a"
COLOR_PANEL = "#181c26"
COLOR_TARJETA = "#202636"
COLOR_BORDE = "#2f384f"
COLOR_TEXTO = "#e9edf5"
COLOR_MUTED = "#9aa5be"
COLOR_ACENTO = "#4f8cff"
COLOR_ACENTO_HOVER = "#6aa0ff"
COLOR_VERDE = "#39d98a"
COLOR_TRANSPARENTE = "#010203"
COLOR_TRANSPARENTE_RGB = (1, 2, 3)
TAMANO_BURBUJA = 46
FACTOR_SUPERSAMPLE = 4


def _ocultar_consola_windows() -> None:
    if not es_windows():
        return
    try:
        hwnd = ctypes.windll.kernel32.GetConsoleWindow()
        if hwnd:
            ctypes.windll.user32.ShowWindow(hwnd, 0)
    except (AttributeError, OSError):
        pass


def _filtro_lanczos() -> int:
    if Image is None:
        return 0
    resampling = getattr(Image, "Resampling", None)
    if resampling is not None:
        return resampling.LANCZOS
    return Image.LANCZOS  # type: ignore[attr-defined]


def _obtener_ruta_asset(nombre_archivo: str) -> Path:
    """Resuelve assets/ usando sys._MEIPASS cuando la app está congelada."""
    if getattr(sys, "frozen", False):
        base_meipass = getattr(sys, "_MEIPASS", None)
        if base_meipass:
            candidata = Path(base_meipass) / "assets" / nombre_archivo
            if candidata.exists():
                return candidata
    return obtener_ruta_recurso(os.path.join("assets", nombre_archivo))


def _crear_icono_fallback(tamano: int = 256):
    img = Image.new("RGBA", (tamano, tamano), (0, 0, 0, 0))
    if ImageDraw is not None:
        dibujo = ImageDraw.Draw(img)
        margen = max(2, tamano // 32)
        dibujo.ellipse(
            (margen, margen, tamano - margen, tamano - margen),
            fill=(79, 140, 255, 255),
            outline=(233, 237, 245, 230),
            width=max(2, tamano // 24),
        )
        cx = tamano // 2
        cy = tamano // 2
        r_lupa = tamano // 6
        dibujo.ellipse(
            (cx - r_lupa - 6, cy - r_lupa - 6, cx + r_lupa - 6, cy + r_lupa - 6),
            outline=(255, 255, 255, 255),
            width=max(3, tamano // 18),
        )
        dibujo.line(
            (cx + r_lupa // 2 - 4, cy + r_lupa // 2 - 4, cx + r_lupa + tamano // 8, cy + r_lupa + tamano // 8),
            fill=(255, 255, 255, 255),
            width=max(3, tamano // 18),
        )
    return img


def _cargar_imagen_app_rgba():
    """Carga assets/app_icon.png en formato RGBA o crea fallback en memoria."""
    if Image is None:
        return None
    ruta_png = _obtener_ruta_asset("app_icon.png")
    if ruta_png.exists():
        try:
            with Image.open(ruta_png) as img:
                return img.convert("RGBA")
        except OSError:
            pass
    return _crear_icono_fallback(256)


def _crear_icono_circular(tamano: int, supersample: int = FACTOR_SUPERSAMPLE, para_color_clave: bool = False):
    """Genera un icono circular suave con supersampling 4x y LANCZOS."""
    base_rgba = _cargar_imagen_app_rgba()
    if base_rgba is None or Image is None or ImageDraw is None:
        return None

    filtro = _filtro_lanczos()
    tam_hi = tamano * supersample
    borde_px = max(2, supersample)
    diam_int = tam_hi - (borde_px * 2)

    lienzo = Image.new("RGBA", (tam_hi, tam_hi), (0, 0, 0, 0))
    fondo_circulo = Image.new("RGBA", (tam_hi, tam_hi), (24, 28, 38, 255))
    mascara_ext = Image.new("L", (tam_hi, tam_hi), 0)
    ImageDraw.Draw(mascara_ext).ellipse((0, 0, tam_hi - 1, tam_hi - 1), fill=255)
    lienzo.paste(fondo_circulo, (0, 0), mascara_ext)

    icono_ajustado = base_rgba.resize((diam_int, diam_int), filtro)
    mascara_int = Image.new("L", (diam_int, diam_int), 0)
    ImageDraw.Draw(mascara_int).ellipse((0, 0, diam_int - 1, diam_int - 1), fill=255)
    lienzo.paste(icono_ajustado, (borde_px, borde_px), mascara_int)

    dibujo_borde = ImageDraw.Draw(lienzo)
    dibujo_borde.ellipse(
        (borde_px // 2, borde_px // 2, tam_hi - 1 - borde_px // 2, tam_hi - 1 - borde_px // 2),
        outline=(210, 224, 255, 220),
        width=max(2, supersample),
    )

    resultado = lienzo.resize((tamano, tamano), filtro)
    if not para_color_clave:
        return resultado

    salida = Image.new("RGB", (tamano, tamano), COLOR_TRANSPARENTE_RGB)
    pixeles = resultado.load()
    pix_salida = salida.load()
    for y in range(tamano):
        for x in range(tamano):
            r, g, b, a = pixeles[x, y]
            if a >= 128:
                # Mezcla suave contra el fondo del borde para evitar halos dentados
                af = a / 255.0
                br = int(r * af + 24 * (1.0 - af))
                bg = int(g * af + 28 * (1.0 - af))
                bb = int(b * af + 38 * (1.0 - af))
                pix_salida[x, y] = (br, bg, bb)
            else:
                pix_salida[x, y] = COLOR_TRANSPARENTE_RGB
    return salida


def _cargar_icono_tray():
    """Carga assets/app_icon.png usando sys._MEIPASS cuando está congelada; fallback circular."""
    return _crear_icono_circular(tamano=64, supersample=FACTOR_SUPERSAMPLE, para_color_clave=False)


def _aplicar_icono_ventana(ventana: tk.Misc) -> None:
    """Aplica assets/app_icon.ico y assets/app_icon.png a la ventana."""
    if es_windows():
        ruta_ico = _obtener_ruta_asset("app_icon.ico")
        if ruta_ico.exists():
            try:
                ventana.iconbitmap(default=str(ruta_ico))  # type: ignore[attr-defined]
            except tk.TclError:
                pass
    if ImageTk is not None:
        icono_img = _crear_icono_circular(tamano=64, supersample=2, para_color_clave=False)
        if icono_img is not None:
            try:
                foto = ImageTk.PhotoImage(icono_img)
                ventana._icono_ventana_ref = foto  # type: ignore[attr-defined]
                ventana.iconphoto(False, foto)  # type: ignore[attr-defined]
            except tk.TclError:
                pass


def _abrir_ruta(ruta: str, abrir_carpeta: bool = False) -> None:
    destino = os.path.dirname(ruta) if abrir_carpeta else ruta
    if not destino:
        return
    try:
        if hasattr(os, "startfile"):
            os.startfile(destino)  # type: ignore[attr-defined]
    except (OSError, AttributeError) as exc:
        messagebox.showerror(NOMBRE_APP, f"No se pudo abrir:\n{destino}\n\n{exc}")


class PanelBusqueda(tk.Toplevel):
    """Panel compacto y moderno en tema oscuro para búsqueda instantánea y control de indexación."""

    def __init__(self, app: "AplicacionBibliotecaria") -> None:
        super().__init__(app.root)
        self.app = app
        self.withdraw()
        self.title(NOMBRE_APP)
        self.geometry("700x520")
        self.minsize(560, 420)
        self.configure(bg=COLOR_FONDO)
        self.attributes("-topmost", True)
        _aplicar_icono_ventana(self)
        self.protocol("WM_DELETE_WINDOW", self.ocultar)

        self._after_busqueda: str | None = None
        self._resultados_actuales: list[ResultadoBusqueda] = []
        self._var_busqueda = tk.StringVar()
        self._var_modo = tk.StringVar(value="Todos")
        self._var_estado = tk.StringVar(value="Iniciando…")
        self._var_carpeta = tk.StringVar(value="")

        self._construir_ui()
        self._var_busqueda.trace_add("write", self._programar_busqueda)

    def _construir_ui(self) -> None:
        cabecera = tk.Frame(self, bg=COLOR_PANEL, padx=14, pady=10)
        cabecera.pack(fill=tk.X)

        titulo = tk.Label(
            cabecera,
            text="Bibliotecaria",
            bg=COLOR_PANEL,
            fg=COLOR_TEXTO,
            font=("Segoe UI", 13, "bold"),
        )
        titulo.pack(side=tk.LEFT)

        tk.Button(
            cabecera,
            text="Cerrar",
            bg="#3b2230",
            fg="#ff9cb0",
            activebackground="#562b40",
            activeforeground="#ffffff",
            relief=tk.FLAT,
            padx=10,
            pady=4,
            cursor="hand2",
            command=self.app.cerrar_aplicacion,
        ).pack(side=tk.RIGHT, padx=(6, 0))

        tk.Button(
            cabecera,
            text="Ocultar en bandeja",
            bg=COLOR_TARJETA,
            fg=COLOR_TEXTO,
            activebackground=COLOR_BORDE,
            activeforeground=COLOR_TEXTO,
            relief=tk.FLAT,
            padx=10,
            pady=4,
            cursor="hand2",
            command=self.app.ocultar_en_bandeja,
        ).pack(side=tk.RIGHT)

        zona_busqueda = tk.Frame(self, bg=COLOR_FONDO, padx=14, pady=10)
        zona_busqueda.pack(fill=tk.X)

        self.entrada = tk.Entry(
            zona_busqueda,
            textvariable=self._var_busqueda,
            bg=COLOR_PANEL,
            fg=COLOR_TEXTO,
            insertbackground=COLOR_TEXTO,
            relief=tk.FLAT,
            font=("Segoe UI", 11),
            highlightthickness=1,
            highlightbackground=COLOR_BORDE,
            highlightcolor=COLOR_ACENTO,
        )
        self.entrada.pack(side=tk.LEFT, fill=tk.X, expand=True, ipady=6, padx=(0, 8))
        self.entrada.bind("<Return>", lambda _e: self.ejecutar_busqueda())

        estilo = ttk.Style(self)
        estilo.theme_use("clam")
        estilo.configure(
            "Dark.TCombobox",
            fieldbackground=COLOR_PANEL,
            background=COLOR_TARJETA,
            foreground=COLOR_TEXTO,
            bordercolor=COLOR_BORDE,
            arrowcolor=COLOR_TEXTO,
        )
        self.combo_modo = ttk.Combobox(
            zona_busqueda,
            textvariable=self._var_modo,
            values=("Nombre", "Contenido", "Semántica", "Todos"),
            state="readonly",
            width=12,
            style="Dark.TCombobox",
        )
        self.combo_modo.pack(side=tk.RIGHT, ipady=4)
        self.combo_modo.bind("<<ComboboxSelected>>", lambda _e: self.ejecutar_busqueda())

        barra_acciones = tk.Frame(self, bg=COLOR_FONDO, padx=14, pady=0)
        barra_acciones.pack(fill=tk.X)

        tk.Button(
            barra_acciones,
            text="Agregar carpeta",
            bg=COLOR_TARJETA,
            fg=COLOR_TEXTO,
            activebackground=COLOR_BORDE,
            activeforeground=COLOR_TEXTO,
            relief=tk.FLAT,
            padx=10,
            pady=5,
            cursor="hand2",
            command=self._agregar_carpeta,
        ).pack(side=tk.LEFT, padx=(0, 8))

        tk.Button(
            barra_acciones,
            text="Reindexar todo el PC",
            bg=COLOR_ACENTO,
            fg="#ffffff",
            activebackground=COLOR_ACENTO_HOVER,
            activeforeground="#ffffff",
            relief=tk.FLAT,
            padx=12,
            pady=5,
            cursor="hand2",
            command=self.app.reindexar_todo,
        ).pack(side=tk.LEFT)

        cont_lista = tk.Frame(self, bg=COLOR_FONDO, padx=14, pady=10)
        cont_lista.pack(fill=tk.BOTH, expand=True)

        self.canvas = tk.Canvas(cont_lista, bg=COLOR_FONDO, highlightthickness=0)
        scrollbar = ttk.Scrollbar(cont_lista, orient=tk.VERTICAL, command=self.canvas.yview)
        self.frame_resultados = tk.Frame(self.canvas, bg=COLOR_FONDO)
        self._ventana_resultados = self.canvas.create_window((0, 0), window=self.frame_resultados, anchor="nw")
        self.canvas.configure(yscrollcommand=scrollbar.set)

        self.frame_resultados.bind(
            "<Configure>",
            lambda _e: self.canvas.configure(scrollregion=self.canvas.bbox("all")),
        )
        self.canvas.bind(
            "<Configure>",
            lambda e: self.canvas.itemconfigure(self._ventana_resultados, width=e.width),
        )
        self.canvas.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)
        scrollbar.pack(side=tk.RIGHT, fill=tk.Y)
        self.canvas.bind_all("<MouseWheel>", self._on_mousewheel)

        pie = tk.Frame(self, bg=COLOR_PANEL, padx=14, pady=8)
        pie.pack(fill=tk.X, side=tk.BOTTOM)

        tk.Label(
            pie,
            textvariable=self._var_estado,
            bg=COLOR_PANEL,
            fg=COLOR_VERDE,
            font=("Segoe UI", 9, "bold"),
            anchor="w",
        ).pack(fill=tk.X)
        tk.Label(
            pie,
            textvariable=self._var_carpeta,
            bg=COLOR_PANEL,
            fg=COLOR_MUTED,
            font=("Segoe UI", 8),
            anchor="w",
        ).pack(fill=tk.X)

    def _on_mousewheel(self, event: tk.Event) -> None:
        if self.winfo_viewable():
            try:
                self.canvas.yview_scroll(int(-1 * (event.delta / 120)), "units")
            except tk.TclError:
                pass

    def _cancelar_busqueda_pendiente(self) -> None:
        if self._after_busqueda is not None:
            try:
                self.after_cancel(self._after_busqueda)
            except tk.TclError:
                pass
            self._after_busqueda = None

    def _programar_busqueda(self, *_args: object) -> None:
        self._cancelar_busqueda_pendiente()
        self._after_busqueda = self.after(180, self.ejecutar_busqueda)

    def ejecutar_busqueda(self) -> None:
        self._after_busqueda = None
        consulta = self._var_busqueda.get().strip()
        modo = self._var_modo.get()
        for hijo in self.frame_resultados.winfo_children():
            hijo.destroy()
        if not consulta:
            tk.Label(
                self.frame_resultados,
                text="Escribe una palabra o frase para buscar por nombre, contenido o semántica.",
                bg=COLOR_FONDO,
                fg=COLOR_MUTED,
                font=("Segoe UI", 9),
                pady=20,
            ).pack(fill=tk.X)
            return

        resultados = self.app.almacenamiento.buscar(consulta, modo=modo, limite=35)
        self._resultados_actuales = resultados
        if not resultados:
            tk.Label(
                self.frame_resultados,
                text="Sin coincidencias en los documentos indexados.",
                bg=COLOR_FONDO,
                fg=COLOR_MUTED,
                font=("Segoe UI", 9),
                pady=20,
            ).pack(fill=tk.X)
            return

        for res in resultados:
            self._renderizar_tarjeta(res)
        self.canvas.yview_moveto(0)

    def _renderizar_tarjeta(self, res: ResultadoBusqueda) -> None:
        tarjeta = tk.Frame(
            self.frame_resultados,
            bg=COLOR_TARJETA,
            padx=10,
            pady=8,
            highlightthickness=1,
            highlightbackground=COLOR_BORDE,
        )
        tarjeta.pack(fill=tk.X, pady=(0, 8))
        tarjeta.bind("<Double-Button-1>", lambda _e, r=res.ruta: _abrir_ruta(r, False))

        fila_top = tk.Frame(tarjeta, bg=COLOR_TARJETA)
        fila_top.pack(fill=tk.X)

        lbl_nombre = tk.Label(
            fila_top,
            text=res.nombre,
            bg=COLOR_TARJETA,
            fg=COLOR_TEXTO,
            font=("Segoe UI", 10, "bold"),
            anchor="w",
            cursor="hand2",
        )
        lbl_nombre.pack(side=tk.LEFT, fill=tk.X, expand=True)
        lbl_nombre.bind("<Double-Button-1>", lambda _e, r=res.ruta: _abrir_ruta(r, False))

        tk.Label(
            fila_top,
            text=f"{res.modo_origen} · {res.puntaje:.2f}",
            bg=COLOR_TARJETA,
            fg=COLOR_ACENTO,
            font=("Segoe UI", 8, "bold"),
        ).pack(side=tk.RIGHT)

        lbl_ruta = tk.Label(
            tarjeta,
            text=res.ruta,
            bg=COLOR_TARJETA,
            fg=COLOR_MUTED,
            font=("Segoe UI", 8),
            anchor="w",
            wraplength=630,
            justify=tk.LEFT,
        )
        lbl_ruta.pack(fill=tk.X, pady=(2, 2))
        lbl_ruta.bind("<Double-Button-1>", lambda _e, r=res.ruta: _abrir_ruta(r, False))

        if res.resumen:
            tk.Label(
                tarjeta,
                text=res.resumen,
                bg=COLOR_TARJETA,
                fg=COLOR_TEXTO,
                font=("Segoe UI", 9),
                anchor="w",
                wraplength=630,
                justify=tk.LEFT,
            ).pack(fill=tk.X, pady=(2, 2))

        if res.palabras_clave:
            tk.Label(
                tarjeta,
                text=f"Palabras clave: {res.palabras_clave}",
                bg=COLOR_TARJETA,
                fg="#7ec8ff",
                font=("Segoe UI", 8),
                anchor="w",
                wraplength=630,
                justify=tk.LEFT,
            ).pack(fill=tk.X, pady=(1, 2))

        if res.fragmento:
            tk.Label(
                tarjeta,
                text=f"Fragmento: {res.fragmento}",
                bg=COLOR_TARJETA,
                fg="#c8d1e5",
                font=("Segoe UI", 8, "italic"),
                anchor="w",
                wraplength=630,
                justify=tk.LEFT,
            ).pack(fill=tk.X, pady=(1, 4))

        fila_btns = tk.Frame(tarjeta, bg=COLOR_TARJETA)
        fila_btns.pack(fill=tk.X)
        tk.Button(
            fila_btns,
            text="Abrir archivo",
            bg=COLOR_ACENTO,
            fg="#ffffff",
            relief=tk.FLAT,
            padx=8,
            pady=3,
            font=("Segoe UI", 8),
            cursor="hand2",
            command=lambda r=res.ruta: _abrir_ruta(r, False),
        ).pack(side=tk.LEFT, padx=(0, 6))
        tk.Button(
            fila_btns,
            text="Abrir carpeta",
            bg=COLOR_BORDE,
            fg=COLOR_TEXTO,
            relief=tk.FLAT,
            padx=8,
            pady=3,
            font=("Segoe UI", 8),
            cursor="hand2",
            command=lambda r=res.ruta: _abrir_ruta(r, True),
        ).pack(side=tk.LEFT)

    def _agregar_carpeta(self) -> None:
        carpeta = filedialog.askdirectory(title="Seleccionar carpeta para indexar")
        if carpeta:
            self.app.agregar_carpeta_manual(carpeta)

    def actualizar_estado(self, estado: EstadoIndexacion) -> None:
        self._var_estado.set(
            f"{estado.mensaje} · {estado.archivos_indexados:,} archivos indexados (omitidos: {estado.errores_omitidos:,})"
        )
        carpeta = estado.carpeta_actual
        if len(carpeta) > 95:
            carpeta = "…" + carpeta[-92:]
        self._var_carpeta.set(carpeta or "Listo para buscar.")

    def mostrar(self) -> None:
        self.deiconify()
        self.lift()
        self.attributes("-topmost", True)
        self.entrada.focus_set()
        self.ejecutar_busqueda()

    def ocultar(self) -> None:
        """Oculta solo el panel desplegable y deja la burbuja flotante visible inmediatamente."""
        self._cancelar_busqueda_pendiente()
        self.withdraw()
        self.app.mostrar_burbuja()


class AplicacionBibliotecaria:
    """Orquesta la burbuja flotante circular arrastrable, bandeja del sistema e indexación."""

    def __init__(self) -> None:
        base_dir = obtener_directorio_base()
        self.identidad = GestorIdentidad(base_dir=base_dir)
        self.permisos = GestorPermisos(base_dir=base_dir)
        self.almacenamiento = AlmacenamientoMemoria(base_dir=base_dir)
        self.indexador = IndexadorArchivos(
            almacenamiento=self.almacenamiento,
            permisos=self.permisos,
            al_actualizar=self._notificar_estado_threadsafe,
        )

        self.root = tk.Tk()
        self.root.title(NOMBRE_APP)
        self.root.overrideredirect(True)
        self.root.attributes("-topmost", True)
        self.tamano_burbuja = TAMANO_BURBUJA
        self._pantalla_w = self.root.winfo_screenwidth()
        self._pantalla_h = self.root.winfo_screenheight()
        self.root.geometry(
            f"{self.tamano_burbuja}x{self.tamano_burbuja}+{self._pantalla_w - 72}+{self._pantalla_h - 140}"
        )
        self.root.configure(bg=COLOR_TRANSPARENTE)
        try:
            self.root.wm_attributes("-transparentcolor", COLOR_TRANSPARENTE)
        except tk.TclError:
            pass

        self._drag_x = 0
        self._drag_y = 0
        self._win_x = 0
        self._win_y = 0
        self._arrastrando = False
        self._tray_icon = None
        self._cerrando = False
        self._img_burbuja = None

        self._construir_burbuja()
        self.panel = PanelBusqueda(self)
        self.panel.actualizar_estado(self.indexador.estado_actual())
        self._iniciar_bandeja()
        self.indexador.iniciar_escaneo_pc(forzar_reindex=False)

    def _construir_burbuja(self) -> None:
        canvas = tk.Canvas(
            self.root,
            width=self.tamano_burbuja,
            height=self.tamano_burbuja,
            bg=COLOR_TRANSPARENTE,
            highlightthickness=0,
            bd=0,
            cursor="hand2",
        )
        canvas.pack(fill=tk.BOTH, expand=True)

        img_burbuja = None
        if ImageTk is not None:
            img_pil = _crear_icono_circular(
                tamano=self.tamano_burbuja,
                supersample=FACTOR_SUPERSAMPLE,
                para_color_clave=True,
            )
            if img_pil is not None:
                img_burbuja = ImageTk.PhotoImage(img_pil)

        if img_burbuja is not None:
            self._img_burbuja = img_burbuja
            canvas.create_image(
                self.tamano_burbuja // 2,
                self.tamano_burbuja // 2,
                image=self._img_burbuja,
                anchor="center",
            )
        else:
            canvas.create_oval(
                2,
                2,
                self.tamano_burbuja - 2,
                self.tamano_burbuja - 2,
                fill=COLOR_PANEL,
                outline="#dbe8ff",
                width=2,
            )
            canvas.create_oval(
                13,
                13,
                self.tamano_burbuja - 15,
                self.tamano_burbuja - 15,
                outline=COLOR_ACENTO,
                width=2,
            )
            canvas.create_line(
                self.tamano_burbuja - 17,
                self.tamano_burbuja - 17,
                self.tamano_burbuja - 10,
                self.tamano_burbuja - 10,
                fill=COLOR_ACENTO,
                width=2,
            )

        canvas.bind("<ButtonPress-1>", self._inicio_arrastre)
        canvas.bind("<B1-Motion>", self._movimiento_arrastre)
        canvas.bind("<ButtonRelease-1>", self._fin_arrastre)
        canvas.bind("<Button-3>", self._menu_contextual)

    def _inicio_arrastre(self, event: tk.Event) -> None:
        self._drag_x = event.x_root
        self._drag_y = event.y_root
        self._win_x = self.root.winfo_x()
        self._win_y = self.root.winfo_y()
        self._arrastrando = False

    def _movimiento_arrastre(self, event: tk.Event) -> None:
        dx = event.x_root - self._drag_x
        dy = event.y_root - self._drag_y
        if abs(dx) > 4 or abs(dy) > 4:
            self._arrastrando = True
        if self._arrastrando:
            max_x = max(0, self.root.winfo_screenwidth() - self.tamano_burbuja)
            max_y = max(0, self.root.winfo_screenheight() - self.tamano_burbuja)
            nuevo_x = max(0, min(self._win_x + dx, max_x))
            nuevo_y = max(0, min(self._win_y + dy, max_y))
            self.root.geometry(f"+{nuevo_x}+{nuevo_y}")

    def _fin_arrastre(self, _event: tk.Event) -> None:
        if not self._arrastrando:
            self.alternar_panel()

    def _menu_contextual(self, event: tk.Event) -> None:
        menu = tk.Menu(self.root, tearoff=0, bg=COLOR_PANEL, fg=COLOR_TEXTO)
        menu.add_command(label="Abrir búsqueda", command=self.panel.mostrar)
        menu.add_command(label="Reindexar todo el PC", command=self.reindexar_todo)
        menu.add_command(label="Ocultar en bandeja", command=self.ocultar_en_bandeja)
        menu.add_separator()
        menu.add_command(label="Cerrar Bibliotecaria", command=self.cerrar_aplicacion)
        menu.tk_popup(event.x_root, event.y_root)

    def mostrar_burbuja(self) -> None:
        """Muestra y eleva la burbuja flotante en primer plano."""
        if self._cerrando:
            return
        self.root.deiconify()
        self.root.lift()
        self.root.attributes("-topmost", True)

    def ocultar_en_bandeja(self) -> None:
        """Oculta explícitamente tanto el panel como la burbuja en la bandeja del sistema."""
        if self._cerrando:
            return
        self.panel._cancelar_busqueda_pendiente()
        self.panel.withdraw()
        self.root.withdraw()

    def alternar_panel(self) -> None:
        if self.panel.winfo_viewable():
            self.panel.ocultar()
        else:
            self.panel.mostrar()

    def _notificar_estado_threadsafe(self, estado: EstadoIndexacion) -> None:
        if self._cerrando:
            return
        try:
            self.root.after(0, lambda: self.panel.actualizar_estado(estado))
        except tk.TclError:
            pass

    def agregar_carpeta_manual(self, carpeta: str) -> None:
        self.permisos.agregar_ruta_manual(carpeta)
        self.indexador.indexar_carpeta(carpeta, forzar_reindex=False)

    def reindexar_todo(self) -> None:
        self.indexador.iniciar_escaneo_pc(forzar_reindex=True)

    def _iniciar_bandeja(self) -> None:
        if pystray is None:
            return
        imagen = _cargar_icono_tray()
        if imagen is None:
            return
        menu = pystray.Menu(
            pystray.MenuItem("Mostrar búsqueda", lambda _i, _m: self.root.after(0, self.panel.mostrar)),
            pystray.MenuItem("Mostrar burbuja", lambda _i, _m: self.root.after(0, self.mostrar_burbuja)),
            pystray.MenuItem("Reindexar todo el PC", lambda _i, _m: self.root.after(0, self.reindexar_todo)),
            pystray.MenuItem("Ocultar en bandeja", lambda _i, _m: self.root.after(0, self.ocultar_en_bandeja)),
            pystray.MenuItem("Cerrar", lambda _i, _m: self.root.after(0, self.cerrar_aplicacion)),
        )
        self._tray_icon = pystray.Icon(NOMBRE_APP, imagen, NOMBRE_APP, menu)
        threading.Thread(target=self._tray_icon.run, name="BibliotecariaTray", daemon=True).start()

    def cerrar_aplicacion(self) -> None:
        if self._cerrando:
            return
        self._cerrando = True
        try:
            self.panel._cancelar_busqueda_pendiente()
        except tk.TclError:
            pass
        try:
            self.indexador.detener(timeout=2.0)
        finally:
            if self._tray_icon is not None:
                try:
                    self._tray_icon.stop()
                except Exception:
                    pass
            self.almacenamiento.cerrar()
            self.root.destroy()

    def ejecutar(self) -> None:
        self.root.mainloop()


def main() -> None:
    argumentos = [a for a in sys.argv[1:] if a != "--no-elevate"]
    if "--no-elevate" not in sys.argv[1:]:
        asegurar_privilegios_admin(ruta_script=__file__, argumentos=argumentos)
    _ocultar_consola_windows()
    app = AplicacionBibliotecaria()
    app.ejecutar()


if __name__ == "__main__":
    main()
