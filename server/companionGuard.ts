import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const DATA_ROOT = process.env.PANAL_DATA_DIR
  ? path.resolve(process.env.PANAL_DATA_DIR)
  : process.cwd();
const PANAL_DIR = path.resolve(DATA_ROOT, '.panal');
const NETWORK_KEY_FILE = path.resolve(PANAL_DIR, 'llave_red.dat');

const REG_ANCHOR_PATH = 'HKCU\\Software\\Panalcore\\SwarmAnchor';
const REG_ANCHOR_VALUE = 'AnchorData';

// Clave compartida del enjambre entre Panalcore, app-programacion, Guardian y Bibliotecaria
const SWARM_ROOT_SECRET =
  process.env.PANAL_CLUSTER_SECRET?.trim() ||
  'panalcore-swarm-2026-aes256-root-trust-v1';

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keyLen: 32 };

export interface CompanionRecord {
  id: string;
  name: string;
  exePath: string;
  sha256: string;
  required: boolean;
  addedAt: string;
}

export interface CompanionStatusItem extends CompanionRecord {
  exists: boolean;
  liveSha256: string | null;
  integrityOk: boolean;
  state: 'verificado' | 'modificado' | 'faltante' | 'pendiente';
}

export interface CompanionNetworkPayload {
  magic: 'PANAL_NET1';
  version: number;
  clusterId: string;
  packageId?: string;
  singlePackageLock?: boolean;
  ownerKeySalt?: string;
  ownerKeyHash?: string;
  machineGuidHash: string;
  updatedAt: string;
  companions: CompanionRecord[];
}

export interface SwarmAnchorRecord {
  magic: 'PANAL_ANCHOR1';
  packageId: string;
  machineGuidHash: string;
  singlePackageLock: true;
  ownerKeySalt: string;
  ownerKeyHash: string;
  sealedAt: string;
  updatedAt: string;
}

export interface BuildPackageLockRecord {
  magic: 'PANAL_BUILD_LOCK1';
  packageId: string;
  machineGuidHash: string;
  ownerKeySalt: string;
  ownerKeyHash: string;
  exportedAt: string;
}

export interface CompanionNetworkStatus {
  sealed: boolean;
  validForMachine: boolean;
  allCompanionsOk: boolean;
  singlePackageLock: boolean;
  packageId: string | null;
  anchorPresent: boolean;
  buildLockActive: boolean;
  machineFingerprint: string;
  keyFilePath: string;
  updatedAt: string | null;
  error: string | null;
  companions: CompanionStatusItem[];
  issuedOwnerKey?: string;
}

interface EncryptedNetworkEnvelope {
  magic: 'PANAL_NET1';
  algorithm: 'AES-256-GCM';
  kdf: 'scrypt';
  salt: string;
  iv: string;
  authTag: string;
  ciphertext: string;
  hmac: string;
  updatedAt: string;
}

const DEFAULT_COMPANIONS: Array<{ id: string; name: string; required: boolean }> = [
  { id: 'panalcore', name: 'Panalcore', required: true },
  { id: 'app-programacion', name: 'app-programacion', required: true },
  { id: 'guardian', name: 'Guardian', required: true },
  { id: 'bibliotecaria', name: 'Bibliotecaria', required: true },
];

const CORE_REQUIRED_IDS = ['panalcore', 'app-programacion', 'guardian'];

function getAnchorFilePath(): string {
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA?.trim() || path.join(os.homedir(), 'AppData', 'Local');
    return path.resolve(localAppData, 'Panalcore', '.ancla_red.json');
  }
  return path.resolve(DATA_ROOT, '.panal-ancla', '.ancla_red.json');
}

function getBuildLockCandidates(): string[] {
  const candidates: string[] = [];
  if (process.env.PANAL_BUILD_LOCK_FILE?.trim()) {
    candidates.push(path.resolve(process.env.PANAL_BUILD_LOCK_FILE.trim()));
  }
  candidates.push(path.resolve(process.cwd(), 'build', 'panal-package-lock.json'));
  return candidates;
}

