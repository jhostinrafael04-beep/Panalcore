import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  UserPen,
} from 'lucide-react';
import {
  downloadAuthenticatedZip,
  fetchVaultFile,
  fetchVaultSummary,
  postVaultMessageApi,
  saveVaultConfigApi,
  updateIdentityApi,
  updatePermissionsApi,
} from '../api';
import type {
  VaultConfig,
  VaultFileDetail,
  VaultFileName,
  VaultFileSummary,
} from '../types';

export type CoreModuleId =
  | 'identidad'
  | 'certificado'
  | 'permisos'
  | 'historial'
  | 'comunicaciones'
  | 'configuracion';

interface CoreModuleViewProps {
  moduleId: CoreModuleId;
  config: VaultConfig;
  onConfigUpdated: (config: VaultConfig) => void;
  onRefreshGlobal: () => Promise<void>;
  onOpenExe?: () => void;
  onActivity: (msg: string) => void;
}

const MODULE_META: Record<
  CoreModuleId,
  { title: string; subtitle: string; file: VaultFileName }
> = {
  identidad: {
    title: 'Identidad',
    subtitle: 'Perfil criptográfico del propietario del ecosistema y cifrado automático en .panal/identidad.dat.',
    file: 'identidad.dat',
  },
  certificado: {
    title: 'Certificado',
    subtitle: 'Certificado digital Ed25519 autofirmado y huella SHA-256 que identifica tu núcleo Panalcore.',
    file: 'certificado.dat',
  },
  permisos: {
    title: 'Permisos',
    subtitle: 'Control de acceso granular (RBAC) sobre la bóveda .panal, agentes, automatizaciones y exportación.',
    file: 'permisos.dat',
  },
  historial: {
    title: 'Historial',
    subtitle: 'Registro de auditoría encadenado por hash SHA-256 de todas las operaciones del ecosistema.',
    file: 'historial.dat',
  },
  comunicaciones: {
    title: 'Comunicaciones',
    subtitle: 'Mensajes del sistema, respuestas de agentes y notas técnicas cifradas en reposo.',
    file: 'mensajes.dat',
  },
  configuracion: {
    title: 'Configuración',
    subtitle: 'Parámetros globales de Panalcore, estado de los 7 archivos .dat y respaldos cifrados.',
    file: 'configuracion.dat',
  },
};

const SCOPE_LABELS: Record<string, string> = {
  vaultRead: 'Leer archivos cifrados de .panal',
  vaultWrite: 'Escribir y actualizar .panal',
  keyRotation: 'Rotar claves maestras AES-256-GCM',
  agentExecution: 'Ejecutar agentes inteligentes',
  automationRun: 'Ejecutar flujos de automatización',
  codeOptimization: 'Optimizar código mediante IA',
  docGeneration: 'Generar documentación técnica',
  exePackaging: 'Generar kit de compilación Windows (.exe)',
  exportBackup: 'Descargar respaldo cifrado .panal',
};

interface HistoryItem {
  id: string;
  timestamp: string;
  action: string;
  actor: string;
  category: string;
  detail: string;
  prevHash: string;
  entryHash: string;
}

interface MessageItem {
  id: string;
  timestamp: string;
  sender: string;
  channel: 'sistema' | 'agente' | 'usuario';
  subject: string;
  body: string;
}

