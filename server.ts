import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import {
  VAULT_FILES,
  appendHistory,
  appendMessage,
  ensureAgentesFile,
  ensureAutoWorkspaceVault,
  generateTotpSetup,
  getVaultFileSummaries,
  initializeVault,
  isValidVaultFile,
  isVaultInitialized,
  readDecryptedFile,
  readRawEnvelope,
  rotateVaultKeys,
  unlockVault,
  updateIdentityProfile,
  verifyTotpCode,
  writeEncryptedFile,
  type IdentityData,
  type PermissionMatrix,
  type VaultConfig,
  type VaultFileName,
  type SavedAgent,
  type SavedAutomation,
} from './server/cryptoVault.ts';
import {
  checkUnlockRateLimit,
  createSession,
  destroySession,
  recordUnlockAttempt,
  requireVaultSession,
  updateSessionKeys,
  type AuthedRequest,
} from './server/auth.ts';
import {
  generateAppBlueprint,
  generateDocumentation,
  optimizeCode,
  runAgentTask,
  runAutomationStep,
  runCliAssistant,
  suggestArchitecture,
} from './server/gemini.ts';
import { buildEncryptedVaultZip, buildWindowsExeKitZip } from './server/exePackager.ts';
import {
  exportBuildPackageLock,
  getCompanionNetworkStatus,
  isResealOwnerKeyRequired,
  sealCompanionNetwork,
} from './server/companionGuard.ts';

