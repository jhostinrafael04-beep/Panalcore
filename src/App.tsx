import { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, Code2, Package, Search, ShieldCheck, Terminal } from 'lucide-react';
import {
  downloadAuthenticatedZip,
  fetchVaultFile,
  fetchVaultSummary,
  generateDocsApi,
  openWorkspaceSession,
  optimizeCodeApi,
  runCliAssistantApi,
  suggestArchitectureApi,
} from './api';
import { AgentsView } from './components/AgentsView';
import { ArchitectView } from './components/ArchitectView';
import { AutomationView } from './components/AutomationView';
import { CodeStudioView } from './components/CodeStudioView';
import { CommandPalette } from './components/CommandPalette';
import { CommandTerminal } from './components/CommandTerminal';
import { CoreAgentsView } from './components/CoreAgentsView';
import { CoreModuleView } from './components/CoreModuleView';
import { DocsView } from './components/DocsView';
import { ExeExportView } from './components/ExeExportView';
import { PanalcoreSidebar } from './components/PanalcoreSidebar';
import { PanalDevSidebar } from './components/PanalDevSidebar';
import type {
  AppId,
  CliEntry,
  CoreViewId,
  DevViewId,
  UserSummary,
  VaultConfig,
  VaultFileName,
} from './types';

const CORE_LABELS: Record<CoreViewId, string> = {
  identidad: 'Identidad',
  certificado: 'Certificado',
  permisos: 'Permisos',
  historial: 'Historial',
  agentes: 'Agentes',
  comunicaciones: 'Comunicaciones',
  configuracion: 'Configuración',
};

const DEV_LABELS: Record<DevViewId, string> = {
  studio: 'Estudio de código',
  architect: 'Arquitectura',
  'dev-agents': 'Agentes (.panal)',
  automation: 'Automatizaciones',
  docs: 'Documentación',
  exe: 'Empaquetar .exe',
};

const STARTER_CODE = `export async function fetchUsersWithRetry(ids: string[], apiUrl: string) {
  const results = [];
  for (let i = 0; i < ids.length; i++) {
    const res = await fetch(apiUrl + "/users/" + ids[i]);
    if (res.ok) {
      const data = await res.json();
      results.push(data);
    }
  }
  return results;
}`;

const VALID_DAT_FILES: VaultFileName[] = [
  'identidad.dat',
  'certificado.dat',
  'permisos.dat',
  'historial.dat',
  'agentes.dat',
  'mensajes.dat',
  'configuracion.dat',
];

function makeCliEntry(kind: CliEntry['kind'], text: string): CliEntry {
  return {
    id: crypto.randomUUID(),
    kind,
    text,
    timestamp: new Date().toISOString(),
  };
}

function getBuildAppMode(): 'panalcore' | 'panaldev' | 'suite' {
  const mode = String(import.meta.env.VITE_APP_MODE || '').toLowerCase();
  if (mode === 'panalcore' || mode === 'panaldev') return mode;
  return 'suite';
}

const BUILD_APP_MODE = getBuildAppMode();

function getInitialApp(): AppId {
  if (BUILD_APP_MODE === 'panaldev') return 'panaldev';
  if (BUILD_APP_MODE === 'panalcore') return 'panalcore';
  if (typeof window !== 'undefined') {
    const param = new URLSearchParams(window.location.search).get('app');
    if (param === 'panaldev' || param === 'panalcore') return param;
  }
  return 'panalcore';
}