function readBuildPackageLock(): BuildPackageLockRecord | null {
  for (const filePath of getBuildLockCandidates()) {
    if (!fs.existsSync(filePath)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<BuildPackageLockRecord>;
      if (
        parsed?.magic === 'PANAL_BUILD_LOCK1' &&
        typeof parsed.packageId === 'string' &&
        typeof parsed.machineGuidHash === 'string' &&
        typeof parsed.ownerKeySalt === 'string' &&
        typeof parsed.ownerKeyHash === 'string'
      ) {
        return parsed as BuildPackageLockRecord;
      }
    } catch {
      return {
        magic: 'PANAL_BUILD_LOCK1',
        packageId: 'invalid',
        machineGuidHash: 'invalid',
        ownerKeySalt: '',
        ownerKeyHash: '',
        exportedAt: '',
      };
    }
  }
  return null;
}

function normalizeOwnerKey(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

function generateOwnerKey(): string {
  const hex = crypto.randomBytes(10).toString('hex').toUpperCase();
  return `PNL-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}`;
}

function hashOwnerKey(ownerKey: string, salt?: Buffer): { saltB64: string; hashHex: string } {
  const usedSalt = salt ?? crypto.randomBytes(16);
  const derived = crypto.scryptSync(normalizeOwnerKey(ownerKey), usedSalt, SCRYPT_PARAMS.keyLen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
  });
  try {
    return {
      saltB64: usedSalt.toString('base64'),
      hashHex: derived.toString('hex'),
    };
  } finally {
    derived.fill(0);
  }
}

function verifyOwnerKey(ownerKey: string, saltB64: string, expectedHashHex: string): boolean {
  const normalized = normalizeOwnerKey(ownerKey);
  if (!normalized || !saltB64 || !expectedHashHex) return false;
  try {
    const salt = Buffer.from(saltB64, 'base64');
    const derived = crypto.scryptSync(normalized, salt, SCRYPT_PARAMS.keyLen, {
      N: SCRYPT_PARAMS.N,
      r: SCRYPT_PARAMS.r,
      p: SCRYPT_PARAMS.p,
    });
    const expected = Buffer.from(expectedHashHex, 'hex');
    try {
      return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
    } finally {
      derived.fill(0);
    }
  } catch {
    return false;
  }
}

function parseValidAnchor(rawJson: string): SwarmAnchorRecord | null {
  try {
    const parsed = JSON.parse(rawJson) as Partial<SwarmAnchorRecord>;
    if (
      parsed?.magic === 'PANAL_ANCHOR1' &&
      parsed.singlePackageLock === true &&
      typeof parsed.packageId === 'string' &&
      typeof parsed.machineGuidHash === 'string' &&
      typeof parsed.ownerKeySalt === 'string' &&
      typeof parsed.ownerKeyHash === 'string'
    ) {
      return parsed as SwarmAnchorRecord;
    }
    return null;
  } catch {
    return null;
  }
}

function readSwarmAnchor(): SwarmAnchorRecord | null {
  const anchorFile = getAnchorFilePath();
  if (fs.existsSync(anchorFile)) {
    try {
      const parsed = parseValidAnchor(fs.readFileSync(anchorFile, 'utf8'));
      if (parsed) return parsed;
    } catch {
      // fallback to registry
    }
  }

  if (process.platform === 'win32') {
    try {
      const out = execFileSync(
        'reg',
        ['query', REG_ANCHOR_PATH, '/v', REG_ANCHOR_VALUE],
        { encoding: 'utf8', windowsHide: true, timeout: 5000 }
      );
      const match = out.match(new RegExp(`${REG_ANCHOR_VALUE}\\s+REG_SZ\\s+([^\\r\\n]+)`, 'i'));
      if (match && match[1]?.trim()) {
        const decoded = Buffer.from(match[1].trim(), 'base64').toString('utf8');
        const parsed = parseValidAnchor(decoded);
        if (parsed) return parsed;
      }
    } catch {
      // registry key not present
    }
  }

  return null;
}

