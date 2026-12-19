import { useState } from 'react';
import { CheckCircle2, Play, Plus, Workflow } from 'lucide-react';
import { runAutomationStepApi, saveVaultConfigApi } from '../api';
import type { SavedAutomation, VaultConfig } from '../types';
import { MarkdownBlock } from './MarkdownBlock';

interface AutomationViewProps {
  config: VaultConfig;
  activeCode: string;
  onConfigUpdated: (config: VaultConfig) => void;
  onActivity: (msg: string) => void;
}

export function AutomationView({
  config,
  activeCode,
  onConfigUpdated,
  onActivity,
}: AutomationViewProps) {
  const [selectedId, setSelectedId] = useState(config.automations[0]?.id ?? '');
  const [inputContext, setInputContext] = useState(activeCode);
  const [runningStep, setRunningStep] = useState<number | null>(null);
  const [results, setResults] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newStepsText, setNewStepsText] = useState('');

  const selected = config.automations.find((a) => a.id === selectedId) ?? config.automations[0];

  const handleRunWorkflow = async () => {
    if (!selected) return;
    if (!inputContext.trim()) {
      setError('Proporciona código o contexto base para iniciar la automatización.');
      return;
    }
    setError(null);
    setResults([]);
    const collected: string[] = [];

    try {
      for (let i = 0; i < selected.steps.length; i++) {
        setRunningStep(i);
        const res = await runAutomationStepApi({
          workflowName: selected.name,
          stepIndex: i,
          stepInstruction: selected.steps[i],
          inputContext,
          previousOutputs: collected,
        });
        collected.push(res.output);
        setResults([...collected]);
      }

      const nextList = config.automations.map((a) =>
        a.id === selected.id ? { ...a, lastRunAt: new Date().toISOString() } : a
      );
      const updated = await saveVaultConfigApi({ automations: nextList });
      onConfigUpdated(updated);
      onActivity(`Automatización "${selected.name}" finalizada (${selected.steps.length} pasos).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error ejecutando la automatización.');
    } finally {
      setRunningStep(null);
    }
  };

  const handleCreateAutomation = async () => {
    const steps = newStepsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!newName.trim() || steps.length === 0) {
      setError('Ingresa un nombre y al menos un paso (uno por línea).');
      return;
    }
    setError(null);
    const created: SavedAutomation = {
      id: crypto.randomUUID(),
      name: newName.trim(),
      description: newDesc.trim() || 'Flujo automatizado personalizado.',
      steps,
    };
    try {
      const updated = await saveVaultConfigApi({ automations: [...config.automations, created] });
      onConfigUpdated(updated);
      setSelectedId(created.id);
      setNewName('');
      setNewDesc('');
      setNewStepsText('');
      setCreating(false);
      onActivity(`Pipeline "${created.name}" guardado en .panal/configuracion.dat.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el flujo.');
    }
  };

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-[1320px]">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-white/8">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#F8FAFC]">
            Automatizaciones de ingeniería
          </h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Encadena tareas complejas (auditoría, refactorización, pruebas y documentación) en un solo flujo reproducible.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="h-9 px-4 rounded-lg border border-white/12 text-xs font-medium text-[#E6EDF3] hover:bg-white/[0.06] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{creating ? 'Cerrar' : 'Nuevo flujo'}</span>
        </button>
      </div>

      {creating && (
        <div className="rounded-xl bg-[#11161D] border border-white/10 p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nombre del flujo"
              className="h-10 px-3 rounded-lg bg-[#0B0F14] border border-white/12 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#E5A00D]"
            />
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Descripción breve"
              className="h-10 px-3 rounded-lg bg-[#0B0F14] border border-white/12 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#E5A00D]"
            />
          </div>
          <textarea
            rows={4}
            value={newStepsText}
            onChange={(e) => setNewStepsText(e.target.value)}
            placeholder={'Escribe un paso por línea:\nAuditar errores y casos borde.\nOptimizar funciones críticas.\nGenerar pruebas unitarias.'}
            className="w-full p-3 rounded-lg bg-[#0B0F14] border border-white/12 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#E5A00D]"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleCreateAutomation}
              className="h-9 px-4 rounded-lg bg-[#D97706] hover:bg-[#E5A00D] text-[#0B0F14] text-xs font-semibold cursor-pointer"
            >
              Guardar flujo
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 space-y-2.5">
          {config.automations.map((auto) => {
            const active = selected?.id === auto.id;
            return (
              <button
                key={auto.id}
                type="button"
                onClick={() => {
                  setSelectedId(auto.id);
                  setResults([]);
                }}
                className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#D97706]/12 border-[#D97706]/40'
                    : 'bg-[#11161D] border-white/8 hover:bg-white/[0.04]'
                }`}
              >
                <p className="font-display text-sm font-semibold text-[#F8FAFC]">{auto.name}</p>
                <p className="text-xs text-[#94A3B8] mt-1">{auto.description}</p>
                <p className="text-xs text-[#6E7681] mt-2 tabular-nums">
                  {auto.steps.length} pasos
                  {auto.lastRunAt ? ` · Última ejecución: ${new Date(auto.lastRunAt).toLocaleDateString('es-ES')}` : ''}
                </p>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-8 space-y-5">
          <div className="rounded-xl bg-[#11161D] border border-white/10 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                {selected?.name}
              </h2>
              <button
                type="button"
                onClick={() => setInputContext(activeCode)}
                className="text-xs text-[#E5A00D] hover:text-[#FDE68A] cursor-pointer"
              >
                Cargar código del editor
              </button>
            </div>

            <ol className="space-y-1.5 text-xs text-[#CBD5E1] list-decimal pl-4">
              {selected?.steps.map((s, idx) => (
                <li key={idx} className={runningStep === idx ? 'text-[#FDE68A] font-medium' : ''}>
                  {s} {runningStep === idx ? '(ejecutando...)' : ''}
                </li>
              ))}
            </ol>

            <textarea
              rows={5}
              value={inputContext}
              onChange={(e) => setInputContext(e.target.value)}
              placeholder="Pega el código fuente, especificación o tarea a automatizar..."
              className="w-full p-3 rounded-lg bg-[#0B0F14] border border-white/12 font-mono text-xs leading-relaxed text-[#E6EDF3] focus:outline-none focus:border-[#E5A00D]"
            />

            {error && <p className="text-sm text-[#FFA198]">{error}</p>}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleRunWorkflow}
                disabled={runningStep !== null || !selected}
                className="h-10 px-5 rounded-lg bg-[#D97706] hover:bg-[#E5A00D] disabled:opacity-55 text-[#0B0F14] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>{runningStep !== null ? `Ejecutando paso ${runningStep + 1}...` : 'Ejecutar flujo completo'}</span>
              </button>
            </div>
          </div>

          {results.length > 0 ? (
            <div className="space-y-4">
              {results.map((out, idx) => (
                <div key={idx} className="rounded-xl bg-[#0D1117] border border-white/10 p-5">
                  <div className="flex items-center gap-2 pb-3 mb-3 border-b border-white/8 text-xs font-medium text-[#3FB950]">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Paso {idx + 1} completado · {selected?.steps[idx]}</span>
                  </div>
                  <MarkdownBlock content={out} />
                </div>
              ))}
            </div>
          ) : (
            <div className="py-12 text-center rounded-xl border border-dashed border-white/12">
              <Workflow className="w-8 h-8 text-[#475569] mx-auto mb-3" />
              <p className="text-sm text-[#94A3B8]">
                Ejecuta el flujo para ver el resultado progresivo de cada paso encadenado.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