export default function App() {
  const [bootLoading, setBootLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [user, setUser] = useState<UserSummary | null>(null);
  const [config, setConfig] = useState<VaultConfig | null>(null);
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});

  // Two cleanly separated applications connected exclusively via .panal/
  const [activeApp, setActiveApp] = useState<AppId>(getInitialApp);
  const [coreView, setCoreView] = useState<CoreViewId>('identidad');
  const [devView, setDevView] = useState<DevViewId>('studio');

  // Panal Dev workbench state
  const [activeCode, setActiveCode] = useState(STARTER_CODE);
  const [activeLanguage, setActiveLanguage] = useState('typescript');
  const [activeFileName, setActiveFileName] = useState('usuarios.service.ts');

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [cliBusy, setCliBusy] = useState(false);
  const [cliEntries, setCliEntries] = useState<CliEntry[]>([
    makeCliEntry(
      'info',
      'Panal Dev CLI conectado a Panalcore vía .panal/. Escribe "help" para ver comandos.'
    ),
  ]);

  const loadVaultState = useCallback(async () => {
    const summary = await fetchVaultSummary();
    setUser(summary.user);
    setConfig(summary.config);
    setPermissions(summary.permissions ?? {});
  }, []);

  const bootstrapWorkspace = useCallback(async () => {
    setBootLoading(true);
    setBootError(null);
    try {
      const session = await openWorkspaceSession();
      setUser(session.user);
      await loadVaultState();
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'No se pudo iniciar el núcleo Panalcore.');
    } finally {
      setBootLoading(false);
    }
  }, [loadVaultState]);

  useEffect(() => {
    void bootstrapWorkspace();
  }, [bootstrapWorkspace]);

  useEffect(() => {
    document.title = activeApp === 'panaldev' ? 'Panal Dev — Programación' : 'Panalcore';
  }, [activeApp]);

  // Keyboard shortcuts active strictly inside Panal Dev
  useEffect(() => {
    if (!user || activeApp !== 'panaldev') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setTerminalOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, activeApp]);

  const appendCli = useCallback((kind: CliEntry['kind'], text: string) => {
    setCliEntries((prev) => [...prev.slice(-80), makeCliEntry(kind, text)]);
  }, []);

  const switchApp = useCallback(
    async (target: AppId, targetDevView?: DevViewId) => {
      setPaletteOpen(false);
      if (target === 'panalcore') {
        setTerminalOpen(false);
      }
      if (targetDevView) {
        setDevView(targetDevView);
      }
      setActiveApp(target);
      try {
        await loadVaultState();
      } catch {
        // handled by module loaders
      }
    },
    [loadVaultState]
  );

  const executeCliCommand = useCallback(
    async (rawCmd: string) => {
      const cmd = rawCmd.trim();
      if (!cmd) return;
      setTerminalOpen(true);
      appendCli('command', cmd);

      const lower = cmd.toLowerCase();
      if (lower === 'clear' || lower === 'panal clear') {
        setCliEntries([makeCliEntry('info', 'Salida de terminal limpiada.')]);
        return;
      }

      if (lower === 'help' || lower === 'panal help') {
        appendCli(
          'output',
          [
            'Comandos disponibles en Panal Dev (puente .panal/):',
            '  panal status                 Verifica conexión con los 7 archivos .dat de Panalcore',
            '  panal ls                     Lista archivos en .panal/ con tamaño y hash SHA-256',
            '  panal cat <archivo.dat>      Lee archivo cifrado (--raw para ver AES-256-GCM)',
            '  panal opt                    Optimiza el código activo del editor',
            '  panal doc                    Genera documentación Markdown del código activo',
            '  panal arch <problema>        Diseña arquitectura avanzada',
            '  panal exe                    Descarga el kit de compilación Windows (.exe)',
            '  clear                        Limpia la consola',
          ].join('\n')
        );
        return;
      }

      if (lower === 'panal lock') {
        appendCli('info', 'Panalcore opera en modo de acceso directo cifrado (sin pantalla de bloqueo).');
        return;
      }

      setCliBusy(true);
      try {
        if (lower === 'panal status') {
          const summary = await fetchVaultSummary();
          const okCount = summary.files.filter((f) => f.integrityVerified).length;
          appendCli(
            'output',
            [
              `Puente activo: Panal Dev ↔ .panal/ ↔ Panalcore`,
              `Usuario: ${summary.user.fullName} (${summary.user.email})`,
              `Cifrado: AES-256-GCM · Versión de clave: v${summary.user.keyVersion}`,
              `Archivos íntegros: ${okCount}/${summary.files.length}`,
            ].join('\n')
          );
          return;
        }

        if (lower === 'panal ls') {
          const summary = await fetchVaultSummary();
          const lines = summary.files.map(
            (f) =>
              `${f.integrityVerified ? '[OK]' : '[ERR]'}  .panal/${f.name.padEnd(20)} ${String(f.sizeBytes).padStart(6)} B   v${f.keyVersion}   sha256:${f.sha256.slice(0, 12)}`
          );
          appendCli('output', lines.join('\n'));
          return;
        }

        if (lower.startsWith('panal cat ')) {
          const rest = cmd.slice('panal cat '.length).trim();
          const showRaw = rest.includes('--raw');
          const fileName = rest.replace('--raw', '').trim() as VaultFileName;
          if (!VALID_DAT_FILES.includes(fileName)) {
            appendCli('error', `Archivo no encontrado. Usa uno de: ${VALID_DAT_FILES.join(', ')}`);
            return;
          }
          const detail = await fetchVaultFile(fileName);
          appendCli(
            'output',
            JSON.stringify(showRaw ? detail.envelope : detail.decrypted, null, 2)
          );
          return;
        }

        if (lower === 'panal opt') {
          const res = await optimizeCodeApi(activeCode, activeLanguage, 'rendimiento y seguridad');
          setActiveCode(res.optimizedCode);
          appendCli(
            'output',
            `Código optimizado y cargado en ${activeFileName}.\nComplejidad: ${res.complexityBefore} → ${res.complexityAfter}\n${res.summary}`
          );
          return;
        }

        if (lower === 'panal doc') {
          const res = await generateDocsApi(activeCode, 'README + API Reference', activeFileName);
          appendCli('output', res.markdown);
          return;
        }

        if (lower.startsWith('panal arch ')) {
          const problem = cmd.slice('panal arch '.length).trim();
          const res = await suggestArchitectureApi(problem, 'Escalable, seguro y mantenible');
          appendCli('output', res.markdown);
          return;
        }

        if (lower === 'panal exe') {
          await downloadAuthenticatedZip('/api/export/windows-exe-kit', 'panalcore-windows-exe-kit.zip');
          appendCli('info', 'Kit Windows Electron (.exe) descargado.');
          return;
        }

        const aiRes = await runCliAssistantApi(cmd, activeCode);
        appendCli('output', aiRes.output);
      } catch (err) {
        appendCli('error', err instanceof Error ? err.message : 'Error ejecutando comando.');
      } finally {
        setCliBusy(false);
      }
    },
    [activeCode, activeLanguage, activeFileName, appendCli]
  );

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-[#0B0F14] flex items-center justify-center text-sm text-[#94A3B8]">
        Abriendo Panalcore (.panal)...
      </div>
    );
  }

  if (bootError || !user || !config) {
    return (
      <div className="min-h-screen bg-[#0B0F14] flex flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-sm text-[#FFA198] max-w-md">
          {bootError || 'No se pudo cargar el núcleo Panalcore.'}
        </p>
        <button
          type="button"
          onClick={() => void bootstrapWorkspace()}
          className="h-9 px-4 rounded-lg bg-[#D97706] hover:bg-[#E5A00D] text-[#0B0F14] text-xs font-semibold cursor-pointer"
        >
          Reintentar
        </button>
      </div>
    );
  }

  const deniedPermissions = Object.entries(permissions).filter(([, allowed]) => !allowed).length;

  // --- APP 1: PANALCORE (EXCLUSIVAMENTE LOS 7 MÓDULOS DEL NÚCLEO) ---
  if (activeApp === 'panalcore') {
    return (
      <div className="h-screen w-screen overflow-hidden bg-[#0B0F14] text-[#E6EDF3] flex">
        <PanalcoreSidebar
          activeView={coreView}
          onSelectView={setCoreView}
          user={user}
        />

        <div className="flex-1 min-w-0 flex flex-col h-full">
          <header className="h-14 shrink-0 px-6 border-b border-white/8 bg-[#0F141B] flex items-center justify-between gap-6">
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#8B949E] whitespace-nowrap">Panalcore</span>
              <span className="text-[#475569]" aria-hidden="true">/</span>
              <span className="font-medium text-[#F8FAFC] truncate">{CORE_LABELS[coreView]}</span>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span className="hidden sm:inline text-xs text-[#8B949E] font-mono">
                Puente .panal/ activo
              </span>
              {BUILD_APP_MODE === 'suite' && (
                <button
                  type="button"
                  onClick={() => switchApp('panaldev', 'studio')}
                  className="h-8 px-3.5 rounded-lg bg-[#38BDF8]/15 hover:bg-[#38BDF8]/25 border border-[#38BDF8]/35 text-[#BAE6FD] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>Abrir Panal Dev</span>
                  <ArrowRightLeft className="w-3 h-3 opacity-80" />
                </button>
              )}
            </div>
          </header>

          <main className="flex-1 overflow-y-auto min-h-0">
            {coreView === 'agentes' ? (
              <CoreAgentsView
                config={config}
                onConfigUpdated={setConfig}
                onOpenDevRunner={BUILD_APP_MODE === 'suite' ? () => switchApp('panaldev', 'dev-agents') : undefined}
              />
            ) : (
              <CoreModuleView
                moduleId={coreView}
                config={config}
                onConfigUpdated={setConfig}
                onRefreshGlobal={loadVaultState}
                onOpenExe={BUILD_APP_MODE === 'suite' ? () => switchApp('panaldev', 'exe') : undefined}
                onActivity={(msg) => appendCli('info', msg)}
              />
            )}
          </main>
        </div>
      </div>
    );
  }

  // --- APP 2: PANAL DEV (APLICACIÓN DE PROGRAMACIÓN CONECTADA VÍA .PANAL/) ---
  return (
    <div className="h-screen w-screen overflow-hidden bg-[#0A0E14] text-[#E6EDF3] flex">
      <PanalDevSidebar
        activeView={devView}
        onSelectView={setDevView}
        user={user}
        agentCount={config.agents.length}
        automationCount={config.automations.length}
        terminalOpen={terminalOpen}
        onToggleTerminal={() => setTerminalOpen((v) => !v)}
      />

      <div className="flex-1 min-w-0 flex flex-col h-full">
        <header className="h-14 shrink-0 px-6 border-b border-white/8 bg-[#0D131A] flex items-center justify-between gap-6">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-[#8B949E] whitespace-nowrap">Panal Dev</span>
            <span className="text-[#475569]" aria-hidden="true">/</span>
            <span className="font-medium text-[#F8FAFC] truncate">{DEV_LABELS[devView]}</span>
            {deniedPermissions > 0 && (
              <span className="hidden md:inline text-xs text-[#F59E0B] ml-2">
                · {deniedPermissions} permiso(s) bloqueado(s) en Panalcore
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="h-8 px-3 rounded-lg border border-white/10 bg-[#131922] hover:bg-[#1A222E] text-xs text-[#CBD5E1] inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-[#8B949E]" />
              <span>Comandos</span>
              <span className="font-mono text-[10.5px] text-[#6E7681]">Ctrl+K</span>
            </button>
            <button
              type="button"
              onClick={() => setTerminalOpen((v) => !v)}
              className="h-8 px-3 rounded-lg border border-white/10 hover:bg-white/[0.05] text-xs text-[#CBD5E1] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>CLI</span>
            </button>
            <button
              type="button"
              onClick={() => setDevView('exe')}
              className="h-8 px-3 rounded-lg border border-white/10 hover:bg-white/[0.05] text-xs text-[#CBD5E1] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Package className="w-3.5 h-3.5" />
              <span>.exe</span>
            </button>
            {BUILD_APP_MODE === 'suite' ? (
              <button
                type="button"
                onClick={() => switchApp('panalcore')}
                className="h-8 px-3.5 rounded-lg bg-[#D97706]/18 hover:bg-[#D97706]/28 border border-[#D97706]/40 text-[#FDE68A] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Abrir Panalcore</span>
                <ArrowRightLeft className="w-3 h-3 opacity-80" />
              </button>
            ) : (
              <span className="hidden sm:inline text-xs font-mono text-[#FDE68A]">
                .panal/ conectado
              </span>
            )}
          </div>
        </header>

        <main className="flex-1 overflow-y-auto min-h-0">
          {devView === 'studio' && (
            <CodeStudioView
              activeCode={activeCode}
              activeLanguage={activeLanguage}
              activeFileName={activeFileName}
              onCodeChange={setActiveCode}
              onLanguageChange={setActiveLanguage}
              onFileNameChange={setActiveFileName}
              onSendToDocs={() => setDevView('docs')}
              onActivity={(msg) => appendCli('info', msg)}
            />
          )}
          {devView === 'architect' && (
            <ArchitectView onActivity={(msg) => appendCli('info', msg)} />
          )}
          {devView === 'dev-agents' && (
            <AgentsView
              config={config}
              activeCode={activeCode}
              onConfigUpdated={setConfig}
              onActivity={(msg) => appendCli('info', msg)}
            />
          )}
          {devView === 'automation' && (
            <AutomationView
              config={config}
              activeCode={activeCode}
              onConfigUpdated={setConfig}
              onActivity={(msg) => appendCli('info', msg)}
            />
          )}
          {devView === 'docs' && (
            <DocsView
              activeCode={activeCode}
              activeFileName={activeFileName}
              onActivity={(msg) => appendCli('info', msg)}
            />
          )}
          {devView === 'exe' && (
            <ExeExportView onActivity={(msg) => appendCli('info', msg)} />
          )}
        </main>

        <CommandTerminal
          open={terminalOpen}
          entries={cliEntries}
          busy={cliBusy}
          onExecute={executeCliCommand}
          onClear={() => setCliEntries([makeCliEntry('info', 'Salida de terminal limpiada.')])}
          onClose={() => setTerminalOpen(false)}
        />
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigateDev={setDevView}
        onOpenPanalcore={BUILD_APP_MODE === 'suite' ? () => switchApp('panalcore') : undefined}
        onToggleTerminal={() => setTerminalOpen((v) => !v)}
        onQuickCli={executeCliCommand}
      />
    </div>
  );
}
