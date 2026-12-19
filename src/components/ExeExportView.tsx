import { useState } from 'react';
import { Download, FileArchive, Package, Terminal } from 'lucide-react';
import { downloadAuthenticatedZip } from '../api';

export function ExeExportView({ onActivity }: { onActivity: (msg: string) => void }) {
  const [downloading, setDownloading] = useState(false);
  const [downloadingVault, setDownloadingVault] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDownloadExeKit = async () => {
    setError(null);
    setDownloading(true);
    try {
      await downloadAuthenticatedZip('/api/export/windows-exe-kit', 'panalcore-windows-exe-kit.zip');
      onActivity('Kit de compilación Windows Electron (.exe) descargado.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error descargando el kit .exe.');
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadVault = async () => {
    setError(null);
    setDownloadingVault(true);
    try {
      await downloadAuthenticatedZip('/api/export/panal-zip', 'panalcore-boveda-cifrada.zip');
      onActivity('Respaldo cifrado de .panal descargado.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error descargando .panal.');
    } finally {
      setDownloadingVault(false);
    }
  };

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-[1100px]">
      <div className="pb-5 border-b border-white/8">
        <h1 className="font-display text-2xl font-semibold text-[#F8FAFC]">
          Empaquetar para Windows (.exe)
        </h1>
        <p className="text-sm text-[#94A3B8] mt-1">
          Este entorno ejecuta Linux en la nube, por lo que no puede emitir un binario <code className="font-mono text-[#FDE68A]">.exe</code> firmado directamente. Descarga el kit oficial de Electron listo para compilar en tu PC con Windows en un solo paso.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-[#F85149]/40 bg-[#F85149]/10 text-sm text-[#FFA198]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="rounded-xl bg-[#11161D] border border-white/10 p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <Package className="w-6 h-6 text-[#E5A00D]" />
            <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
              Kit Electron + electron-builder (.exe)
            </h2>
            <p className="text-sm text-[#94A3B8] leading-relaxed">
              Incluye <code className="font-mono text-xs text-[#FDE68A]">electron/main.cjs</code>, <code className="font-mono text-xs text-[#FDE68A]">electron/preload.cjs</code> (con aislamiento de contexto y sandbox), configuración <code className="font-mono text-xs text-[#FDE68A]">electron-builder.json</code>, script automático <code className="font-mono text-xs text-[#FDE68A]">build-windows-exe.bat</code> y respaldo de tus 7 archivos <code className="font-mono text-xs text-[#FDE68A]">.panal/*.dat</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadExeKit}
            disabled={downloading}
            className="h-11 px-5 rounded-lg bg-[#D97706] hover:bg-[#E5A00D] disabled:opacity-55 text-[#0B0F14] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{downloading ? 'Generando ZIP...' : 'Descargar kit Windows (.zip)'}</span>
          </button>
        </div>

        <div className="rounded-xl bg-[#11161D] border border-white/10 p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <FileArchive className="w-6 h-6 text-[#94A3B8]" />
            <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
              Respaldo cifrado de .panal/
            </h2>
            <p className="text-sm text-[#94A3B8] leading-relaxed">
              Exporta únicamente tu carpeta <code className="font-mono text-xs text-[#FDE68A]">.panal/</code> con los siete archivos cifrados en AES-256-GCM listos para restaurar en tu ejecutable local de Windows.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadVault}
            disabled={downloadingVault}
            className="h-11 px-5 rounded-lg border border-white/14 hover:bg-white/[0.05] text-[#F1F5F9] text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{downloadingVault ? 'Empaquetando...' : 'Descargar .panal cifrada (.zip)'}</span>
          </button>
        </div>
      </div>

      <div className="rounded-xl bg-[#0D1117] border border-white/10 p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-medium text-[#F8FAFC]">
          <Terminal className="w-4 h-4 text-[#E5A00D]" />
          <span>Cómo generar tu archivo .exe en Windows 10/11</span>
        </div>
        <ol className="space-y-2.5 text-sm text-[#CBD5E1] list-decimal pl-5 leading-relaxed">
          <li>Descomprime <code className="font-mono text-xs text-[#FDE68A]">panalcore-windows-exe-kit.zip</code> en la carpeta raíz de este proyecto (junto a <code className="font-mono text-xs">package.json</code> y <code className="font-mono text-xs">server.ts</code>).</li>
          <li>Asegúrate de tener instalado <strong>Node.js 22+</strong> en Windows.</li>
          <li>Ejecuta doble clic en <code className="font-mono text-xs text-[#FDE68A]">build-windows-exe.bat</code>.</li>
          <li>Al terminar, encontrarás <code className="font-mono text-xs text-[#3FB950]">dist-exe\Panalcore Setup.exe</code> (instalador) y <code className="font-mono text-xs text-[#3FB950]">dist-exe\Panalcore.exe</code> (versión portable).</li>
        </ol>
      </div>
    </div>
  );
}
