import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { VAULT_FILES, getPanalDirectoryPath } from './cryptoVault.ts';

export async function buildEncryptedVaultZip(): Promise<Buffer> {
  const zip = new JSZip();
  const folder = zip.folder('.panal');
  if (!folder) throw new Error('No se pudo inicializar el archivo ZIP de .panal');

  const panalDir = getPanalDirectoryPath();
  for (const fileName of VAULT_FILES) {
    const filePath = path.resolve(panalDir, fileName);
    if (fs.existsSync(filePath)) {
      folder.file(fileName, fs.readFileSync(filePath));
    }
  }

  zip.file(
    'LEEME-SEGURIDAD.txt',
    [
      'Respaldo cifrado de bóveda .panal (Panalcore)',
      'Algoritmo: AES-256-GCM con derivación scrypt y verificación SHA-256.',
      'Archivos incluidos:',
      ...VAULT_FILES.map((f) => `- .panal/${f}`),
      '',
      'Conserva tu contraseña maestra y tus códigos de recuperación MFA en un lugar seguro.',
    ].join('\n')
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export async function buildWindowsExeKitZip(): Promise<Buffer> {
  const zip = new JSZip();
  const root = zip.folder('panalcore-exe-kit');
  if (!root) throw new Error('No se pudo crear el paquete de compilación Windows');

  const electronMain = `const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const http = require('http');

let serverProcess = null;
const PORT = 3000;

function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error('Tiempo agotado esperando servidor local de Panalcore'));
        } else {
          setTimeout(check, 250);
        }
      });
    };
    check();
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#0B0F14',
    title: 'Panalcore',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.loadURL(\`http://127.0.0.1:\${PORT}\`);
}

app.whenReady().then(async () => {
  const serverEntry = path.join(__dirname, '..', 'server.ts');
  serverProcess = spawn(process.execPath, ['--import', 'tsx', serverEntry], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT) },
    stdio: 'ignore',
  });

  try {
    await waitForServer(\`http://127.0.0.1:\${PORT}/api/health\`);
  } catch (err) {
    console.error(err);
  }
  createWindow();
});

app.on('window-all-closed', () => {
  if (serverProcess) {
    serverProcess.kill();
    serverProcess = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
`;

  const electronPreload = `const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('panalDesktop', {
  platform: process.platform,
  runtime: 'electron-windows-x64',
});
`;

  const builderConfig = {
    appId: 'com.panalcore.ecosystem',
    productName: 'Panalcore',
    directories: {
      output: 'dist-exe',
    },
    files: [
      'dist/**/*',
      'electron/**/*',
      'server/**/*',
      'server.ts',
      'package.json',
    ],
    win: {
      target: [
        { target: 'nsis', arch: ['x64'] },
        { target: 'portable', arch: ['x64'] },
      ],
    },
    nsis: {
      oneClick: false,
      allowToChangeInstallationDirectory: true,
      createDesktopShortcut: true,
      createStartMenuShortcut: true,
    },
  };

  const buildBat = `@echo off
setlocal
echo ============================================
echo   Panalcore - Compilador Windows (.exe)
echo ============================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js 22+ no esta instalado. Descargalo desde https://nodejs.org
  pause
  exit /b 1
)

echo [1/3] Instalando dependencias...
call npm install
if errorlevel 1 exit /b 1

echo [2/3] Instalando Electron y electron-builder...
call npm install --save-dev electron electron-builder
if errorlevel 1 exit /b 1

echo [3/3] Compilando frontend y generando instalador .exe...
call npm run build
call npx electron-builder --win --x64 --config electron-builder.json

echo.
echo [LISTO] Revisa la carpeta dist-exe\\ para obtener:
echo   - Panalcore Setup.exe (instalador)
echo   - Panalcore.exe (version portable)
pause
`;

  const readmeExe = `# Compilar Panalcore como .exe para Windows

Este paquete contiene los scripts y la configuración de Electron necesarios para empaquetar **Panalcore** como ejecutable nativo de Windows (\`.exe\`).

## Requisitos en Windows 10/11 (x64)
- Node.js 22 o superior
- Variable de entorno \`GEMINI_API_KEY\` configurada en tu sistema (opcional si solo usas la bóveda \`.panal\` local)

## Pasos rápidos
1. Descomprime este kit dentro de la carpeta raíz del proyecto **Panalcore** (junto a \`package.json\`, \`server.ts\` y \`src/\`).
2. Ejecuta doble clic en **\`build-windows-exe.bat\`** (o ejecuta \`cmd /c build-windows-exe.bat\`).
3. Al finalizar, encontrarás tus ejecutables en \`dist-exe/\`:
   - **\`Panalcore Setup.exe\`** (instalador NSIS completo con acceso directo)
   - **\`Panalcore.exe\`** (ejecutable portable)

## Seguridad incluida
- La carpeta \`.panal/\` con \`identidad.dat\`, \`certificado.dat\`, \`permisos.dat\`, \`historial.dat\`, \`agentes.dat\`, \`mensajes.dat\` y \`configuracion.dat\` permanece cifrada con **AES-256-GCM**.
- Electron corre con \`contextIsolation: true\`, \`nodeIntegration: false\` y \`sandbox: true\`.
`;

  root.file('electron/main.cjs', electronMain);
  root.file('electron/preload.cjs', electronPreload);
  root.file('electron-builder.json', JSON.stringify(builderConfig, null, 2));
  root.file('build-windows-exe.bat', buildBat);
  root.file('README-EXE.md', readmeExe);

  // Include current encrypted .panal snapshot inside backup subfolder
  const panalDir = getPanalDirectoryPath();
  const vaultBackup = root.folder('.panal-respaldo');
  if (vaultBackup) {
    for (const fileName of VAULT_FILES) {
      const filePath = path.resolve(panalDir, fileName);
      if (fs.existsSync(filePath)) {
        vaultBackup.file(fileName, fs.readFileSync(filePath));
      }
    }
  }

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
