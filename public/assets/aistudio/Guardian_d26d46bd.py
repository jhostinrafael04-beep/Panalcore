import os
import time
import threading
import logging
import yaml
import tkinter as tk
from PIL import Image, ImageDraw
import pystray
from Core.identidad import IdentidadGuardian
from Core.Permisos import GestorPermisos
from Core.llave_red import exigir_companeros_o_salir, verificar_companeros
from monitor.cpu import monitor_cpu
from monitor.ram import monitor_ram
from monitor.disco import monitor_disco
from diagnostico.reparador import ReparadorAutomatico

logging.basicConfig(
    filename="guardian.log",
    level=logging.INFO,
    format="%(asctime)s - %(levelname)s - %(message)s"
)

class Guardian:
    def __init__(self, config_path: str = "configuracion/Guardian.yml"):
        self.config = self._cargar_config(config_path)
        self.identidad = IdentidadGuardian(self.config["guardian"]["nombre"])
        self.permisos = GestorPermisos(self.config["guardian"]["directorio_panal"])
        self.reparador = ReparadorAutomatico()
        self.ultimo_estado = {}
        self._detener_hilo = threading.Event()
        self.hilo_segundo_plano = threading.Thread(target=self._bucle_segundo_plano, daemon=True)
        self.hilo_segundo_plano.start()

    def _cargar_config(self, ruta: str) -> dict:
        if not os.path.exists(ruta):
            return {"guardian": {"nombre": "DefaultGuardian", "directorio_panal": ".panal", "umbral_cpu": 90.0}}
        with open(ruta, "r", encoding="utf-8") as f:
            return yaml.safe_load(f)

    def ejecutar_ciclo(self) -> dict:
        estado_cpu = monitor_cpu()
        estado_ram = monitor_ram()
        estado_disco = monitor_disco()
        
        diagnostico = self.reparador.analizar_sistema({
            "cpu": estado_cpu,
            "ram": estado_ram,
            "disco": estado_disco
        })

        resultado = {
            "identidad": self.identidad.obtener_info(),
            "cpu": estado_cpu,
            "ram": estado_ram,
            "disco": estado_disco,
            "diagnostico": diagnostico
        }
        self.ultimo_estado = resultado
        return resultado

    def _bucle_segundo_plano(self):
        global tray_icon_ref
        while not self._detener_hilo.is_set():
            try:
                valido, motivo = verificar_companeros()
                if not valido:
                    mensaje = f"Verificación de compañeros fallida: {motivo}"
                    logging.error(mensaje)
                    self.detener()
                    if tray_icon_ref:
                        try:
                            tray_icon_ref.stop()
                        except Exception:
                            pass
                    os._exit(1)
                res = self.ejecutar_ciclo()
                logging.info(f"Ciclo ejecutado exitosamente. Estado: {res}")
            except Exception as e:
                logging.error(f"Error en el ciclo de segundo plano: {e}")
            if self._detener_hilo.wait(5):
                break

    def detener(self):
        self._detener_hilo.set()

def crear_imagen_icono():
    imagen = Image.new('RGB', (64, 64), color=(73, 109, 137))
    d = ImageDraw.Draw(imagen)
    d.rectangle([16, 16, 48, 48], fill=(255, 255, 0))
    return imagen

def mostrar_log_tk():
    def abrir_ventana():
        root = tk.Tk()
        root.title("Guardian Log")
        root.geometry("600x400")
        root.protocol("WM_DELETE_WINDOW", root.destroy)
        
        frame = tk.Frame(root, padx=10, pady=10)
        frame.pack(fill=tk.BOTH, expand=True)
        
        texto = tk.Text(frame, wrap=tk.WORD)
        texto.pack(fill=tk.BOTH, expand=True)
        
        if os.path.exists("guardian.log"):
            with open("guardian.log", "r", encoding="utf-8") as f:
                contenido = f.read()
                texto.insert(tk.END, contenido)
        else:
            texto.insert(tk.END, "No existe el archivo guardian.log aún.")
            
        texto.config(state=tk.DISABLED)
        root.mainloop()
        
    hilo_tk = threading.Thread(target=abrir_ventana, daemon=True)
    hilo_tk.start()

tray_icon_ref = None

if __name__ == "__main__":
    exigir_companeros_o_salir()
    guardian_instancia = Guardian()
    
    def on_clicked(icon, item):
        if str(item) == "Ver log":
            mostrar_log_tk()
        elif str(item) == "Salir":
            guardian_instancia.detener()
            icon.stop()

    icon = pystray.Icon("GuardianIcon", crear_imagen_icono(), "Guardian System", menu=pystray.Menu(
        pystray.MenuItem("Ver log", on_clicked),
        pystray.MenuItem("Salir", on_clicked)
    ))
    tray_icon_ref = icon
    
    icon.run()