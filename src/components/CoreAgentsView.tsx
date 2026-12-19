import { useCallback, useEffect, useState } from 'react';
import { Bot, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { fetchVaultFile, saveVaultConfigApi } from '../api';
import type { SavedAgent, VaultConfig, VaultFileDetail } from '../types';

interface CoreAgentsViewProps {
  config: VaultConfig;
  onConfigUpdated: (config: VaultConfig) => void;
  onOpenDevRunner?: () => void;
}

export function CoreAgentsView({
  config,
  onConfigUpdated,
  onOpenDevRunner,
}: CoreAgentsViewProps) {
  const [tab, setTab] = useState<'registry' | 'cipher'>('registry');
  const [detail, setDetail] = useState<VaultFileDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [thinkingLevel, setThinkingLevel] = useState<'low' | 'medium' | 'high'>('medium');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadFile = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchVaultFile('agentes.dat');
      setDetail(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo leer .panal/agentes.dat.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFile();
  }, [loadFile]);

  const handleCreate = async () => {
    if (!name.trim() || !systemPrompt.trim()) {
      setError('Define nombre e instrucciones del agente.');
      return;
    }
    setError(null);
    setNotice(null);
    const created: SavedAgent = {
      id: crypto.randomUUID(),
      name: name.trim(),
      specialty: specialty.trim() || 'Ecosistema Panalcore',
      systemPrompt: systemPrompt.trim(),
      thinkingLevel,
      createdAt: new Date().toISOString(),
    };
    try {
      const updated = await saveVaultConfigApi({ agents: [...config.agents, created] });
      onConfigUpdated(updated);
      setName('');
      setSpecialty('');
      setSystemPrompt('');
      setCreating(false);
      await loadFile();
      setNotice(`Agente "${created.name}" registrado y cifrado en .panal/agentes.dat.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error guardando en agentes.dat.');
    }
  };

  const handleDelete = async (id: string) => {
    if (config.agents.length <= 1) return;
    setError(null);
    setNotice(null);
    try {
      const next = config.agents.filter((a) => a.id !== id);
      const updated = await saveVaultConfigApi({ agents: next });
      onConfigUpdated(updated);
      await loadFile();
      setNotice('Agente eliminado de .panal/agentes.dat.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el agente.');
    }
  };

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-[1320px]">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-white/8">
        <div>
          <p className="font-mono text-xs text-[#E5A00D] mb-1">
            .panal/agentes.dat · AES-256-GCM
          </p>
          <h1 className="font-display text-2xl font-semibold text-[#F8FAFC]">
            Agentes
          </h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Registro central de agentes del ecosistema. Panal Dev y futuras aplicaciones los consumen directamente desde <code className="font-mono text-[#FDE68A]">.panal/agentes.dat</code>.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex p-0.5 rounded-lg bg-[#11161D] border border-white/10">
            <button
              type="button"
              onClick={() => setTab('registry')}
              className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer whitespace-nowrap ${
                tab === 'registry'
                  ? 'bg-[#D97706] text-[#0B0F14] font-semibold'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              Registro
            </button>
            <button
              type="button"
              onClick={() => setTab('cipher')}
              className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer whitespace-nowrap ${
                tab === 'cipher'
                  ? 'bg-[#D97706] text-[#0B0F14] font-semibold'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              Cifrado .dat
            </button>
          </div>
          <button
            type="button"
            onClick={loadFile}
            title="Refrescar"
            className="h-8 w-8 rounded-lg border border-white/12 flex items-center justify-center text-[#CBD5E1] hover:bg-white/[0.05] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="h-8 px-3 rounded-lg bg-[#D97706] hover:bg-[#E5A00D] text-[#0B0F14] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{creating ? 'Cerrar' : 'Registrar agente'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-[#F85149]/40 bg-[#F85149]/10 text-sm text-[#FFA198]">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-lg border border-[#3FB950]/40 bg-[#3FB950]/10 text-sm text-[#7EE787]">
          {notice}
        </div>
      )}

      {tab === 'cipher' ? (
        <div className="rounded-xl bg-[#0D1117] border border-white/10 p-5 space-y-4">
          {loading || !detail ? (
            <p className="text-sm text-[#8B949E] py-6 text-center">Cargando sobre cifrado...</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
                <span>Cabecera: {detail.envelope.magic} · Algoritmo: {detail.envelope.algorithm} · KDF: {detail.envelope.kdf}</span>
                <span className="font-mono">Versión clave: v{detail.envelope.keyVersion}</span>
              </div>
              <pre className="p-4 rounded-lg bg-[#0B0F14] border border-white/8 overflow-auto font-mono text-xs leading-relaxed text-[#FDE68A] max-h-[520px]">
                <code>{JSON.stringify(detail.envelope, null, 2)}</code>
              </pre>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {creating && (
            <div className="rounded-xl bg-[#11161D] border border-white/10 p-5 space-y-4">
              <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                Nuevo agente en .panal/agentes.dat
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nombre del agente"
                  className="h-10 px-3 rounded-lg bg-[#0B0F14] border border-white/12 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#E5A00D]"
                />
                <input
                  type="text"
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  placeholder="Especialidad"
                  className="h-10 px-3 rounded-lg bg-[#0B0F14] border border-white/12 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#E5A00D]"
                />
                <select
                  value={thinkingLevel}
                  onChange={(e) => setThinkingLevel(e.target.value as 'low' | 'medium' | 'high')}
                  className="h-10 px-3 rounded-lg bg-[#0B0F14] border border-white/12 text-sm text-[#E6EDF3] focus:outline-none focus:border-[#E5A00D]"
                >
                  <option value="low">Razonamiento rápido (low)</option>
                  <option value="medium">Equilibrado (medium)</option>
                  <option value="high">Profundo (high)</option>
                </select>
              </div>
              <textarea
                rows={3}
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                placeholder="Rol, criterios técnicos y directivas del agente..."
                className="w-full p-3 rounded-lg bg-[#0B0F14] border border-white/12 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#E5A00D]"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleCreate}
                  className="h-9 px-4 rounded-lg bg-[#D97706] hover:bg-[#E5A00D] text-[#0B0F14] text-xs font-semibold cursor-pointer"
                >
                  Cifrar y guardar en agentes.dat
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {config.agents.map((agent) => (
              <div
                key={agent.id}
                className="rounded-xl bg-[#0F141B] border border-white/10 p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-display text-base font-semibold text-[#F8FAFC] truncate">
                        {agent.name}
                      </h3>
                      <p className="text-xs text-[#8B949E] mt-0.5">
                        {agent.specialty} · Nivel {agent.thinkingLevel}
                      </p>
                    </div>
                    {config.agents.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDelete(agent.id)}
                        title="Eliminar de agentes.dat"
                        className="text-[#6E7681] hover:text-[#F85149] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed text-[#CBD5E1]">{agent.systemPrompt}</p>
                </div>

                <div className="pt-3 border-t border-white/8 flex items-center justify-between text-xs">
                  <span className="font-mono text-[#6E7681]">
                    {new Date(agent.createdAt).toLocaleDateString('es-ES')}
                  </span>
                  {onOpenDevRunner && (
                    <button
                      type="button"
                      onClick={onOpenDevRunner}
                      className="text-[#E5A00D] hover:text-[#FDE68A] font-medium cursor-pointer"
                    >
                      Ejecutar en Panal Dev
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {config.agents.length === 0 && (
            <div className="py-12 text-center rounded-xl border border-dashed border-white/12">
              <Bot className="w-8 h-8 text-[#475569] mx-auto mb-3" />
              <p className="text-sm text-[#94A3B8]">No hay agentes registrados todavía.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