export function CoreModuleView({
  moduleId,
  config,
  onConfigUpdated,
  onRefreshGlobal,
  onOpenExe,
  onActivity,
}: CoreModuleViewProps) {
  const meta = MODULE_META[moduleId];
  const [tab, setTab] = useState<'module' | 'cipher'>('module');
  const [detail, setDetail] = useState<VaultFileDetail | null>(null);
  const [allFiles, setAllFiles] = useState<VaultFileSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Editable identity profile (identidad)
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editOrg, setEditOrg] = useState('');
  const [savingIdentity, setSavingIdentity] = useState(false);

  // History filter
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyCategory, setHistoryCategory] = useState('all');

  // Communications
  const [channelFilter, setChannelFilter] = useState<'all' | 'sistema' | 'agente' | 'usuario'>('all');
  const [msgSubject, setMsgSubject] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  // Config form
  const [thinkingLevel, setThinkingLevel] = useState<'low' | 'medium' | 'high'>(config.thinkingLevel);
  const [autoLockMinutes, setAutoLockMinutes] = useState(config.autoLockMinutes);
  const [editorTabSize, setEditorTabSize] = useState(config.editorTabSize);
  const [savingConfig, setSavingConfig] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [fileData, summary] = await Promise.all([
        fetchVaultFile(meta.file),
        fetchVaultSummary(),
      ]);
      setDetail(fileData);
      setAllFiles(summary.files);
      setEditName(summary.user.fullName);
      setEditEmail(summary.user.email);
      setEditOrg(summary.user.organization);
      setThinkingLevel(summary.config.thinkingLevel);
      setAutoLockMinutes(summary.config.autoLockMinutes);
      setEditorTabSize(summary.config.editorTabSize);
    } catch (err) {
      setError(err instanceof Error ? err.message : `No se pudo leer .panal/${meta.file}.`);
    } finally {
      setLoading(false);
    }
  }, [meta.file]);

  useEffect(() => {
    setTab('module');
    setNotice(null);
    loadData();
  }, [loadData]);

  const handleSaveIdentity = async () => {
    if (!editName.trim() || !editEmail.trim()) {
      setError('Nombre completo y correo electrónico son obligatorios.');
      return;
    }
    setError(null);
    setNotice(null);
    setSavingIdentity(true);
    try {
      const updated = await updateIdentityApi({
        fullName: editName.trim(),
        email: editEmail.trim(),
        organization: editOrg.trim() || 'Panalcore',
      });
      await loadData();
      await onRefreshGlobal();
      setNotice(`Identidad de ${updated.fullName} actualizada y cifrada en .panal/identidad.dat.`);
      onActivity('Perfil de identidad actualizado en .panal/identidad.dat.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la identidad.');
    } finally {
      setSavingIdentity(false);
    }
  };

  const handleToggleScope = async (key: string, currentVal: boolean) => {
    setError(null);
    setNotice(null);
    try {
      await updatePermissionsApi({ [key]: !currentVal });
      await loadData();
      setNotice('Matriz de permisos actualizada en .panal/permisos.dat.');
      onActivity(`Permiso "${key}" actualizado en .panal/permisos.dat.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar permisos.');
    }
  };

  const handleSendMessage = async () => {
    if (!msgSubject.trim() || !msgBody.trim()) {
      setError('Asunto y contenido son obligatorios.');
      return;
    }
    setError(null);
    setNotice(null);
    setSendingMsg(true);
    try {
      await postVaultMessageApi(msgSubject.trim(), msgBody.trim());
      setMsgSubject('');
      setMsgBody('');
      await loadData();
      setNotice('Comunicación cifrada y registrada en .panal/mensajes.dat.');
      onActivity('Nuevo mensaje cifrado en .panal/mensajes.dat.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar el mensaje.');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleSaveConfig = async () => {
    setError(null);
    setNotice(null);
    setSavingConfig(true);
    try {
      const updated = await saveVaultConfigApi({
        thinkingLevel,
        autoLockMinutes,
        editorTabSize,
      });
      onConfigUpdated(updated);
      await loadData();
      setNotice('Preferencias cifradas y guardadas en .panal/configuracion.dat.');
      onActivity('Configuración de Panalcore actualizada en .panal/configuracion.dat.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error guardando configuración.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleExportVault = async () => {
    setError(null);
    try {
      await downloadAuthenticatedZip('/api/export/panal-zip', 'panalcore-boveda-cifrada.zip');
      onActivity('Respaldo cifrado .panal descargado.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error exportando .panal.');
    }
  };

  const obj = (detail?.decrypted && !Array.isArray(detail.decrypted)
    ? (detail.decrypted as Record<string, unknown>)
    : null);

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-[1320px]">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-white/8">
        <div>
          <p className="font-mono text-xs text-[#E5A00D] mb-1">
            .panal/{meta.file} · AES-256-GCM
          </p>
          <h1 className="font-display text-2xl font-semibold text-[#F8FAFC]">
            {meta.title}
          </h1>
          <p className="text-sm text-[#94A3B8] mt-1">{meta.subtitle}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex p-0.5 rounded-lg bg-[#11161D] border border-white/10">
            <button
              type="button"
              onClick={() => setTab('module')}
              className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer whitespace-nowrap ${
                tab === 'module'
                  ? 'bg-[#D97706] text-[#0B0F14] font-semibold'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              Módulo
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
            onClick={loadData}
            title="Refrescar y verificar integridad"
            className="h-8 w-8 rounded-lg border border-white/12 flex items-center justify-center text-[#CBD5E1] hover:bg-white/[0.05] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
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

      {loading || !detail ? (
        <div className="py-16 text-center text-sm text-[#8B949E]">
          Descifrando .panal/{meta.file}...
        </div>
      ) : tab === 'cipher' ? (
        <div className="rounded-xl bg-[#0D1117] border border-white/10 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
            <span>Cabecera: {detail.envelope.magic} · Algoritmo: {detail.envelope.algorithm} · KDF: {detail.envelope.kdf}</span>
            <span className="font-mono">Versión clave: v{detail.envelope.keyVersion}</span>
          </div>
          <pre className="p-4 rounded-lg bg-[#0B0F14] border border-white/8 overflow-auto font-mono text-xs leading-relaxed text-[#FDE68A] max-h-[520px]">
            <code>{JSON.stringify(detail.envelope, null, 2)}</code>
          </pre>
        </div>
      ) : moduleId === 'identidad' && obj ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-7 rounded-xl bg-[#0F141B] border border-white/10 p-6 space-y-5">
            <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
              Perfil verificado en .panal/identidad.dat
            </h2>
            <dl className="divide-y divide-white/8 text-sm">
              {[
                ['Nombre completo', String(obj.fullName ?? '')],
                ['Correo electrónico', String(obj.email ?? '')],
                ['Organización', String(obj.organization ?? '')],
                ['Rol en ecosistema', String(obj.role ?? 'architect')],
                ['Versión de clave AES-256', `v${String(obj.keyVersion ?? 1)}`],
                ['MFA TOTP (RFC 6238)', obj.mfaEnabled ? 'Activo y verificado' : 'Inactivo'],
                ['Secreto TOTP', String(obj.totpSecretMasked ?? '••••••••')],
                ['Códigos de recuperación disponibles', `${String(obj.recoveryCodesRemaining ?? 0)} de ${String(obj.recoveryCodesTotal ?? 6)}`],
                ['Identificador único', String(obj.id ?? '')],
                ['Fecha de creación', new Date(String(obj.createdAt ?? '')).toLocaleString('es-ES')],
              ].map(([label, val]) => (
                <div key={label} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <dt className="text-[#8B949E]">{label}</dt>
                  <dd className="font-mono text-[13px] text-[#F1F5F9] break-all">{val}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="xl:col-span-5 rounded-xl bg-[#11161D] border border-white/10 p-6 space-y-4 h-fit">
            <div className="flex items-center gap-2 text-[#F8FAFC]">
              <UserPen className="w-4 h-4 text-[#E5A00D]" />
              <h2 className="font-display text-base font-semibold">Editar identidad</h2>
            </div>
            <p className="text-xs leading-relaxed text-[#94A3B8]">
              Actualiza tus datos de propietario. Los cambios se cifran automáticamente con AES-256-GCM dentro de <code className="font-mono text-[#FDE68A]">.panal/identidad.dat</code>.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-[#CBD5E1] mb-1">Nombre completo</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Ej. Sofía Morales"
                  className="w-full h-10 px-3 rounded-lg bg-[#0B0F14] border border-white/12 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#E5A00D]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#CBD5E1] mb-1">Correo electrónico</label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="dev@empresa.com"
                  className="w-full h-10 px-3 rounded-lg bg-[#0B0F14] border border-white/12 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#E5A00D]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#CBD5E1] mb-1">Organización</label>
                <input
                  type="text"
                  value={editOrg}
                  onChange={(e) => setEditOrg(e.target.value)}
                  placeholder="Panalcore"
                  className="w-full h-10 px-3 rounded-lg bg-[#0B0F14] border border-white/12 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#E5A00D]"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={handleSaveIdentity}
              disabled={savingIdentity}
              className="w-full h-10 rounded-lg bg-[#D97706] hover:bg-[#E5A00D] disabled:opacity-55 text-[#0B0F14] text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingIdentity ? 'Guardando...' : 'Guardar en identidad.dat'}</span>
            </button>
          </div>
        </div>
      ) : moduleId === 'certificado' && obj ? (
        <div className="space-y-6">
          <div className="rounded-xl bg-[#0F141B] border border-white/10 p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[#3FB950] text-sm font-medium">
                <ShieldCheck className="w-5 h-5" />
                <span>Certificado {obj.status === 'valid' ? 'válido y verificado' : 'revocado'}</span>
              </div>
              <span className="font-mono text-xs text-[#94A3B8]">{String(obj.algorithm ?? '')}</span>
            </div>

            <dl className="divide-y divide-white/8 text-sm">
              {[
                ['Número de serie', String(obj.serialNumber ?? '')],
                ['Emisor (Issuer)', String(obj.issuer ?? '')],
                ['Sujeto (Subject)', String(obj.subject ?? '')],
                ['Huella SHA-256', String(obj.fingerprintSha256 ?? '')],
                ['Emitido', new Date(String(obj.issuedAt ?? '')).toLocaleString('es-ES')],
                ['Vence', new Date(String(obj.expiresAt ?? '')).toLocaleString('es-ES')],
              ].map(([label, val]) => (
                <div key={label} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <dt className="text-[#8B949E] shrink-0">{label}</dt>
                  <dd className="font-mono text-xs text-[#F1F5F9] break-all">{val}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-xl bg-[#0D1117] border border-white/10 p-5">
              <p className="text-xs font-medium text-[#CBD5E1] mb-2">Clave pública (Ed25519 PEM)</p>
              <pre className="p-3 rounded-lg bg-[#0B0F14] font-mono text-[11.5px] leading-relaxed text-[#CBD5E1] overflow-x-auto">
                <code>{String(obj.publicKeyPem ?? '')}</code>
              </pre>
            </div>
            <div className="rounded-xl bg-[#0D1117] border border-white/10 p-5">
              <p className="text-xs font-medium text-[#CBD5E1] mb-2">Firma digital (hexadecimal)</p>
              <pre className="p-3 rounded-lg bg-[#0B0F14] font-mono text-[11.5px] leading-relaxed text-[#FDE68A] break-all whitespace-pre-wrap">
                <code>{String(obj.signatureHex ?? '')}</code>
              </pre>
            </div>
          </div>
        </div>
      ) : moduleId === 'permisos' && obj ? (
        <div className="space-y-6">
          <div className="rounded-xl bg-[#0F141B] border border-white/10 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
                Capacidades habilitadas ({String(obj.role ?? 'Arquitecto Principal')})
              </h2>
              <span className="text-xs text-[#8B949E]">
                Actualizado: {new Date(String(obj.updatedAt ?? '')).toLocaleString('es-ES')}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {Object.entries((obj.scopes as Record<string, boolean>) ?? {}).map(([k, val]) => (
                <label
                  key={k}
                  className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg bg-[#131922] border border-white/8 cursor-pointer hover:border-white/16 transition-colors"
                >
                  <span className="text-xs text-[#E6EDF3]">{SCOPE_LABELS[k] || k}</span>
                  <input
                    type="checkbox"
                    checked={val}
                    onChange={() => handleToggleScope(k, val)}
                    className="accent-[#D97706] w-4 h-4 shrink-0"
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#0F141B]">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="border-b border-white/8 text-xs text-[#8B949E]">
                <tr>
                  <th className="px-4 py-3 font-medium">Recurso</th>
                  <th className="px-4 py-3 font-medium">Política</th>
                  <th className="px-4 py-3 font-medium">Regla</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8">
                {((obj.rules as Array<{ id: string; resource: string; access: string; note: string }>) ?? []).map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-mono text-xs text-[#F1F5F9]">{r.resource}</td>
                    <td className={`px-4 py-3 text-xs font-medium ${r.access === 'allow' ? 'text-[#3FB950]' : 'text-[#F85149]'}`}>
                      {r.access === 'allow' ? 'Permitir' : 'Bloquear'}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#94A3B8]">{r.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : moduleId === 'historial' && Array.isArray(detail.decrypted) ? (
        (() => {
          const rows = (detail.decrypted as HistoryItem[]).filter((item) => {
            const catOk = historyCategory === 'all' || item.category === historyCategory;
            const q = historyQuery.trim().toLowerCase();
            const qOk = !q || `${item.action} ${item.actor} ${item.detail}`.toLowerCase().includes(q);
            return catOk && qOk;
          });
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-[#6E7681] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={historyQuery}
                    onChange={(e) => setHistoryQuery(e.target.value)}
                    placeholder="Buscar evento, actor o detalle..."
                    className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#11161D] border border-white/10 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#E5A00D]"
                  />
                </div>
                <select
                  value={historyCategory}
                  onChange={(e) => setHistoryCategory(e.target.value)}
                  className="h-9 px-3 rounded-lg bg-[#11161D] border border-white/10 text-xs text-[#E6EDF3] focus:outline-none focus:border-[#E5A00D]"
                >
                  <option value="all">Todas las categorías</option>
                  <option value="security">Seguridad</option>
                  <option value="code">Código</option>
                  <option value="agent">Agentes</option>
                  <option value="automation">Automatización</option>
                  <option value="architecture">Arquitectura</option>
                  <option value="docs">Documentación</option>
                  <option value="cli">Terminal CLI</option>
                  <option value="export">Exportación</option>
                </select>
                <span className="text-xs text-[#8B949E] tabular-nums">{rows.length} eventos</span>
              </div>

              <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#0F141B]">
                <table className="w-full text-left border-collapse text-sm">
                  <thead className="border-b border-white/8 text-xs text-[#8B949E]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Fecha</th>
                      <th className="px-4 py-3 font-medium">Evento</th>
                      <th className="px-4 py-3 font-medium">Actor</th>
                      <th className="px-4 py-3 font-medium">Detalle</th>
                      <th className="px-4 py-3 font-medium">Hash SHA-256</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/8">
                    {rows.map((r) => (
                      <tr key={r.id} className="hover:bg-white/[0.02]">
                        <td className="px-4 py-3 font-mono text-xs text-[#8B949E] whitespace-nowrap tabular-nums">
                          {new Date(r.timestamp).toLocaleString('es-ES')}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-[#E5A00D] whitespace-nowrap">
                          {r.action}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#E6EDF3] whitespace-nowrap">{r.actor}</td>
                        <td className="px-4 py-3 text-xs text-[#CBD5E1]">{r.detail}</td>
                        <td className="px-4 py-3 font-mono text-[11px] text-[#6E7681] whitespace-nowrap">
                          {r.entryHash.slice(0, 12)}…
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()
      ) : moduleId === 'comunicaciones' && Array.isArray(detail.decrypted) ? (
        (() => {
          const messages = (detail.decrypted as MessageItem[]).filter(
            (m) => channelFilter === 'all' || m.channel === channelFilter
          );
          return (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              <div className="xl:col-span-4 rounded-xl bg-[#11161D] border border-white/10 p-5 space-y-4 h-fit">
                <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                  Nuevo mensaje cifrado
                </h2>
                <input
                  type="text"
                  value={msgSubject}
                  onChange={(e) => setMsgSubject(e.target.value)}
                  placeholder="Asunto"
                  className="w-full h-10 px-3 rounded-lg bg-[#0B0F14] border border-white/12 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#E5A00D]"
                />
                <textarea
                  rows={5}
                  value={msgBody}
                  onChange={(e) => setMsgBody(e.target.value)}
                  placeholder="Escribe una nota confidencial o instrucción interna para tu ecosistema..."
                  className="w-full p-3 rounded-lg bg-[#0B0F14] border border-white/12 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#E5A00D]"
                />
                <button
                  type="button"
                  onClick={handleSendMessage}
                  disabled={sendingMsg}
                  className="w-full h-10 rounded-lg bg-[#D97706] hover:bg-[#E5A00D] disabled:opacity-55 text-[#0B0F14] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>{sendingMsg ? 'Cifrando...' : 'Guardar en mensajes.dat'}</span>
                </button>
              </div>

              <div className="xl:col-span-8 space-y-4">
                <div className="flex items-center gap-2">
                  {(['all', 'sistema', 'agente', 'usuario'] as const).map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => setChannelFilter(ch)}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                        channelFilter === ch
                          ? 'bg-white/12 text-[#F8FAFC]'
                          : 'text-[#8B949E] hover:text-[#CBD5E1]'
                      }`}
                    >
                      {ch === 'all' ? 'Todos' : ch.charAt(0).toUpperCase() + ch.slice(1)}
                    </button>
                  ))}
                </div>

                <div className="space-y-3">
                  {messages.map((m) => (
                    <article
                      key={m.id}
                      className="rounded-xl bg-[#0F141B] border border-white/10 p-5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                          {m.subject}
                        </h3>
                        <span className="text-xs text-[#8B949E] tabular-nums">
                          {m.sender} · {m.channel} · {new Date(m.timestamp).toLocaleString('es-ES')}
                        </span>
                      </div>
                      <p className="text-sm text-[#CBD5E1] whitespace-pre-wrap leading-relaxed">
                        {m.body}
                      </p>
                    </article>
                  ))}
                </div>
              </div>
            </div>
          );
        })()
      ) : moduleId === 'configuracion' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <div className="xl:col-span-6 rounded-xl bg-[#11161D] border border-white/10 p-6 space-y-4">
              <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                Parámetros del núcleo Panalcore
              </h2>
              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs text-[#CBD5E1] mb-1">Nivel de razonamiento predeterminado</label>
                  <select
                    value={thinkingLevel}
                    onChange={(e) => setThinkingLevel(e.target.value as 'low' | 'medium' | 'high')}
                    className="w-full h-10 px-3 rounded-lg bg-[#0B0F14] border border-white/12 text-sm text-[#E6EDF3] focus:outline-none focus:border-[#E5A00D]"
                  >
                    <option value="low">Rápido (low)</option>
                    <option value="medium">Equilibrado (medium)</option>
                    <option value="high">Profundo (high)</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[#CBD5E1] mb-1">Bloqueo automático (min)</label>
                    <input
                      type="number"
                      min={5}
                      max={240}
                      value={autoLockMinutes}
                      onChange={(e) => setAutoLockMinutes(Number(e.target.value))}
                      className="w-full h-10 px-3 rounded-lg bg-[#0B0F14] border border-white/12 font-mono text-sm text-[#F8FAFC] tabular-nums focus:outline-none focus:border-[#E5A00D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#CBD5E1] mb-1">Indentación del editor</label>
                    <input
                      type="number"
                      min={2}
                      max={8}
                      value={editorTabSize}
                      onChange={(e) => setEditorTabSize(Number(e.target.value))}
                      className="w-full h-10 px-3 rounded-lg bg-[#0B0F14] border border-white/12 font-mono text-sm text-[#F8FAFC] tabular-nums focus:outline-none focus:border-[#E5A00D]"
                    />
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSaveConfig}
                disabled={savingConfig}
                className="h-10 px-5 rounded-lg bg-[#D97706] hover:bg-[#E5A00D] disabled:opacity-55 text-[#0B0F14] text-sm font-semibold cursor-pointer"
              >
                {savingConfig ? 'Guardando...' : 'Guardar en configuracion.dat'}
              </button>
            </div>

            <div className="xl:col-span-6 rounded-xl bg-[#11161D] border border-white/10 p-6 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                  Respaldo y distribución
                </h2>
                <p className="text-sm text-[#94A3B8] leading-relaxed">
                  Descarga tu bóveda completa <code className="font-mono text-[#FDE68A]">.panal/</code> con los 7 archivos cifrados o abre el empaquetador Windows (<code className="font-mono text-[#FDE68A]">.exe</code>) basado en Electron.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleExportVault}
                  className="h-10 px-4 rounded-lg bg-[#D97706] hover:bg-[#E5A00D] text-[#0B0F14] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Descargar .panal (.zip)</span>
                </button>
                {onOpenExe && (
                  <button
                    type="button"
                    onClick={onOpenExe}
                    className="h-10 px-4 rounded-lg border border-white/14 hover:bg-white/[0.05] text-[#F1F5F9] text-xs font-medium cursor-pointer"
                  >
                    Ir a Panal Dev (.exe)
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#0F141B]">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="border-b border-white/8 text-xs text-[#8B949E]">
                <tr>
                  <th className="px-4 py-3 font-medium">Archivo del núcleo</th>
                  <th className="px-4 py-3 font-medium">Algoritmo</th>
                  <th className="px-4 py-3 font-medium text-right">Tamaño</th>
                  <th className="px-4 py-3 font-medium">Clave</th>
                  <th className="px-4 py-3 font-medium">SHA-256</th>
                  <th className="px-4 py-3 font-medium">Integridad</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8">
                {allFiles.map((f) => (
                  <tr key={f.name}>
                    <td className="px-4 py-3 font-mono text-xs text-[#F8FAFC]">.panal/{f.name}</td>
                    <td className="px-4 py-3 font-mono text-xs text-[#94A3B8]">{f.algorithm}</td>
                    <td className="px-4 py-3 font-mono text-xs text-[#CBD5E1] text-right tabular-nums">
                      {f.sizeBytes.toLocaleString('es-ES')} B
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#94A3B8] tabular-nums">v{f.keyVersion}</td>
                    <td className="px-4 py-3 font-mono text-xs text-[#6E7681]">{f.sha256.slice(0, 14)}…</td>
                    <td className="px-4 py-3 text-xs text-[#3FB950]">
                      <span className="inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Verificado</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
