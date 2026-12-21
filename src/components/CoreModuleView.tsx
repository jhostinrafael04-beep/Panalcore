import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FolderOpen,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  UserPen,
} from 'lucide-react';
import {
  downloadAuthenticatedZip,
  downloadBuildPackageLockApi,
  fetchCompanionStatusApi,
  fetchVaultFile,
  fetchVaultSummary,
  pickCompanionExeApi,
  postVaultMessageApi,
  saveVaultConfigApi,
  sealCompanionNetworkApi,
  updateIdentityApi,
  updatePermissionsApi,
} from '../api';
import type {
  CompanionNetworkStatus,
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

  // Encrypted Companion Network (.panal/llave_red.dat)
  const [companionNet, setCompanionNet] = useState<CompanionNetworkStatus | null>(null);
  const [companionDrafts, setCompanionDrafts] = useState<
    Array<{ id: string; name: string; exePath: string; required: boolean; state?: string; sha256?: string }>
  >([]);
  const [newCompName, setNewCompName] = useState('');
  const [sealingNetwork, setSealingNetwork] = useState(false);
  const [enableSingleLock, setEnableSingleLock] = useState(false);
  const [ownerKeyInput, setOwnerKeyInput] = useState('');
  const [issuedOwnerKey, setIssuedOwnerKey] = useState<string | null>(null);
  const [copiedOwnerKey, setCopiedOwnerKey] = useState(false);
  const [exportingLock, setExportingLock] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [fileData, summary, compStatus] = await Promise.all([
        fetchVaultFile(meta.file),
        fetchVaultSummary(),
        moduleId === 'certificado' ? fetchCompanionStatusApi() : Promise.resolve(null),
      ]);
      setDetail(fileData);
      setAllFiles(summary.files);
      setEditName(summary.user.fullName);
      setEditEmail(summary.user.email);
      setEditOrg(summary.user.organization);
      setThinkingLevel(summary.config.thinkingLevel);
      setAutoLockMinutes(summary.config.autoLockMinutes);
      setEditorTabSize(summary.config.editorTabSize);
      if (compStatus) {
        setCompanionNet(compStatus);
        setCompanionDrafts(
          compStatus.companions.map((c) => ({
            id: c.id,
            name: c.name,
            exePath: c.exePath || (c.id === 'panalcore' && compStatus.selfExecPath ? compStatus.selfExecPath : ''),
            required: c.required,
            state: c.state,
            sha256: c.sha256,
          }))
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `No se pudo leer .panal/${meta.file}.`);
    } finally {
      setLoading(false);
    }
  }, [meta.file, moduleId]);

  useEffect(() => {
    setTab('module');
    setNotice(null);
    loadData();
  }, [loadData]);

  const handlePickCompanionExe = async (idx: number) => {
    setError(null);
    try {
      const res = await pickCompanionExeApi();
      if (res.cancelled || !res.exePath) return;
      setCompanionDrafts((prev) =>
        prev.map((item, i) => (i === idx ? { ...item, exePath: res.exePath! } : item))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo abrir el selector de ejecutables.');
    }
  };

  const handleAddCompanionRow = () => {
    const cleanName = newCompName.trim();
    if (!cleanName) return;
    const cleanId = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!cleanId || companionDrafts.some((c) => c.id === cleanId)) {
      setError('Ese compañero ya existe o el nombre no es válido.');
      return;
    }
    setCompanionDrafts((prev) => [
      ...prev,
      { id: cleanId, name: cleanName, exePath: '', required: true, state: 'pendiente' },
    ]);
    setNewCompName('');
  };

  const handleSealCompanionNetwork = async () => {
    setError(null);
    setNotice(null);
    setSealingNetwork(true);
    try {
      const updated = await sealCompanionNetworkApi(
        companionDrafts.map((c) => ({
          id: c.id,
          name: c.name,
          exePath: c.exePath,
          required: c.required,
        })),
        {
          enableSinglePackageLock: Boolean(companionNet?.singlePackageLock || enableSingleLock),
          ownerKey: ownerKeyInput,
        }
      );
      setCompanionNet(updated);
      setCompanionDrafts(
        updated.companions.map((c) => ({
          id: c.id,
          name: c.name,
          exePath: c.exePath,
          required: c.required,
          state: c.state,
          sha256: c.sha256,
        }))
      );
      setOwnerKeyInput('');
      if (updated.issuedOwnerKey) {
        setIssuedOwnerKey(updated.issuedOwnerKey);
        setCopiedOwnerKey(false);
        setNotice('Paquete único sellado. Guarda tu Llave de Propiedad ahora: solo se muestra una vez.');
      } else {
        setNotice('Llave cifrada de compañeros sellada en .panal/llave_red.dat para este computador.');
      }
      onActivity(`Red de ${updated.companions.length} compañeros sellada en .panal/llave_red.dat.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo sellar .panal/llave_red.dat.');
    } finally {
      setSealingNetwork(false);
    }
  };

  const handleCopyOwnerKey = async () => {
    if (!issuedOwnerKey) return;
    try {
      await navigator.clipboard.writeText(issuedOwnerKey);
      setCopiedOwnerKey(true);
    } catch {
      setError('No se pudo copiar automáticamente; selecciona y copia la llave manualmente.');
    }
  };

  const handleExportBuildLock = async () => {
    setError(null);
    setExportingLock(true);
    try {
      await downloadBuildPackageLockApi();
      setNotice('Archivo panal-package-lock.json descargado. Colócalo en build/ antes de compilar tu instalador final.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo exportar panal-package-lock.json.');
    } finally {
      setExportingLock(false);
    }
  };

  const handleQuickAddBibliotecaria = () => {
    if (companionDrafts.some((c) => c.id === 'bibliotecaria')) return;
    setCompanionDrafts((prev) => [
      ...prev,
      { id: 'bibliotecaria', name: 'Bibliotecaria', exePath: '', required: true, state: 'pendiente' },
    ]);
  };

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

          {/* Encrypted Companion Network (.panal/llave_red.dat) */}
          <div className="rounded-xl bg-[#0F141B] border border-[#D97706]/30 p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/8">
              <div>
                <p className="font-mono text-xs text-[#E5A00D] mb-1">
                  .panal/llave_red.dat · AES-256-GCM + Hardware PC
                </p>
                <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
                  Red de compañeros autorizados (protección anticopia)
                </h2>
                <p className="text-xs text-[#94A3B8] mt-1">
                  Vincula los ejecutables de Panalcore, app-programacion, Guardian y futuros compañeros a este PC. Si alguien copia un .exe a otro equipo o modifica un archivo, se bloqueará automáticamente.
                </p>
              </div>
              <div className="shrink-0 flex items-center gap-2 text-xs">
                {companionNet?.sealed ? (
                  companionNet.allCompanionsOk && companionNet.validForMachine ? (
                    <span className="inline-flex items-center gap-1.5 text-[#3FB950] font-medium">
                      <ShieldCheck className="w-4 h-4" />
                      Red sellada y verificada
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-[#FFA198] font-medium">
                      <AlertTriangle className="w-4 h-4" />
                      Alerta de integridad / faltante
                    </span>
                  )
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-[#FDE68A] font-medium">
                    <Lock className="w-4 h-4" />
                    Pendiente de sellar
                  </span>
                )}
              </div>
            </div>

            {companionNet && (
              <div className="text-[11.5px] font-mono text-[#8B949E] flex flex-wrap gap-4">
                <span>ID Equipo: {companionNet.machineFingerprint.slice(0, 18)}...</span>
                {companionNet.packageId && (
                  <span className="text-[#FDE68A]">Paquete: {companionNet.packageId}</span>
                )}
                {companionNet.singlePackageLock && (
                  <span className="text-[#3FB950]">● Bloqueo único activo</span>
                )}
                {companionNet.anchorPresent && (
                  <span className="text-[#3FB950]">● Ancla SO activa</span>
                )}
                {companionNet.buildLockActive && (
                  <span className="text-[#3FB950]">● Candado en instalador</span>
                )}
                {companionNet.updatedAt && (
                  <span>Último sellado: {new Date(companionNet.updatedAt).toLocaleString('es-ES')}</span>
                )}
              </div>
            )}

            {issuedOwnerKey && (
              <div className="rounded-lg bg-[#D97706]/12 border border-[#E5A00D]/45 p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-[#FDE68A] inline-flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5" />
                      Llave de Propiedad (solo se muestra una vez)
                    </p>
                    <p className="text-[11.5px] text-[#CBD5E1]">
                      Guárdala fuera de este PC (USB o gestor de contraseñas). Solo se guarda su huella cifrada y será obligatoria para volver a sellar o actualizar tus .exe.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyOwnerKey()}
                    className="h-8 px-3 rounded-md bg-[#D97706] hover:bg-[#E5A00D] text-[#0B0F14] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedOwnerKey ? 'Copiada' : 'Copiar'}</span>
                  </button>
                </div>
                <div className="rounded-md bg-[#0B0F14] border border-white/10 px-3 py-2 font-mono text-sm text-[#F8FAFC] select-all tracking-wider">
                  {issuedOwnerKey}
                </div>
              </div>
            )}

            <div className="space-y-3">
              {companionDrafts.map((comp, idx) => {
                const isCore = ['panalcore', 'app-programacion', 'guardian'].includes(comp.id);
                const stateColor =
                  comp.state === 'verificado'
                    ? 'text-[#3FB950]'
                    : comp.state === 'modificado' || comp.state === 'faltante'
                      ? 'text-[#FFA198]'
                      : 'text-[#94A3B8]';
                return (
                  <div
                    key={comp.id}
                    className="rounded-lg bg-[#0B0F14] border border-white/8 p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[#F8FAFC]">{comp.name}</span>
                        <span className="font-mono text-[11px] text-[#6E7681]">({comp.id})</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className={`font-mono text-[11px] ${stateColor}`}>
                          {comp.state === 'verificado'
                            ? '✓ SHA-256 verificado'
                            : comp.state === 'modificado'
                              ? '✕ Modificado (bloqueado)'
                              : comp.state === 'faltante'
                                ? '✕ .exe no encontrado'
                                : 'Pendiente de sellar'}
                        </span>
                        {!isCore && (
                          <button
                            type="button"
                            onClick={() =>
                              setCompanionDrafts((prev) => prev.filter((_, i) => i !== idx))
                            }
                            title="Quitar compañero"
                            className="text-[#8B949E] hover:text-[#FFA198] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={comp.exePath}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCompanionDrafts((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, exePath: val } : item))
                          );
                        }}
                        placeholder={`Ruta del ejecutable de ${comp.name} (ej. C:\\...\\${comp.id}.exe)`}
                        className="flex-1 min-w-[240px] h-9 px-3 rounded-lg bg-[#11161D] border border-white/10 font-mono text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#E5A00D]"
                      />
                      <button
                        type="button"
                        onClick={() => void handlePickCompanionExe(idx)}
                        className="h-9 px-3 rounded-lg border border-white/12 hover:bg-white/[0.06] text-xs text-[#E6EDF3] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <FolderOpen className="w-3.5 h-3.5 text-[#E5A00D]" />
                        <span>Buscar .exe</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="rounded-lg bg-[#0B0F14] border border-white/8 p-3.5 space-y-3">
              {!companionNet?.singlePackageLock ? (
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enableSingleLock}
                    onChange={(e) => setEnableSingleLock(e.target.checked)}
                    className="mt-0.5 accent-[#D97706]"
                  />
                  <span className="text-xs text-[#CBD5E1] leading-relaxed">
                    <strong className="text-[#F8FAFC]">Activar bloqueo de paquete único (antirreinstalación):</strong>{' '}
                    crea un ancla fuera de <code className="font-mono text-[#FDE68A]">.panal/</code> y genera una Llave de Propiedad de un solo uso para impedir que alguien cree otro sello nuevo o borre la llave en este PC.
                  </span>
                </label>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <div className="flex items-center gap-2 text-xs text-[#FDE68A] shrink-0">
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Llave de Propiedad (obligatoria para resellar):</span>
                  </div>
                  <input
                    type="password"
                    value={ownerKeyInput}
                    onChange={(e) => setOwnerKeyInput(e.target.value)}
                    placeholder="PNL-XXXX-XXXX-XXXX-XXXX-XXXX"
                    className="flex-1 min-w-[220px] h-9 px-3 rounded-lg bg-[#11161D] border border-[#E5A00D]/35 font-mono text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#E5A00D]"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-col gap-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={newCompName}
                    onChange={(e) => setNewCompName(e.target.value)}
                    placeholder="Añadir futuro compañero (ej. VigilanteRed)"
                    className="h-9 w-64 px-3 rounded-lg bg-[#0B0F14] border border-white/10 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#E5A00D]"
                  />
                  <button
                    type="button"
                    onClick={handleAddCompanionRow}
                    className="h-9 px-3 rounded-lg border border-white/12 hover:bg-white/[0.06] text-xs text-[#CBD5E1] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Añadir</span>
                  </button>
                  {!companionDrafts.some((c) => c.id === 'bibliotecaria') && (
                    <button
                      type="button"
                      onClick={handleQuickAddBibliotecaria}
                      className="h-9 px-3 rounded-lg border border-[#E5A00D]/35 hover:bg-[#D97706]/12 text-xs text-[#FDE68A] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Bibliotecaria</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {companionNet?.singlePackageLock && (
                    <button
                      type="button"
                      onClick={() => void handleExportBuildLock()}
                      disabled={exportingLock}
                      className="h-10 px-3.5 rounded-lg border border-white/12 hover:bg-white/[0.06] disabled:opacity-55 text-xs text-[#E6EDF3] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 text-[#E5A00D]" />
                      <span>{exportingLock ? 'Exportando...' : 'Exportar candado de instalador'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSealCompanionNetwork()}
                    disabled={sealingNetwork}
                    className="h-10 px-4 rounded-lg bg-[#D97706] hover:bg-[#E5A00D] disabled:opacity-55 text-[#0B0F14] text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>{sealingNetwork ? 'Sellando llave...' : 'Sellar llave cifrada (.panal/llave_red.dat)'}</span>
                  </button>
                </div>
              </div>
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