function writeSwarmAnchor(anchor: SwarmAnchorRecord): void {
  const serialized = JSON.stringify(anchor, null, 2);
  const anchorFile = getAnchorFilePath();
  const anchorDir = path.dirname(anchorFile);
  if (!fs.existsSync(anchorDir)) {
    fs.mkdirSync(anchorDir, { recursive: true, mode: 0o700 });
  }
  const tmpPath = `${anchorFile}.tmp`;
  fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, anchorFile);

  if (process.platform === 'win32') {
    try {
      const encoded = Buffer.from(serialized, 'utf8').toString('base64');
      execFileSync(
        'reg',
        ['add', REG_ANCHOR_PATH, '/v', REG_ANCHOR_VALUE, '/t', 'REG_SZ', '/d', encoded, '/f'],
        { windowsHide: true, timeout: 5000, stdio: 'ignore' }
      );
    } catch {
      // keep file anchor if registry write is denied
    }
  }
}

export function getHardwareMachineGuid(): string {
  if (process.platform === 'win32') {
    try {
      const out = execFileSync(
        'reg',
        ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
        { encoding: 'utf8', windowsHide: true, timeout: 5000 }
      );
      const match = out.match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i);
      if (match && match[1]?.trim()) {
        return match[1].trim().toLowerCase();
      }
    } catch {
      // fallback below
    }
  } else {
    try {
      if (fs.existsSync('/etc/machine-id')) {
        const id = fs.readFileSync('/etc/machine-id', 'utf8').trim();
        if (id) return id.toLowerCase();
      }
    } catch {
      // fallback below
    }
  }
  return `${os.hostname()}-${os.platform()}-${os.arch()}`.toLowerCase();
}

export function getMachineFingerprint(): string {
  return crypto.createHash('sha256').update(getHardwareMachineGuid(), 'utf8').digest('hex');
}

function deriveSwarmKey(salt: Buffer): Buffer {
  const material = `${SWARM_ROOT_SECRET}:${getHardwareMachineGuid()}`;
  return crypto.scryptSync(material, salt, SCRYPT_PARAMS.keyLen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
  });
}

function computeEnvelopeHmac(key: Buffer, iv: Buffer, authTag: Buffer, ciphertext: Buffer): string {
  return crypto
    .createHmac('sha256', key)
    .update(iv)
    .update(authTag)
    .update(ciphertext)
    .digest('hex');
}

export function computeFileSha256(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const buf = fs.readFileSync(filePath);
  hash.update(buf);
  return hash.digest('hex');
}