function pickExeFileDialogWindows(): Promise<{ cancelled: boolean; exePath?: string }> {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') {
      reject(new Error('El selector nativo solo está disponible en Windows; pega la ruta del .exe manualmente.'));
      return;
    }

    const psScript = [
      'Add-Type -AssemblyName System.Windows.Forms;',
      '$dlg = New-Object System.Windows.Forms.OpenFileDialog;',
      '$dlg.Filter = "Ejecutables (*.exe)|*.exe|Todos (*.*)|*.*";',
      '$dlg.Title = "Selecciona el ejecutable (.exe) del compañero";',
      'if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {',
      '  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8;',
      '  Write-Output $dlg.FileName',
      '}',
    ].join(' ');

    execFile(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', psScript],
      { windowsHide: true, timeout: 120_000 },
      (err, stdout) => {
        if (err) {
          reject(err);
          return;
        }
        const selected = stdout.trim();
        if (!selected) {
          resolve({ cancelled: true });
          return;
        }
        resolve({ cancelled: false, exePath: selected });
      }
    );
  });
}

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Basic security headers for iframe compatibility (no X-Frame-Options)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // --- Public health & vault initialization status ---
  app.get('/api/health', (_req, res) => {
    const netStatus = getCompanionNetworkStatus();
    if (!netStatus.validForMachine) {
      res.status(403).json({
        ok: false,
        service: 'panalcore',
        blocked: true,
        error: netStatus.error || 'Equipo no autorizado para abrir Panalcore.',
      });
      return;
    }
    res.json({
      ok: true,
      service: 'panalcore',
      networkSealed: netStatus.sealed,
      singlePackageLock: netStatus.singlePackageLock,
    });
  });

  app.get('/api/vault/status', (_req, res) => {
    res.json({
      initialized: isVaultInitialized(),
      expectedFiles: VAULT_FILES,
      algorithm: 'AES-256-GCM',
      mfa: 'TOTP (RFC 6238)',
    });
  });

  // Direct workspace bootstrap (auto-initializes .panal with all 7 AES-256-GCM files)
  app.post('/api/vault/session', (_req, res) => {
    try {
      const { masterKey, salt, identity } = ensureAutoWorkspaceVault();
      const session = createSession({
        masterKey,
        salt,
        userName: identity.fullName,
        email: identity.email,
        role: identity.role,
      });
      masterKey.fill(0);
      salt.fill(0);

      res.json({
        token: session.token,
        user: {
          fullName: identity.fullName,
          email: identity.email,
          role: identity.role,
          organization: identity.organization,
          keyVersion: identity.keyVersion,
          mfaEnabled: identity.mfaEnabled,
        },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error abriendo el núcleo Panalcore.' });
    }
  });

  // Editable identity profile inside Panalcore -> Identidad
  app.put('/api/vault/identity', requireVaultSession, (req: AuthedRequest, res) => {
    try {
      const session = req.vaultSession!;
      const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim().slice(0, 100) : undefined;
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().slice(0, 120) : undefined;
      const organization = typeof req.body?.organization === 'string' ? req.body.organization.trim().slice(0, 100) : undefined;
      const updated = updateIdentityProfile(session.masterKey, session.salt, { fullName, email, organization });
      session.userName = updated.fullName;
      session.email = updated.email;
      appendHistory(session.masterKey, session.salt, {
        action: 'identity.updated',
        actor: updated.fullName,
        category: 'security',
        detail: 'Perfil de identidad actualizado y recifrado en .panal/identidad.dat.',
      });
      res.json({
        fullName: updated.fullName,
        email: updated.email,
        organization: updated.organization,
        role: updated.role,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error actualizando identidad.dat.' });
    }
  });

  // First-run TOTP setup generator (strictly locked once vault exists)
  app.post('/api/vault/setup/totp', async (req, res) => {
    try {
      if (isVaultInitialized()) {
        res.status(409).json({ error: 'La bóveda .panal ya está inicializada.' });
        return;
      }
      const email = typeof req.body?.email === 'string' && req.body.email.trim()
        ? req.body.email.trim().slice(0, 120)
        : 'arquitecto@panal.local';
      const setup = await generateTotpSetup(email);
      res.json(setup);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error generando MFA TOTP.' });
    }
  });

  // First-run atomic vault creation
  app.post('/api/vault/setup', (req, res) => {
    try {
      if (isVaultInitialized()) {
        res.status(409).json({ error: 'La bóveda .panal ya está inicializada.' });
        return;
      }

      const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
      const organization = typeof req.body?.organization === 'string' ? req.body.organization.trim() : 'Panalcore';
      const masterPassword = typeof req.body?.masterPassword === 'string' ? req.body.masterPassword : '';
      const totpSecretBase32 = typeof req.body?.totpSecretBase32 === 'string' ? req.body.totpSecretBase32.trim() : '';
      const totpCode = typeof req.body?.totpCode === 'string' ? req.body.totpCode.trim() : '';

      if (fullName.length < 2) {
        res.status(400).json({ error: 'Ingresa tu nombre completo (mínimo 2 caracteres).' });
        return;
      }
      if (!email.includes('@')) {
        res.status(400).json({ error: 'Ingresa un correo electrónico válido.' });
        return;
      }
      if (masterPassword.length < 10) {
        res.status(400).json({ error: 'La contraseña maestra debe tener al menos 10 caracteres.' });
        return;
      }
      if (!totpSecretBase32 || !verifyTotpCode(totpSecretBase32, totpCode)) {
        res.status(400).json({ error: 'El código de 6 dígitos de autenticación multifactor (MFA) no es válido.' });
        return;
      }

      const { recoveryCodes, masterKey, salt } = initializeVault({
        fullName,
        email,
        organization,
        masterPassword,
        totpSecretBase32,
      });

      const session = createSession({
        masterKey,
        salt,
        userName: fullName,
        email,
        role: 'architect',
      });
      masterKey.fill(0);
      salt.fill(0);

      res.status(201).json({
        token: session.token,
        user: { fullName, email, role: 'architect', organization },
        recoveryCodes,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error inicializando la bóveda .panal.' });
    }
  });

  // Unlock existing vault with Master Password + MFA TOTP (or Recovery Code)
  app.post('/api/vault/unlock', (req, res) => {
    const clientKey = req.ip || 'local';
    const limit = checkUnlockRateLimit(clientKey);
    if (!limit.allowed) {
      res.status(429).json({
        error: `Demasiados intentos fallidos. Espera ${limit.retryAfterSec} segundos antes de reintentar.`,
      });
      return;
    }

    try {
      const masterPassword = typeof req.body?.masterPassword === 'string' ? req.body.masterPassword : '';
      const mfaCode = typeof req.body?.mfaCode === 'string' ? req.body.mfaCode.trim() : '';

      if (!masterPassword || !mfaCode) {
        res.status(400).json({ error: 'Se requiere contraseña maestra y código MFA de 6 dígitos.' });
        return;
      }

      const { masterKey, salt, identity, usedRecoveryCode } = unlockVault({ masterPassword, mfaCode });
      recordUnlockAttempt(clientKey, true);
      ensureAgentesFile(masterKey, salt);

      appendHistory(masterKey, salt, {
        action: usedRecoveryCode ? 'vault.unlocked_recovery' : 'vault.unlocked_mfa',
        actor: identity.fullName,
        category: 'security',
        detail: usedRecoveryCode
          ? 'Acceso autorizado usando un código de recuperación MFA de un solo uso.'
          : 'Acceso autorizado con contraseña maestra y verificación TOTP MFA.',
      });

      const session = createSession({
        masterKey,
        salt,
        userName: identity.fullName,
        email: identity.email,
        role: identity.role,
      });
      masterKey.fill(0);
      salt.fill(0);

      res.json({
        token: session.token,
        usedRecoveryCode,
        user: {
          fullName: identity.fullName,
          email: identity.email,
          role: identity.role,
          organization: identity.organization,
        },
      });
    } catch (err) {
      recordUnlockAttempt(clientKey, false);
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Credenciales o código MFA inválidos.',
      });
    }
  });

  app.post('/api/vault/lock', (req, res) => {
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
      destroySession(header.slice('Bearer '.length).trim());
    }
    res.json({ locked: true });
  });

  // --- Protected Vault Routes ---
  app.get('/api/vault/summary', requireVaultSession, (req: AuthedRequest, res) => {
    try {
      const session = req.vaultSession!;
      const agents = ensureAgentesFile(session.masterKey, session.salt);
      const files = getVaultFileSummaries(session.masterKey);
      const identity = readDecryptedFile<IdentityData>('identidad.dat', session.masterKey);
      const permissions = readDecryptedFile<PermissionMatrix>('permisos.dat', session.masterKey);
      const config = readDecryptedFile<VaultConfig>('configuracion.dat', session.masterKey);
      config.agents = agents;
      const remainingRecoveryCodes = identity.recoveryCodeHashes.filter((c) => !c.used).length;

      res.json({
        user: {
          fullName: identity.fullName,
          email: identity.email,
          role: identity.role,
          organization: identity.organization,
          keyVersion: identity.keyVersion,
          mfaEnabled: identity.mfaEnabled,
          remainingRecoveryCodes,
        },
        permissions: permissions.scopes,
        files,
        config,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error leyendo la bóveda .panal.' });
    }
  });

  app.get('/api/vault/file/:name', requireVaultSession, (req: AuthedRequest, res) => {
    try {
      const rawName = decodeURIComponent(String(req.params.name || ''));
      if (!isValidVaultFile(rawName)) {
        res.status(400).json({ error: 'Archivo no válido dentro de .panal.' });
        return;
      }
      const fileName: VaultFileName = rawName;
      const session = req.vaultSession!;
      if (fileName === 'agentes.dat') {
        ensureAgentesFile(session.masterKey, session.salt);
      }
      const envelope = readRawEnvelope(fileName);
      const data = readDecryptedFile<unknown>(fileName, session.masterKey);

      // Redact sensitive TOTP secret & recovery hashes from display payload
      let safeData = data;
      if (fileName === 'identidad.dat' && data && typeof data === 'object') {
        const id = data as IdentityData;
        safeData = {
          id: id.id,
          fullName: id.fullName,
          email: id.email,
          role: id.role,
          organization: id.organization,
          createdAt: id.createdAt,
          keyVersion: id.keyVersion,
          mfaEnabled: id.mfaEnabled,
          totpSecretMasked: '••••••••••••' + id.totpSecretBase32.slice(-4),
          recoveryCodesRemaining: id.recoveryCodeHashes.filter((c) => !c.used).length,
          recoveryCodesTotal: id.recoveryCodeHashes.length,
        };
      }

      res.json({
        name: fileName,
        envelope,
        decrypted: safeData,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error descifrando archivo.' });
    }
  });

  app.put('/api/vault/permissions', requireVaultSession, (req: AuthedRequest, res) => {
    try {
      const session = req.vaultSession!;
      const current = readDecryptedFile<PermissionMatrix>('permisos.dat', session.masterKey);
      const incoming = req.body?.scopes;
      if (!incoming || typeof incoming !== 'object') {
        res.status(400).json({ error: 'Matriz de permisos inválida.' });
        return;
      }

      const updated: PermissionMatrix = {
        ...current,
        updatedAt: new Date().toISOString(),
        scopes: {
          vaultRead: Boolean(incoming.vaultRead ?? current.scopes.vaultRead),
          vaultWrite: Boolean(incoming.vaultWrite ?? current.scopes.vaultWrite),
          keyRotation: Boolean(incoming.keyRotation ?? current.scopes.keyRotation),
          agentExecution: Boolean(incoming.agentExecution ?? current.scopes.agentExecution),
          automationRun: Boolean(incoming.automationRun ?? current.scopes.automationRun),
          codeOptimization: Boolean(incoming.codeOptimization ?? current.scopes.codeOptimization),
          docGeneration: Boolean(incoming.docGeneration ?? current.scopes.docGeneration),
          exePackaging: Boolean(incoming.exePackaging ?? current.scopes.exePackaging),
          exportBackup: Boolean(incoming.exportBackup ?? current.scopes.exportBackup),
        },
      };

      const env = readRawEnvelope('permisos.dat');
      writeEncryptedFile('permisos.dat', updated, session.masterKey, session.salt, env.keyVersion);
      appendHistory(session.masterKey, session.salt, {
        action: 'permissions.updated',
        actor: session.userName,
        category: 'security',
        detail: 'Se actualizaron los permisos granulares en .panal/permisos.dat.',
      });

      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error actualizando permisos.' });
    }
  });

  app.post('/api/vault/messages', requireVaultSession, (req: AuthedRequest, res) => {
    try {
      const session = req.vaultSession!;
      const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
      const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
      if (!subject || !body) {
        res.status(400).json({ error: 'Asunto y mensaje son obligatorios.' });
        return;
      }
      const message = appendMessage(session.masterKey, session.salt, {
        sender: session.userName,
        channel: 'usuario',
        subject: subject.slice(0, 140),
        body: body.slice(0, 4000),
      });
      res.status(201).json(message);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error guardando mensaje cifrado.' });
    }
  });

  app.put('/api/vault/config', requireVaultSession, (req: AuthedRequest, res) => {
    try {
      const session = req.vaultSession!;
      const current = readDecryptedFile<VaultConfig>('configuracion.dat', session.masterKey);
      const env = readRawEnvelope('configuracion.dat');

      const allowedThinking = ['low', 'medium', 'high'];
      const nextThinking = allowedThinking.includes(req.body?.thinkingLevel)
        ? req.body.thinkingLevel
        : current.thinkingLevel;

      const updated: VaultConfig = {
        ...current,
        thinkingLevel: nextThinking,
        autoLockMinutes: Number.isFinite(Number(req.body?.autoLockMinutes))
          ? Math.max(5, Math.min(240, Number(req.body.autoLockMinutes)))
          : current.autoLockMinutes,
        editorTabSize: Number.isFinite(Number(req.body?.editorTabSize))
          ? Math.max(2, Math.min(8, Number(req.body.editorTabSize)))
          : current.editorTabSize,
        agents: Array.isArray(req.body?.agents) ? (req.body.agents as SavedAgent[]).slice(0, 200) : current.agents,
        automations: Array.isArray(req.body?.automations)
          ? (req.body.automations as SavedAutomation[]).slice(0, 200)
          : current.automations,
        updatedAt: new Date().toISOString(),
      };

      writeEncryptedFile('configuracion.dat', updated, session.masterKey, session.salt, env.keyVersion);
      if (Array.isArray(req.body?.agents)) {
        writeEncryptedFile('agentes.dat', updated.agents, session.masterKey, session.salt, env.keyVersion);
      }
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error guardando configuracion.dat.' });
    }
  });

  app.post('/api/vault/rotate-keys', requireVaultSession, (req: AuthedRequest, res) => {
    try {
      const session = req.vaultSession!;
      const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      if (!currentPassword || newPassword.length < 10) {
        res.status(400).json({ error: 'La nueva contraseña maestra debe tener al menos 10 caracteres.' });
        return;
      }

      const { newMasterKey, newSalt, newKeyVersion } = rotateVaultKeys(
        session.masterKey,
        currentPassword,
        newPassword,
        session.userName
      );
      updateSessionKeys(session.token, newMasterKey, newSalt);
      newMasterKey.fill(0);
      newSalt.fill(0);

      res.json({ ok: true, keyVersion: newKeyVersion });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Error rotando claves AES-256.' });
    }
  });

  // Helper enforcing Panalcore .panal/permisos.dat across Panal Dev routes
  function requireScope(scope: keyof PermissionMatrix['scopes'], label: string) {
    return (req: AuthedRequest, res: express.Response, next: express.NextFunction) => {
      try {
        const session = req.vaultSession!;
        const perms = readDecryptedFile<PermissionMatrix>('permisos.dat', session.masterKey);
        if (!perms.scopes[scope]) {
          res.status(403).json({
            error: `Permiso "${label}" desactivado en Panalcore (.panal/permisos.dat). Actívalo desde Panalcore → Permisos.`,
          });
          return;
        }
        next();
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Error verificando permisos.' });
      }
    };
  }

  // --- Encrypted Companion Network (.panal/llave_red.dat) ---
  app.get('/api/companions/status', requireVaultSession, (_req: AuthedRequest, res) => {
    try {
      const status = getCompanionNetworkStatus();
      const selfExec = process.env.PANAL_EXEC_PATH?.trim() || '';
      res.json({
        ...status,
        selfExecPath: selfExec,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error consultando red de compañeros.' });
    }
  });

  app.post('/api/companions/pick-exe', requireVaultSession, async (_req: AuthedRequest, res) => {
    try {
      const result = await pickExeFileDialogWindows();
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error abriendo selector de ejecutables.' });
    }
  });

  app.post('/api/companions/seal', requireVaultSession, (req: AuthedRequest, res) => {
    const clientKey = `seal:${req.ip || 'local'}`;
    try {
      const session = req.vaultSession!;
      const companions = Array.isArray(req.body?.companions) ? req.body.companions : [];
      const enableSinglePackageLock = Boolean(req.body?.enableSinglePackageLock);
      const ownerKey = typeof req.body?.ownerKey === 'string' ? req.body.ownerKey : '';

      if (isResealOwnerKeyRequired()) {
        const limit = checkUnlockRateLimit(clientKey);
        if (!limit.allowed) {
          res.status(429).json({
            error: `Demasiados intentos fallidos con la Llave de Propiedad. Espera ${limit.retryAfterSec} segundos.`,
          });
          return;
        }
      }

      const updated = sealCompanionNetwork(companions, {
        enableSinglePackageLock,
        ownerKey,
      });
      recordUnlockAttempt(clientKey, true);

      appendHistory(session.masterKey, session.salt, {
        action: updated.singlePackageLock ? 'companions.single_lock_sealed' : 'companions.sealed',
        actor: session.userName,
        category: 'security',
        detail: updated.singlePackageLock
          ? `Paquete único sellado (${updated.packageId || 'sin-id'}) con ${updated.companions.length} agentes.`
          : `Llave cifrada de compañeros sellada (.panal/llave_red.dat) con ${updated.companions.length} agentes.`,
      });
      res.json(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo sellar .panal/llave_red.dat.';
      if (msg.includes('Llave de Propiedad')) {
        recordUnlockAttempt(clientKey, false);
        res.status(403).json({ error: msg });
        return;
      }
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/companions/export-lock', requireVaultSession, (req: AuthedRequest, res) => {
    try {
      const session = req.vaultSession!;
      const lockRecord = exportBuildPackageLock();
      appendHistory(session.masterKey, session.salt, {
        action: 'companions.build_lock_exported',
        actor: session.userName,
        category: 'export',
        detail: `Candado de compilación exportado (${lockRecord.packageId}).`,
      });
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="panal-package-lock.json"');
      res.send(JSON.stringify(lockRecord, null, 2));
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo exportar panal-package-lock.json.',
      });
    }
  });

  // --- Panal Dev AI Engineering Routes (Connected via .panal/) ---
  app.post('/api/ai/generate-app', requireVaultSession, requireScope('codeOptimization', 'Optimizar código / generar apps'), async (req: AuthedRequest, res) => {
    try {
      const session = req.vaultSession!;
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      const stack = typeof req.body?.stack === 'string' ? req.body.stack.trim() : '';
      if (!prompt) {
        res.status(400).json({ error: 'Describe la aplicación que deseas crear.' });
        return;
      }

      const result = await generateAppBlueprint(prompt, stack, 'high');
      appendHistory(session.masterKey, session.salt, {
        action: 'app.generated',
        actor: session.userName,
        category: 'code',
        detail: `Aplicación "${result.appName}" generada con ${result.files.length} archivos.`,
      });
      res.json(result);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Error generando aplicación.' });
    }
  });

  app.post('/api/ai/optimize', requireVaultSession, requireScope('codeOptimization', 'Optimizar código'), async (req: AuthedRequest, res) => {
    try {
      const session = req.vaultSession!;
      const code = typeof req.body?.code === 'string' ? req.body.code : '';
      const language = typeof req.body?.language === 'string' ? req.body.language : 'typescript';
      const focus = typeof req.body?.focus === 'string' ? req.body.focus : '';
      if (!code.trim()) {
        res.status(400).json({ error: 'Proporciona código para optimizar.' });
        return;
      }

      const result = await optimizeCode(code, language, focus, 'medium');
      appendHistory(session.masterKey, session.salt, {
        action: 'code.optimized',
        actor: session.userName,
        category: 'code',
        detail: `Optimización en ${language}: ${result.complexityBefore} → ${result.complexityAfter}.`,
      });
      res.json(result);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Error optimizando código.' });
    }
  });

  app.post('/api/ai/docs', requireVaultSession, requireScope('docGeneration', 'Generar documentación'), async (req: AuthedRequest, res) => {
    try {
      const session = req.vaultSession!;
      const code = typeof req.body?.code === 'string' ? req.body.code : '';
      const docType = typeof req.body?.docType === 'string' ? req.body.docType : 'README + API Reference';
      const projectName = typeof req.body?.projectName === 'string' ? req.body.projectName : 'Panal Module';
      if (!code.trim()) {
        res.status(400).json({ error: 'Incluye código o especificación para documentar.' });
        return;
      }

      const markdown = await generateDocumentation(code, docType, projectName, 'medium');
      appendHistory(session.masterKey, session.salt, {
        action: 'docs.generated',
        actor: session.userName,
        category: 'docs',
        detail: `Documentación (${docType}) generada para "${projectName}".`,
      });
      res.json({ markdown });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Error generando documentación.' });
    }
  });

  app.post('/api/ai/architecture', requireVaultSession, async (req: AuthedRequest, res) => {
    try {
      const session = req.vaultSession!;
      const problem = typeof req.body?.problem === 'string' ? req.body.problem.trim() : '';
      const constraints = typeof req.body?.constraints === 'string' ? req.body.constraints.trim() : '';
      if (!problem) {
        res.status(400).json({ error: 'Describe el sistema o reto arquitectónico.' });
        return;
      }

      const markdown = await suggestArchitecture(problem, constraints, 'high');
      appendHistory(session.masterKey, session.salt, {
        action: 'architecture.advised',
        actor: session.userName,
        category: 'architecture',
        detail: `Consultoría de arquitectura generada: "${problem.slice(0, 90)}".`,
      });
      res.json({ markdown });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Error consultando arquitectura.' });
    }
  });

  app.post('/api/ai/agent-run', requireVaultSession, requireScope('agentExecution', 'Ejecutar agentes'), async (req: AuthedRequest, res) => {
    try {
      const session = req.vaultSession!;
      const agentName = typeof req.body?.agentName === 'string' ? req.body.agentName.trim() : 'Agente';
      const systemPrompt = typeof req.body?.systemPrompt === 'string' ? req.body.systemPrompt.trim() : '';
      const goal = typeof req.body?.goal === 'string' ? req.body.goal.trim() : '';
      const contextCode = typeof req.body?.contextCode === 'string' ? req.body.contextCode : undefined;
      const thinkingLevel = ['low', 'medium', 'high'].includes(req.body?.thinkingLevel)
        ? req.body.thinkingLevel
        : 'medium';

      if (!goal) {
        res.status(400).json({ error: 'Define el objetivo que debe ejecutar el agente.' });
        return;
      }

      const output = await runAgentTask({ agentName, systemPrompt, goal, contextCode, thinkingLevel });

      appendMessage(session.masterKey, session.salt, {
        sender: agentName,
        channel: 'agente',
        subject: goal.slice(0, 110),
        body: output.slice(0, 3500),
      });
      appendHistory(session.masterKey, session.salt, {
        action: 'agent.executed',
        actor: agentName,
        category: 'agent',
        detail: `Objetivo ejecutado: "${goal.slice(0, 90)}".`,
      });

      res.json({ output });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Error ejecutando agente.' });
    }
  });

  app.post('/api/ai/automation-step', requireVaultSession, requireScope('automationRun', 'Ejecutar automatizaciones'), async (req: AuthedRequest, res) => {
    try {
      const session = req.vaultSession!;
      const workflowName = typeof req.body?.workflowName === 'string' ? req.body.workflowName : 'Workflow';
      const stepIndex = Number(req.body?.stepIndex ?? 0);
      const stepInstruction = typeof req.body?.stepInstruction === 'string' ? req.body.stepInstruction : '';
      const inputContext = typeof req.body?.inputContext === 'string' ? req.body.inputContext : '';
      const previousOutputs = Array.isArray(req.body?.previousOutputs)
        ? req.body.previousOutputs.map(String)
        : [];

      if (!stepInstruction.trim()) {
        res.status(400).json({ error: 'Instrucción de paso vacía.' });
        return;
      }

      const output = await runAutomationStep({
        workflowName,
        stepIndex,
        stepInstruction,
        inputContext,
        previousOutputs,
      });

      if (stepIndex === 0) {
        appendHistory(session.masterKey, session.salt, {
          action: 'automation.started',
          actor: session.userName,
          category: 'automation',
          detail: `Inicio de automatización "${workflowName}".`,
        });
      }

      res.json({ output });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Error ejecutando paso de automatización.' });
    }
  });

  app.post('/api/ai/cli', requireVaultSession, async (req: AuthedRequest, res) => {
    try {
      const session = req.vaultSession!;
      const command = typeof req.body?.command === 'string' ? req.body.command.trim() : '';
      const contextCode = typeof req.body?.contextCode === 'string' ? req.body.contextCode : undefined;
      if (!command) {
        res.status(400).json({ error: 'Comando vacío.' });
        return;
      }

      const output = await runCliAssistant(command, contextCode);
      appendHistory(session.masterKey, session.salt, {
        action: 'cli.executed',
        actor: session.userName,
        category: 'cli',
        detail: command.slice(0, 140),
      });
      res.json({ output });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Error en consola inteligente.' });
    }
  });

  // --- Export Downloads (Protected by .panal/permisos.dat) ---
  app.get('/api/export/panal-zip', requireVaultSession, requireScope('exportBackup', 'Exportar respaldo .panal'), async (req: AuthedRequest, res) => {
    try {
      const session = req.vaultSession!;
      const buffer = await buildEncryptedVaultZip();
      appendHistory(session.masterKey, session.salt, {
        action: 'export.panal_backup',
        actor: session.userName,
        category: 'export',
        detail: 'Respaldo ZIP cifrado de .panal descargado.',
      });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="panalcore-boveda-cifrada.zip"');
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error exportando bóveda .panal.' });
    }
  });

  app.get('/api/export/windows-exe-kit', requireVaultSession, requireScope('exePackaging', 'Empaquetar para Windows (.exe)'), async (req: AuthedRequest, res) => {
    try {
      const session = req.vaultSession!;
      const buffer = await buildWindowsExeKitZip();
      appendHistory(session.masterKey, session.salt, {
        action: 'export.windows_exe_kit',
        actor: session.userName,
        category: 'export',
        detail: 'Kit de compilación Windows Electron (.exe) descargado.',
      });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="panalcore-windows-exe-kit.zip"');
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error generando paquete Windows .exe.' });
    }
  });

  // --- Vite / Static Frontend Serving ---
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = process.env.PANAL_DIST_DIR
      ? path.resolve(process.env.PANAL_DIST_DIR)
      : path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Panalcore running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Panalcore server:', err);
  process.exit(1);
});
