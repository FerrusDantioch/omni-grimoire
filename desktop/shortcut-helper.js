/* Omni-Grimoire — © 2026 Ferrus Dantioch
   Licence : Creative Commons BY-NC-ND 4.0 (texte complet dans le fichier LICENSE)
   https://creativecommons.org/licenses/by-nc-nd/4.0/ */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SHORTCUT_FILENAME = 'Omni-Grimoire.lnk';
const SHORTCUT_DESCRIPTION = 'Omni-Grimoire — Compagnon de jeu de rôle hors ligne';
const APP_USER_MODEL_ID = 'com.omnisysteme.grimoire';

function resolveShortcutSpec({ desktopRoot, isPackaged = false, execPath = process.execPath }) {
  const root = path.resolve(desktopRoot);
  const icoPath = path.join(root, 'assets', 'icon.ico');
  const hasIco = fs.existsSync(icoPath);

  if (isPackaged && execPath && fs.existsSync(execPath)) {
    return {
      mode: 'packaged',
      targetPath: execPath,
      arguments: '',
      workingDirectory: path.dirname(execPath),
      iconPath: hasIco ? icoPath : execPath,
      description: SHORTCUT_DESCRIPTION,
      appUserModelId: APP_USER_MODEL_ID,
    };
  }

  const builtExe = path.join(root, 'dist', 'Omni-Grimoire-win32-x64', 'Omni-Grimoire.exe');
  if (fs.existsSync(builtExe)) {
    return {
      mode: 'exe',
      targetPath: builtExe,
      arguments: '',
      workingDirectory: path.dirname(builtExe),
      iconPath: hasIco ? icoPath : builtExe,
      description: SHORTCUT_DESCRIPTION,
      appUserModelId: APP_USER_MODEL_ID,
    };
  }

  const electronExe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
  if (fs.existsSync(electronExe)) {
    return {
      mode: 'electron',
      targetPath: electronExe,
      arguments: `"${root}"`,
      workingDirectory: root,
      iconPath: hasIco ? icoPath : electronExe,
      description: SHORTCUT_DESCRIPTION,
      appUserModelId: APP_USER_MODEL_ID,
    };
  }

  const cmdLauncher = path.join(root, 'lancer-omni-grimoire.cmd');
  return {
    mode: 'cmd',
    targetPath: cmdLauncher,
    arguments: '',
    workingDirectory: root,
    iconPath: hasIco ? icoPath : '',
    description: SHORTCUT_DESCRIPTION,
    appUserModelId: APP_USER_MODEL_ID,
  };
}

function escapePsSingleQuoted(value) {
  return String(value ?? '').replace(/'/g, "''");
}

function buildShortcutPowerShellScript(spec, { shortcutPath = '', desktopDir = '' } = {}) {
  const targetExpr = shortcutPath
    ? `'${escapePsSingleQuoted(path.resolve(shortcutPath))}'`
    : desktopDir
      ? `Join-Path '${escapePsSingleQuoted(path.resolve(desktopDir))}' '${escapePsSingleQuoted(SHORTCUT_FILENAME)}'`
      : `Join-Path ([Environment]::GetFolderPath('Desktop')) '${escapePsSingleQuoted(SHORTCUT_FILENAME)}'`;

  const iconLocation = spec.iconPath ? `${spec.iconPath},0` : '';

  return [
    "$ErrorActionPreference = 'Stop'",
    '$OutputEncoding = [System.Text.Encoding]::UTF8',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    `$shortcutPath = ${targetExpr}`,
    '$parentDir = Split-Path -Parent $shortcutPath',
    'if ($parentDir -and -not (Test-Path -LiteralPath $parentDir)) { New-Item -ItemType Directory -Path $parentDir -Force | Out-Null }',
    '$shell = New-Object -ComObject WScript.Shell',
    '$lnk = $shell.CreateShortcut($shortcutPath)',
    `$lnk.TargetPath = '${escapePsSingleQuoted(spec.targetPath)}'`,
    `$lnk.Arguments = '${escapePsSingleQuoted(spec.arguments || '')}'`,
    `$lnk.WorkingDirectory = '${escapePsSingleQuoted(spec.workingDirectory)}'`,
    `$lnk.Description = '${escapePsSingleQuoted(spec.description || SHORTCUT_DESCRIPTION)}'`,
    iconLocation ? `$lnk.IconLocation = '${escapePsSingleQuoted(iconLocation)}'` : '',
    '$lnk.Save()',
    'Write-Output ([PSCustomObject]@{ ok = $true; shortcutPath = $shortcutPath; targetPath = $lnk.TargetPath; arguments = $lnk.Arguments; workingDirectory = $lnk.WorkingDirectory; iconLocation = $lnk.IconLocation; description = $lnk.Description } | ConvertTo-Json -Compress)',
  ]
    .filter(Boolean)
    .join('\n');
}

function runPowerShellScript(scriptText) {
  const encoded = Buffer.from(scriptText, 'utf16le').toString('base64');
  const stdout = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    { encoding: 'utf8', windowsHide: true }
  );
  return stdout.trim();
}

function createWindowsShortcutWithPowerShell(spec, options = {}) {
  if (process.platform !== 'win32') {
    throw new Error('La création de raccourci Bureau .lnk est réservée à Windows.');
  }

  const scriptText = buildShortcutPowerShellScript(spec, options);
  const raw = runPowerShellScript(scriptText);
  const parsed = JSON.parse(raw);
  return {
    ...parsed,
    mode: spec.mode,
    appUserModelId: spec.appUserModelId,
  };
}

function readWindowsShortcut(shortcutPath) {
  if (process.platform !== 'win32') {
    throw new Error('La lecture de raccourci .lnk est réservée à Windows.');
  }

  const resolved = path.resolve(shortcutPath);
  const scriptText = [
    "$ErrorActionPreference = 'Stop'",
    '$OutputEncoding = [System.Text.Encoding]::UTF8',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '$shell = New-Object -ComObject WScript.Shell',
    `$lnk = $shell.CreateShortcut('${escapePsSingleQuoted(resolved)}')`,
    'Write-Output ([PSCustomObject]@{ fullName = $lnk.FullName; targetPath = $lnk.TargetPath; arguments = $lnk.Arguments; workingDirectory = $lnk.WorkingDirectory; iconLocation = $lnk.IconLocation; description = $lnk.Description } | ConvertTo-Json -Compress)',
  ].join('\n');

  const raw = runPowerShellScript(scriptText);
  return JSON.parse(raw);
}

module.exports = {
  SHORTCUT_FILENAME,
  SHORTCUT_DESCRIPTION,
  APP_USER_MODEL_ID,
  resolveShortcutSpec,
  escapePsSingleQuoted,
  buildShortcutPowerShellScript,
  createWindowsShortcutWithPowerShell,
  readWindowsShortcut,
};