function sealPayload(payload: CompanionNetworkPayload): void {
  if (!fs.existsSync(PANAL_DIR)) {
    fs.mkdirSync(PANAL_DIR, { recursive: true, mode: 0o700 });
  }
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveSwarmKey(salt);

  try {
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();
    const hmac = computeEnvelopeHmac(key, iv, authTag, ciphertext);

    const envelope: EncryptedNetworkEnvelope = {
      magic: 'PANAL_NET1',
      algorithm: 'AES-256-GCM',
      kdf: 'scrypt',
      salt: salt.toString('base64'),
      iv: iv.toString('base64'),
      authTag: authTag.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
      hmac,
      updatedAt: payload.updatedAt,
    };

    const tmpPath = `${NETWORK_KEY_FILE}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(envelope, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, NETWORK_KEY_FILE);
  } finally {
    key.fill(0);
  }
}

export function decryptCompanionNetwork(): {
  payload: CompanionNetworkPayload | null;
  error: string | null;
} {
  if (!fs.existsSync(NETWORK_KEY_FILE)) {
    return { payload: null, error: 'Aún no se ha sellado .panal/llave_red.dat en este equipo.' };
  }

  let envelope: EncryptedNetworkEnvelope;
  try {
    envelope = JSON.parse(fs.readFileSync(NETWORK_KEY_FILE, 'utf8')) as EncryptedNetworkEnvelope;
  } catch {
    return { payload: null, error: 'El archivo .panal/llave_red.dat está dañado o ilegible.' };
  }

  if (envelope.magic !== 'PANAL_NET1' || !envelope.salt || !envelope.iv || !envelope.authTag || !envelope.ciphertext) {
    return { payload: null, error: 'Formato inválido en .panal/llave_red.dat.' };
  }

  const salt = Buffer.from(envelope.salt, 'base64');
  const iv = Buffer.from(envelope.iv, 'base64');
  const authTag = Buffer.from(envelope.authTag, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
  const key = deriveSwarmKey(salt);

  try {
    if (envelope.hmac) {
      const expectedHmac = computeEnvelopeHmac(key, iv, authTag, ciphertext);
      const a = Buffer.from(expectedHmac, 'hex');
      const b = Buffer.from(envelope.hmac, 'hex');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return {
          payload: null,
          error: 'Llave rechazada: este computador no coincide o .panal/llave_red.dat fue alterado.',
        };
      }
    }

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const payload = JSON.parse(decrypted) as CompanionNetworkPayload;

    const currentMachineHash = getMachineFingerprint();
    if (payload.machineGuidHash !== currentMachineHash) {
      return {
        payload: null,
        error: 'Equipo no autorizado: esta llave pertenece a otro computador.',
      };
    }

    return { payload, error: null };
  } catch {
    return {
      payload: null,
      error: 'No se pudo descifrar .panal/llave_red.dat: este computador no está autorizado.',
    };
  } finally {
    key.fill(0);
  }
}

export function getCompanionNetworkStatus(): CompanionNetworkStatus {
  const machineFingerprint = getMachineFingerprint();
  const sealed = fs.existsSync(NETWORK_KEY_FILE);
  const anchor = readSwarmAnchor();
  const buildLock = readBuildPackageLock();
  const buildLockActive = Boolean(buildLock);

  // 1) Build-time single-package lock embedded in packaged Panalcore.exe
  if (buildLock && buildLock.machineGuidHash !== machineFingerprint) {
    return {
      sealed,
      validForMachine: false,
      allCompanionsOk: false,
      singlePackageLock: true,
      packageId: buildLock.packageId === 'invalid' ? null : buildLock.packageId,
      anchorPresent: Boolean(anchor),
      buildLockActive: true,
      machineFingerprint,
      keyFilePath: NETWORK_KEY_FILE,
      updatedAt: null,
      error: 'Este paquete sellado de Panalcore está bloqueado exclusivamente para otro computador.',
      companions: [],
    };
  }

  // 2) Independent OS anchor survives uninstall/reinstall and deletion of .panal/
  if (anchor && anchor.machineGuidHash !== machineFingerprint) {
    return {
      sealed,
      validForMachine: false,
      allCompanionsOk: false,
      singlePackageLock: true,
      packageId: anchor.packageId,
      anchorPresent: true,
      buildLockActive,
      machineFingerprint,
      keyFilePath: NETWORK_KEY_FILE,
      updatedAt: anchor.updatedAt,
      error: 'El ancla de paquete único registrada en este equipo no coincide con este hardware.',
      companions: [],
    };
  }

  if (!sealed) {
    if (anchor) {
      return {
        sealed: false,
        validForMachine: false,
        allCompanionsOk: false,
        singlePackageLock: true,
        packageId: anchor.packageId,
        anchorPresent: true,
        buildLockActive,
        machineFingerprint,
        keyFilePath: NETWORK_KEY_FILE,
        updatedAt: anchor.updatedAt,
        error: 'Paquete único sellado ausente o eliminado (.panal/llave_red.dat). Restaura el archivo original o usa tu Llave de Propiedad.',
        companions: [],
      };
    }

    return {
      sealed: false,
      validForMachine: true,
      allCompanionsOk: false,
      singlePackageLock: buildLockActive,
      packageId: buildLock ? buildLock.packageId : null,
      anchorPresent: false,
      buildLockActive,
      machineFingerprint,
      keyFilePath: NETWORK_KEY_FILE,
      updatedAt: null,
      error: null,
      companions: DEFAULT_COMPANIONS.map((c) => ({
        ...c,
        exePath: '',
        sha256: '',
        addedAt: '',
        exists: false,
        liveSha256: null,
        integrityOk: false,
        state: 'pendiente',
      })),
    };
  }

  const { payload, error } = decryptCompanionNetwork();
  if (!payload) {
    return {
      sealed: true,
      validForMachine: false,
      allCompanionsOk: false,
      singlePackageLock: Boolean(anchor || buildLockActive),
      packageId: anchor?.packageId ?? buildLock?.packageId ?? null,
      anchorPresent: Boolean(anchor),
      buildLockActive,
      machineFingerprint,
      keyFilePath: NETWORK_KEY_FILE,
      updatedAt: null,
      error: error || 'Error verificando llave de compañeros.',
      companions: [],
    };
  }

  if (anchor && payload.packageId !== anchor.packageId) {
    return {
      sealed: true,
      validForMachine: false,
      allCompanionsOk: false,
      singlePackageLock: true,
      packageId: anchor.packageId,
      anchorPresent: true,
      buildLockActive,
      machineFingerprint,
      keyFilePath: NETWORK_KEY_FILE,
      updatedAt: payload.updatedAt,
      error: 'La llave .panal/llave_red.dat no corresponde al paquete único sellado en este computador.',
      companions: [],
    };
  }

  if (buildLock && payload.packageId !== buildLock.packageId) {
    return {
      sealed: true,
      validForMachine: false,
      allCompanionsOk: false,
      singlePackageLock: true,
      packageId: buildLock.packageId,
      anchorPresent: Boolean(anchor),
      buildLockActive: true,
      machineFingerprint,
      keyFilePath: NETWORK_KEY_FILE,
      updatedAt: payload.updatedAt,
      error: 'La llave .panal/llave_red.dat no pertenece al paquete único incrustado en este instalador.',
      companions: [],
    };
  }

  const companions: CompanionStatusItem[] = payload.companions.map((comp) => {
    const exists = Boolean(comp.exePath) && fs.existsSync(comp.exePath);
    let liveSha256: string | null = null;
    if (exists) {
      try {
        liveSha256 = computeFileSha256(comp.exePath);
      } catch {
        liveSha256 = null;
      }
    }
    const integrityOk = Boolean(exists && liveSha256 && comp.sha256 && liveSha256 === comp.sha256);
    const state: CompanionStatusItem['state'] = !exists
      ? 'faltante'
      : integrityOk
        ? 'verificado'
        : 'modificado';

    return {
      ...comp,
      exists,
      liveSha256,
      integrityOk,
      state,
    };
  });

  const allCompanionsOk =
    companions.length > 0 &&
    companions.every((c) => !c.required || c.state === 'verificado');

  return {
    sealed: true,
    validForMachine: true,
    allCompanionsOk,
    singlePackageLock: Boolean(payload.singlePackageLock || anchor || buildLockActive),
    packageId: payload.packageId ?? anchor?.packageId ?? buildLock?.packageId ?? null,
    anchorPresent: Boolean(anchor),
    buildLockActive,
    machineFingerprint,
    keyFilePath: NETWORK_KEY_FILE,
    updatedAt: payload.updatedAt,
    error: null,
    companions,
  };
}

export function isResealOwnerKeyRequired(): boolean {
  const anchor = readSwarmAnchor();
  if (anchor?.singlePackageLock) return true;
  const buildLock = readBuildPackageLock();
  if (buildLock && buildLock.ownerKeyHash) return true;
  if (fs.existsSync(NETWORK_KEY_FILE)) {
    const { payload } = decryptCompanionNetwork();
    if (payload?.singlePackageLock && payload.ownerKeyHash) return true;
  }
  return false;
}

export function sealCompanionNetwork(
  inputs: Array<{ id: string; name: string; exePath: string; required?: boolean }>,
  options?: { enableSinglePackageLock?: boolean; ownerKey?: string }
): CompanionNetworkStatus {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new Error('Debes indicar al menos los compañeros principales del ecosistema.');
  }

  const machineGuidHash = getMachineFingerprint();
  const existingAnchor = readSwarmAnchor();
  const buildLock = readBuildPackageLock();
  const existingDecrypted = fs.existsSync(NETWORK_KEY_FILE) ? decryptCompanionNetwork().payload : null;

  if (buildLock && buildLock.machineGuidHash !== machineGuidHash) {
    throw new Error('Este instalador sellado solo puede usarse en su computador original.');
  }

  if (existingAnchor && existingAnchor.machineGuidHash !== machineGuidHash) {
    throw new Error('El ancla del paquete único pertenece a otro computador.');
  }

  // Enforce owner key if single-package lock is already active anywhere
  const activeLockSalt =
    existingAnchor?.ownerKeySalt ||
    buildLock?.ownerKeySalt ||
    (existingDecrypted?.singlePackageLock ? existingDecrypted.ownerKeySalt : '') ||
    '';
  const activeLockHash =
    existingAnchor?.ownerKeyHash ||
    buildLock?.ownerKeyHash ||
    (existingDecrypted?.singlePackageLock ? existingDecrypted.ownerKeyHash : '') ||
    '';

  const alreadyLocked = Boolean(activeLockSalt && activeLockHash);
  if (alreadyLocked) {
    const provided = options?.ownerKey || '';
    if (!verifyOwnerKey(provided, activeLockSalt, activeLockHash)) {
      throw new Error('Llave de Propiedad inválida o faltante. Este paquete está protegido con bloqueo único.');
    }
  }

  const now = new Date().toISOString();
  const seenIds = new Set<string>();
  const companions: CompanionRecord[] = [];

  for (const raw of inputs) {
    const id = String(raw.id || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-');
    const name = String(raw.name || id).trim();
    const exePath = path.resolve(String(raw.exePath || '').trim());
    const required = raw.required !== false;

    if (!id || !name) {
      throw new Error('Cada compañero debe tener un identificador y nombre válido.');
    }
    if (seenIds.has(id)) {
      throw new Error(`Identificador de compañero duplicado: ${id}`);
    }
    seenIds.add(id);

    if (!raw.exePath?.trim() || !fs.existsSync(exePath)) {
      throw new Error(`No existe el ejecutable de "${name}" en: ${raw.exePath || '(vacío)'}`);
    }
    const stat = fs.statSync(exePath);
    if (!stat.isFile()) {
      throw new Error(`La ruta de "${name}" no apunta a un archivo .exe válido.`);
    }

    companions.push({
      id,
      name,
      exePath,
      sha256: computeFileSha256(exePath),
      required,
      addedAt: now,
    });
  }

  for (const reqId of CORE_REQUIRED_IDS) {
    if (!seenIds.has(reqId)) {
      const def = DEFAULT_COMPANIONS.find((d) => d.id === reqId);
      throw new Error(`Falta registrar al compañero obligatorio: ${def?.name ?? reqId} (${reqId}).`);
    }
  }

  const shouldLock = alreadyLocked || Boolean(options?.enableSinglePackageLock);
  const packageId =
    existingAnchor?.packageId ||
    buildLock?.packageId ||
    existingDecrypted?.packageId ||
    `PNL-PKG-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

  let issuedOwnerKey: string | undefined;
  let ownerKeySalt = activeLockSalt;
  let ownerKeyHash = activeLockHash;

  if (shouldLock && !alreadyLocked) {
    issuedOwnerKey = generateOwnerKey();
    const hashed = hashOwnerKey(issuedOwnerKey);
    ownerKeySalt = hashed.saltB64;
    ownerKeyHash = hashed.hashHex;
  }

  const payload: CompanionNetworkPayload = {
    magic: 'PANAL_NET1',
    version: 2,
    clusterId: 'panal-swarm-01',
    packageId,
    singlePackageLock: shouldLock,
    ...(shouldLock ? { ownerKeySalt, ownerKeyHash } : {}),
    machineGuidHash,
    updatedAt: now,
    companions,
  };

  sealPayload(payload);

  if (shouldLock) {
    writeSwarmAnchor({
      magic: 'PANAL_ANCHOR1',
      packageId,
      machineGuidHash,
      singlePackageLock: true,
      ownerKeySalt,
      ownerKeyHash,
      sealedAt: existingAnchor?.sealedAt ?? now,
      updatedAt: now,
    });
  }

  const status = getCompanionNetworkStatus();
  if (issuedOwnerKey) {
    status.issuedOwnerKey = issuedOwnerKey;
  }
  return status;
}

export function exportBuildPackageLock(): BuildPackageLockRecord {
  const anchor = readSwarmAnchor();
  const { payload } = decryptCompanionNetwork();
  const packageId = payload?.packageId || anchor?.packageId;
  const ownerKeySalt = payload?.ownerKeySalt || anchor?.ownerKeySalt;
  const ownerKeyHash = payload?.ownerKeyHash || anchor?.ownerKeyHash;
  const singleLocked = Boolean(payload?.singlePackageLock || anchor?.singlePackageLock);

  if (!singleLocked || !packageId || !ownerKeySalt || !ownerKeyHash) {
    throw new Error('Primero activa y sella el Bloqueo de paquete único para exportar panal-package-lock.json.');
  }

  return {
    magic: 'PANAL_BUILD_LOCK1',
    packageId,
    machineGuidHash: getMachineFingerprint(),
    ownerKeySalt,
    ownerKeyHash,
    exportedAt: new Date().toISOString(),
  };
}

export function refreshCompanionHash(companionId: string, exePath: string): CompanionNetworkStatus | null {
  if (!fs.existsSync(NETWORK_KEY_FILE)) return null;
  const { payload } = decryptCompanionNetwork();
  if (!payload) return null;

  const resolved = path.resolve(exePath);
  if (!fs.existsSync(resolved)) return null;

  const target = payload.companions.find((c) => c.id === companionId);
  if (!target) return null;

  target.exePath = resolved;
  target.sha256 = computeFileSha256(resolved);
  payload.updatedAt = new Date().toISOString();
  sealPayload(payload);
  return getCompanionNetworkStatus();
}

export function verifyStrictStartup(
  currentAgentId: string,
  currentExePath?: string
): { ok: boolean; reason?: string; status: CompanionNetworkStatus } {
  const status = getCompanionNetworkStatus();
  if (!status.sealed) {
    return {
      ok: false,
      reason: 'Acceso bloqueado: no existe la llave cifrada .panal/llave_red.dat en este computador.',
      status,
    };
  }
  if (!status.validForMachine) {
    return {
      ok: false,
      reason: status.error || 'Acceso bloqueado: este computador no coincide con la llave cifrada.',
      status,
    };
  }

  const missing = status.companions.filter((c) => c.required && c.state === 'faltante');
  if (missing.length > 0) {
    return {
      ok: false,
      reason: `Acceso bloqueado: faltan los compañeros obligatorios: ${missing.map((m) => m.name).join(', ')}.`,
      status,
    };
  }

  const tampered = status.companions.filter((c) => c.state === 'modificado');
  if (tampered.length > 0) {
    return {
      ok: false,
      reason: `Alerta de integridad: se detectó modificación no autorizada en: ${tampered.map((t) => t.name).join(', ')}.`,
      status,
    };
  }

  const selfEntry = status.companions.find((c) => c.id === currentAgentId);
  if (!selfEntry) {
    return {
      ok: false,
      reason: `Agente no autorizado: "${currentAgentId}" no está firmado en .panal/llave_red.dat.`,
      status,
    };
  }

  if (currentExePath && fs.existsSync(currentExePath)) {
    const runningHash = computeFileSha256(currentExePath);
    if (runningHash !== selfEntry.sha256) {
      return {
        ok: false,
        reason: `Ejecutable alterado o clonado: la firma de "${selfEntry.name}" no coincide con .panal/llave_red.dat.`,
        status,
      };
    }
  }

  return { ok: true, status };
}
