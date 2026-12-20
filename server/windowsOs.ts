import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface OsResult {
  ok: boolean;
  action?: string;
  summary?: string;
  output?: string;
  data?: unknown;
  error?: string;
}

const IS_WIN = process.platform === 'win32';
const MAX_OUTPUT = 1800;

function truncate(text: string, limit = MAX_OUTPUT): string {
  const clean = text.trim();
  if (clean.length <= limit) return clean;
  return `${clean.slice(0, limit)}...`;
}

function toUtf8B64(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64');
}

function psDecodeExpr(value: string): string {
  return `[System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${toUtf8B64(value)}'))`;
}

function toEncodedCommand(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}

function winGuard(): OsResult | null {
  if (!IS_WIN) {
    return {
      ok: false,
      error: `Native Windows automation requires Windows (current host: ${process.platform}).`,
    };
  }
  return null;
}

/**
 * Safely executes a PowerShell script on Windows using UTF-16LE -EncodedCommand
 * with explicit spawn error listeners so missing binaries never crash Node.js.
 */
export function runPowerShell(script: string, timeoutMs = 15000): Promise<OsResult> {
  const guard = winGuard();
  if (guard) return Promise.resolve(guard);

  return new Promise((resolve) => {
    const wrapped = [
      `$ErrorActionPreference = 'Stop'`,
      `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8`,
      script,
    ].join('\n');

    let settled = false;
    let stdout = '';
    let stderr = '';

    const finish = (result: OsResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', toEncodedCommand(wrapped)],
      { windowsHide: true }
    );

    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore kill failure
      }
      finish({ ok: false, error: 'Command timed out.' });
    }, timeoutMs);

    child.on('error', (err) => {
      finish({ ok: false, error: `PowerShell launch failed: ${err.message}` });
    });

    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < MAX_OUTPUT * 2) stdout += chunk.toString('utf8');
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_OUTPUT * 2) stderr += chunk.toString('utf8');
    });

    child.on('close', (code) => {
      if (code === 0) {
        finish({ ok: true, output: truncate(stdout) });
      } else {
        const errText = truncate(stderr || stdout || `Exited with code ${code}`);
        finish({ ok: false, error: errText });
      }
    });
  });
}

function runCmd(command: string, timeoutMs = 15000): Promise<OsResult> {
  const guard = winGuard();
  if (guard) return Promise.resolve(guard);

  return new Promise((resolve) => {
    let settled = false;
    let stdout = '';
    let stderr = '';

    const finish = (result: OsResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const child = spawn('cmd.exe', ['/d', '/s', '/c', command], { windowsHide: true });

    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      finish({ ok: false, error: 'Command timed out.' });
    }, timeoutMs);

    child.on('error', (err) => {
      finish({ ok: false, error: `CMD launch failed: ${err.message}` });
    });

    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < MAX_OUTPUT * 2) stdout += chunk.toString('utf8');
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_OUTPUT * 2) stderr += chunk.toString('utf8');
    });

    child.on('close', (code) => {
      if (code === 0) {
        finish({ ok: true, output: truncate(stdout) });
      } else {
        finish({ ok: false, error: truncate(stderr || stdout || `Exited with code ${code}`) });
      }
    });
  });
}

const APP_URI_MAP: Record<string, string> = {
  whatsapp: 'whatsapp:',
  spotify: 'spotify:',
  settings: 'ms-settings:',
  'windows settings': 'ms-settings:',
  store: 'ms-windows-store:',
  'microsoft store': 'ms-windows-store:',
  calculator: 'calc.exe',
  calc: 'calc.exe',
  notepad: 'notepad.exe',
  paint: 'mspaint.exe',
  explorer: 'explorer.exe',
  'file explorer': 'explorer.exe',
  cmd: 'cmd.exe',
  'command prompt': 'cmd.exe',
  powershell: 'powershell.exe',
  terminal: 'wt.exe',
  'windows terminal': 'wt.exe',
  'task manager': 'taskmgr.exe',
  'control panel': 'control.exe',
  snipping: 'ms-screenclip:',
  'snipping tool': 'ms-screenclip:',
  clock: 'ms-clock:',
  camera: 'microsoft.windows.camera:',
  mail: 'outlookmail:',
  outlook: 'outlook.exe',
  vscode: 'code',
  'vs code': 'code',
  'visual studio code': 'code',
  chrome: 'chrome.exe',
  'google chrome': 'chrome.exe',
  edge: 'msedge.exe',
  'microsoft edge': 'msedge.exe',
  brave: 'brave.exe',
  firefox: 'firefox.exe',
  discord: 'discord:',
  telegram: 'tg:',
  steam: 'steam:',
  obs: 'obs64.exe',
  word: 'winword.exe',
  excel: 'excel.exe',
  powerpoint: 'powerpnt.exe',
  youtube: 'https://www.youtube.com',
  yt: 'https://www.youtube.com',
  'youtube music': 'https://music.youtube.com',
  'yt music': 'https://music.youtube.com',
  google: 'https://www.google.com',
  gmail: 'https://mail.google.com',
  netflix: 'https://www.netflix.com',
  instagram: 'https://www.instagram.com',
  github: 'https://github.com',
  reddit: 'https://www.reddit.com',
  'whatsapp web': 'https://web.whatsapp.com',
};

const ALLOWED_URL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'spotify:', 'whatsapp:', 'ms-settings:', 'tel:']);

export function validateLaunchUrl(rawUrl: string): string | null {
  try {
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;
    const withProto = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProto);
    if (!ALLOWED_URL_PROTOCOLS.has(parsed.protocol)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export async function openUrl(rawUrl: string): Promise<OsResult> {
  const safeUrl = validateLaunchUrl(rawUrl);
  if (!safeUrl) {
    return { ok: false, error: 'Unsupported or invalid URL.' };
  }
  const guard = winGuard();
  if (guard) return { ...guard, data: { url: safeUrl } };

  const script = `
$u = ${psDecodeExpr(safeUrl)}
try {
  Start-Process $u | Out-Null
  Write-Output "OPENED:Start-Process"
  exit 0
} catch {}
try {
  Start-Process -FilePath 'rundll32.exe' -ArgumentList "url.dll,FileProtocolHandler $u" | Out-Null
  Write-Output "OPENED:rundll32"
  exit 0
} catch {}
try {
  Start-Process -FilePath 'explorer.exe' -ArgumentList $u | Out-Null
  Write-Output "OPENED:explorer"
  exit 0
} catch {
  Write-Error "Failed to open URL: $_"
  exit 1
}
`;
  const res = await runPowerShell(script, 10000);
  return res.ok ? { ok: true, summary: `Opened URL`, data: { url: safeUrl } } : res;
}

export async function openApp(name: string, args = ''): Promise<OsResult> {
  const guard = winGuard();
  if (guard) return guard;

  const target = name.trim();
  if (!target) return { ok: false, error: 'App name is required.' };

  const mapped = APP_URI_MAP[target.toLowerCase()];
  if (mapped && /^https?:\/\//i.test(mapped)) {
    return openUrl(mapped);
  }
  const script = `
$target = ${psDecodeExpr(mapped || target)}
$rawName = ${psDecodeExpr(target)}
$extraArgs = ${psDecodeExpr(args)}

function Try-Launch([string]$file, [string]$argList) {
  try {
    if ($argList -and $file -notmatch '^[a-zA-Z][a-zA-Z0-9+.-]*:') {
      Start-Process -FilePath $file -ArgumentList $argList | Out-Null
    } else {
      Start-Process -FilePath $file | Out-Null
    }
    return $true
  } catch {
    return $false
  }
}

# 1. Try direct target / URI / PATH executable
if (Try-Launch $target $extraArgs) {
  Write-Output "LAUNCHED:$target"
  exit 0
}

# 2. Check Windows App Paths registry keys
$regRoots = @(
  'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\*',
  'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\*'
)
foreach ($root in $regRoots) {
  $match = Get-ItemProperty -Path $root -ErrorAction SilentlyContinue |
    Where-Object { $_.PSChildName -like "*$rawName*" } |
    Select-Object -First 1
  if ($match -and $match.'(default)' -and (Test-Path $match.'(default)')) {
    if (Try-Launch $match.'(default)' $extraArgs) {
      Write-Output "LAUNCHED:$($match.'(default)')"
      exit 0
    }
  }
}

# 3. Search Start Menu .lnk shortcuts
$lnkDirs = @(
  "$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs",
  "$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs"
)
foreach ($dir in $lnkDirs) {
  if (Test-Path $dir) {
    $lnk = Get-ChildItem -Path $dir -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue |
      Where-Object { $_.BaseName -like "*$rawName*" } |
      Select-Object -First 1
    if ($lnk -and (Try-Launch $lnk.FullName '')) {
      Write-Output "LAUNCHED:$($lnk.BaseName)"
      exit 0
    }
  }
}

# 4. Search common install roots (shallow depth for speed)
$installDirs = @($env:ProgramFiles, \${env:ProgramFiles(x86)}, "$env:LOCALAPPDATA\\Programs", $env:LOCALAPPDATA)
foreach ($base in $installDirs) {
  if ($base -and (Test-Path $base)) {
    $exe = Get-ChildItem -Path $base -Filter "*$rawName*.exe" -Depth 3 -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -notmatch 'unins|update|crash|helper' } |
      Select-Object -First 1
    if ($exe -and (Try-Launch $exe.FullName $extraArgs)) {
      Write-Output "LAUNCHED:$($exe.FullName)"
      exit 0
    }
  }
}

# 5. Check Microsoft Store Appx packages
$appx = Get-StartApps -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -like "*$rawName*" } |
  Select-Object -First 1
if ($appx -and (Try-Launch "shell:AppsFolder\\$($appx.AppID)" '')) {
  Write-Output "LAUNCHED:$($appx.Name)"
  exit 0
}

Write-Error "Could not locate app: $rawName"
exit 1
`;
  const res = await runPowerShell(script, 20000);
  if (res.ok) return { ok: true, summary: res.output || `Opened ${target}` };
  return res;
}

export async function closeApp(name: string): Promise<OsResult> {
  const guard = winGuard();
  if (guard) return guard;

  const target = name.trim().replace(/\.exe$/i, '');
  if (!target) return { ok: false, error: 'App name is required.' };

  const script = `
$name = ${psDecodeExpr(target)}
$procs = Get-Process -ErrorAction SilentlyContinue | Where-Object {
  $_.ProcessName -like "*$name*" -or ($_.MainWindowTitle -and $_.MainWindowTitle -like "*$name*")
}
if (-not $procs) {
  Write-Output "NOT_FOUND:$name"
  exit 0
}
$count = ($procs | Measure-Object).Count
$procs | Stop-Process -Force -ErrorAction SilentlyContinue
Write-Output "CLOSED:$count"
`;
  const res = await runPowerShell(script);
  return res.ok ? { ok: true, summary: res.output || `Closed ${target}` } : res;
}

export async function listActiveWindows(): Promise<OsResult> {
  const guard = winGuard();
  if (guard) return guard;

  const script = `
Get-Process | Where-Object { $_.MainWindowTitle -and $_.MainWindowTitle.Trim().Length -gt 0 } |
  Select-Object Id, ProcessName, MainWindowTitle |
  ConvertTo-Json -Compress
`;
  const res = await runPowerShell(script);
  if (!res.ok) return res;
  try {
    const parsed = res.output ? JSON.parse(res.output) : [];
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return { ok: true, data: list, summary: `${list.length} active windows` };
  } catch {
    return { ok: true, output: res.output };
  }
}

export async function focusWindow(query: string): Promise<OsResult> {
  const guard = winGuard();
  if (guard) return guard;

  const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class EvWin {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
}
"@
$q = ${psDecodeExpr(query.trim())}
$proc = Get-Process | Where-Object {
  ($_.MainWindowTitle -and $_.MainWindowTitle -like "*$q*") -or ($_.ProcessName -like "*$q*" -and $_.MainWindowHandle -ne 0)
} | Select-Object -First 1
if (-not $proc) {
  Write-Error "Window not found: $q"
  exit 1
}
[EvWin]::ShowWindowAsync($proc.MainWindowHandle, 9) | Out-Null
[EvWin]::SetForegroundWindow($proc.MainWindowHandle) | Out-Null
Write-Output "FOCUSED:$($proc.ProcessName) - $($proc.MainWindowTitle)"
`;
  const res = await runPowerShell(script);
  return res.ok ? { ok: true, summary: res.output } : res;
}

export async function windowControl(
  action: 'minimize' | 'maximize' | 'restore' | 'snap_left' | 'snap_right' | 'fullscreen',
  target?: string
): Promise<OsResult> {
  const guard = winGuard();
  if (guard) return guard;

  if (target) {
    await focusWindow(target);
  }

  if (action === 'snap_left') return pressHotkey('win+left');
  if (action === 'snap_right') return pressHotkey('win+right');
  if (action === 'fullscreen') return pressHotkey('f11');

  const cmdShow = action === 'minimize' ? 6 : action === 'maximize' ? 3 : 9;
  const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class EvWinCtrl {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
}
"@
$h = [EvWinCtrl]::GetForegroundWindow()
[EvWinCtrl]::ShowWindowAsync($h, ${cmdShow}) | Out-Null
Write-Output "WINDOW:${action}"
`;
  const res = await runPowerShell(script);
  return res.ok ? { ok: true, summary: `Window ${action}` } : res;
}

export async function scrollScreen(direction: 'up' | 'down' | 'left' | 'right', amount = 5): Promise<OsResult> {
  const guard = winGuard();
  if (guard) return guard;

  const clamped = Math.max(1, Math.min(25, Math.round(amount)));
  const delta = 120 * clamped;
  const flag = direction === 'left' || direction === 'right' ? 0x01000 : 0x0800; // HWHEEL or WHEEL
  const signedDelta = direction === 'down' || direction === 'left' ? -delta : delta;

  const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class EvScroll {
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
}
"@
[EvScroll]::mouse_event(${flag}, 0, 0, ${signedDelta}, [UIntPtr]::Zero)
Write-Output "SCROLLED:${direction}:${clamped}"
`;
  return runPowerShell(script);
}

export async function mouseAction(
  action: 'move' | 'left_click' | 'right_click' | 'double_click' | 'drag',
  x?: number,
  y?: number,
  toX?: number,
  toY?: number
): Promise<OsResult> {
  const guard = winGuard();
  if (guard) return guard;

  const hasPos = typeof x === 'number' && typeof y === 'number';
  const hasTo = typeof toX === 'number' && typeof toY === 'number';

  const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class EvMouse {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
}
"@
${hasPos ? `[EvMouse]::SetCursorPos(${Math.round(x!)}, ${Math.round(y!)}) | Out-Null` : ''}
${
  action === 'left_click'
    ? `[EvMouse]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero); [EvMouse]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)`
    : action === 'right_click'
      ? `[EvMouse]::mouse_event(0x0008, 0, 0, 0, [UIntPtr]::Zero); [EvMouse]::mouse_event(0x0010, 0, 0, 0, [UIntPtr]::Zero)`
      : action === 'double_click'
        ? `1..2 | ForEach-Object { [EvMouse]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero); [EvMouse]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60 }`
        : action === 'drag' && hasTo
          ? `[EvMouse]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 40; [EvMouse]::SetCursorPos(${Math.round(toX!)}, ${Math.round(toY!)}) | Out-Null; Start-Sleep -Milliseconds 40; [EvMouse]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)`
          : ''
}
Write-Output "MOUSE:${action}"
`;
  return runPowerShell(script);
}

const VK_MAP: Record<string, number> = {
  backspace: 0x08,
  tab: 0x09,
  enter: 0x0d,
  return: 0x0d,
  shift: 0x10,
  ctrl: 0x11,
  control: 0x11,
  alt: 0x12,
  pause: 0x13,
  esc: 0x1b,
  escape: 0x1b,
  space: 0x20,
  pageup: 0x21,
  pagedown: 0x22,
  end: 0x23,
  home: 0x24,
  left: 0x25,
  up: 0x26,
  right: 0x27,
  down: 0x28,
  printscreen: 0x2c,
  insert: 0x2d,
  delete: 0x2e,
  del: 0x2e,
  win: 0x5b,
  windows: 0x5b,
  meta: 0x5b,
  f1: 0x70,
  f2: 0x71,
  f3: 0x72,
  f4: 0x73,
  f5: 0x74,
  f6: 0x75,
  f7: 0x76,
  f8: 0x77,
  f9: 0x78,
  f10: 0x79,
  f11: 0x7a,
  f12: 0x7b,
  volume_mute: 0xad,
  volume_down: 0xae,
  volume_up: 0xaf,
  media_next: 0xb0,
  media_prev: 0xb1,
  media_stop: 0xb2,
  media_play_pause: 0xb3,
};

function keyToVk(token: string): number | null {
  const k = token.trim().toLowerCase();
  if (k in VK_MAP) return VK_MAP[k];
  if (k.length === 1) {
    const code = k.toUpperCase().charCodeAt(0);
    if ((code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a)) return code;
  }
  return null;
}

export async function pressHotkey(combo: string): Promise<OsResult> {
  const guard = winGuard();
  if (guard) return guard;

  const keys = combo
    .split('+')
    .map((k) => keyToVk(k))
    .filter((v): v is number => v !== null);

  if (keys.length === 0) {
    return { ok: false, error: `Unsupported hotkey: ${combo}` };
  }

  const downLines = keys.map((vk) => `[EvKeys]::keybd_event(${vk}, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 15`).join('\n');
  const upLines = [...keys]
    .reverse()
    .map((vk) => `[EvKeys]::keybd_event(${vk}, 0, 2, [UIntPtr]::Zero)`)
    .join('\n');

  const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class EvKeys {
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
}
"@
${downLines}
Start-Sleep -Milliseconds 25
${upLines}
Write-Output "HOTKEY:${combo}"
`;
  return runPowerShell(script);
}

export async function clipboardAction(action: 'read' | 'write', text = ''): Promise<OsResult> {
  const guard = winGuard();
  if (guard) return guard;

  if (action === 'read') {
    const res = await runPowerShell(`Get-Clipboard -Raw`);
    return res.ok ? { ok: true, output: res.output || '' } : res;
  }
  const res = await runPowerShell(`Set-Clipboard -Value ${psDecodeExpr(text)}\nWrite-Output "CLIPBOARD:UPDATED"`);
  return res.ok ? { ok: true, summary: 'Copied to clipboard.' } : res;
}

export async function typeText(text: string, pressEnter = false): Promise<OsResult> {
  const guard = winGuard();
  if (guard) return guard;

  const clip = await clipboardAction('write', text);
  if (!clip.ok) return clip;
  await new Promise((r) => setTimeout(r, 80));
  const paste = await pressHotkey('ctrl+v');
  if (!paste.ok) return paste;
  if (pressEnter) {
    await new Promise((r) => setTimeout(r, 80));
    await pressHotkey('enter');
  }
  return { ok: true, summary: 'Typed text.' };
}

export async function whatsappAction(params: {
  phone?: string;
  contact?: string;
  message?: string;
  send?: boolean;
  call?: boolean;
}): Promise<OsResult> {
  const guard = winGuard();
  if (guard) return guard;

  const cleanPhone = (params.phone || '').replace(/[^\d+]/g, '');
  const msg = params.message || '';

  if (cleanPhone) {
    const qs = new URLSearchParams();
    qs.set('phone', cleanPhone.replace(/^\+/, ''));
    if (msg) qs.set('text', msg);
    const uri = `whatsapp://send?${qs.toString()}`;
    const opened = await openUrl(uri);
    if (!opened.ok) {
      await openUrl(`https://web.whatsapp.com/send?${qs.toString()}`);
    }
    if (params.send && msg) {
      await new Promise((r) => setTimeout(r, 1400));
      await pressHotkey('enter');
    }
    return { ok: true, summary: params.send ? 'WhatsApp message sent.' : 'WhatsApp chat opened.' };
  }

  await openApp('whatsapp');
  if (params.contact) {
    await new Promise((r) => setTimeout(r, 1300));
    await pressHotkey('ctrl+f');
    await new Promise((r) => setTimeout(r, 120));
    await typeText(params.contact, false);
    await new Promise((r) => setTimeout(r, 650));
    await pressHotkey('enter');
    if (msg) {
      await new Promise((r) => setTimeout(r, 300));
      await typeText(msg, Boolean(params.send));
    }
  } else if (msg) {
    await clipboardAction('write', msg);
  }

  return {
    ok: true,
    summary: params.call ? 'WhatsApp opened ready to call.' : params.send ? 'WhatsApp message sent.' : 'WhatsApp ready.',
  };
}

export async function draftEmail(to: string, subject: string, body: string): Promise<OsResult> {
  const guard = winGuard();
  if (guard) return guard;

  const fullText = `To: ${to}\nSubject: ${subject}\n\n${body}`;
  await clipboardAction('write', fullText);
  const mailto = `mailto:${encodeURIComponent(to || '')}?subject=${encodeURIComponent(subject || '')}&body=${encodeURIComponent(body || '')}`;
  await openUrl(mailto);
  return { ok: true, summary: 'Email drafted and copied.' };
}

function resolveUserPath(inputPath?: string): string {
  const home = os.homedir();
  if (!inputPath || !inputPath.trim()) return path.join(home, 'Desktop');
  const raw = inputPath.trim();
  const aliasMap: Record<string, string> = {
    desktop: path.join(home, 'Desktop'),
    documents: path.join(home, 'Documents'),
    downloads: path.join(home, 'Downloads'),
    music: path.join(home, 'Music'),
    pictures: path.join(home, 'Pictures'),
    videos: path.join(home, 'Videos'),
    home,
  };
  const lower = raw.toLowerCase();
  if (lower in aliasMap) return aliasMap[lower];
  for (const [k, dir] of Object.entries(aliasMap)) {
    if (lower.startsWith(`${k}\\`) || lower.startsWith(`${k}/`)) {
      return path.resolve(dir, raw.slice(k.length + 1));
    }
  }
  return path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(home, raw);
}

export async function fileAction(params: {
  action: 'search' | 'list' | 'read' | 'create' | 'rename' | 'delete' | 'open';
  path?: string;
  query?: string;
  content?: string;
  newName?: string;
}): Promise<OsResult> {
  const guard = winGuard();
  if (guard) return guard;

  try {
    const resolved = resolveUserPath(params.path);

    if (params.action === 'list') {
      if (!fs.existsSync(resolved)) return { ok: false, error: 'Folder not found.' };
      const entries = fs.readdirSync(resolved, { withFileTypes: true }).slice(0, 60).map((e) => (e.isDirectory() ? `[DIR] ${e.name}` : e.name));
      return { ok: true, output: entries.join('\n'), summary: `${entries.length} items` };
    }

    if (params.action === 'search') {
      const q = (params.query || '').trim();
      if (!q) return { ok: false, error: 'Search query required.' };
      const script = `
$root = ${psDecodeExpr(resolved)}
$q = ${psDecodeExpr(q)}
Get-ChildItem -Path $root -Filter "*$q*" -Recurse -ErrorAction SilentlyContinue |
  Select-Object -First 25 -ExpandProperty FullName
`;
      return runPowerShell(script, 15000);
    }

    if (params.action === 'read') {
      if (!fs.existsSync(resolved)) return { ok: false, error: 'File not found.' };
      const text = fs.readFileSync(resolved, 'utf8');
      return { ok: true, output: truncate(text, 2200) };
    }

    if (params.action === 'create') {
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      fs.writeFileSync(resolved, params.content ?? '', 'utf8');
      return { ok: true, summary: `Created ${path.basename(resolved)}` };
    }

    if (params.action === 'rename') {
      if (!params.newName) return { ok: false, error: 'New name is required.' };
      if (!fs.existsSync(resolved)) return { ok: false, error: 'File not found.' };
      const target = path.join(path.dirname(resolved), path.basename(params.newName));
      fs.renameSync(resolved, target);
      return { ok: true, summary: `Renamed to ${path.basename(target)}` };
    }

    if (params.action === 'delete') {
      if (!fs.existsSync(resolved)) return { ok: false, error: 'Path not found.' };
      fs.rmSync(resolved, { recursive: true, force: true });
      return { ok: true, summary: `Deleted ${path.basename(resolved)}` };
    }

    if (params.action === 'open') {
      if (!fs.existsSync(resolved)) return { ok: false, error: 'Path not found.' };
      const res = await runPowerShell(`Start-Process -FilePath ${psDecodeExpr(resolved)}`);
      return res.ok ? { ok: true, summary: `Opened ${path.basename(resolved)}` } : res;
    }

    return { ok: false, error: `Unknown file action: ${params.action}` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'File operation failed.' };
  }
}

export async function runSystemCommand(command: string, shell: 'powershell' | 'cmd' = 'powershell'): Promise<OsResult> {
  const guard = winGuard();
  if (guard) return guard;
  if (!command.trim()) return { ok: false, error: 'Command is required.' };
  return shell === 'cmd' ? runCmd(command) : runPowerShell(command, 25000);
}

const AUDIO_COM_TYPE = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
  int j();
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int k(); int l(); int m(); int n();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int clsCtx, int activationParams, out IAudioEndpointVolume aev); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject {}
public class EvAudio {
  private static IAudioEndpointVolume GetVol() {
    var enumerator = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator;
    IMMDevice dev; enumerator.GetDefaultAudioEndpoint(0, 1, out dev);
    var iid = typeof(IAudioEndpointVolume).GUID;
    IAudioEndpointVolume aev; dev.Activate(ref iid, 23, 0, out aev);
    return aev;
  }
  public static float Get() { float v; GetVol().GetMasterVolumeLevelScalar(out v); return v; }
  public static void Set(float v) { GetVol().SetMasterVolumeLevelScalar(Math.Max(0f, Math.Min(1f, v)), Guid.Empty); }
  public static void Mute(bool m) { GetVol().SetMute(m, Guid.Empty); }
}
"@
`;

export async function systemControl(params: {
  action:
    | 'volume'
    | 'volume_up'
    | 'volume_down'
    | 'mute'
    | 'media_play_pause'
    | 'media_next'
    | 'media_prev'
    | 'brightness'
    | 'status'
    | 'lock'
    | 'sleep'
    | 'restart'
    | 'shutdown'
    | 'cancel_shutdown';
  value?: number;
}): Promise<OsResult> {
  const guard = winGuard();
  if (guard) return guard;

  const { action, value } = params;

  switch (action) {
    case 'volume': {
      const pct = Math.max(0, Math.min(100, Math.round(value ?? 50)));
      const scalar = (pct / 100).toFixed(2);
      const res = await runPowerShell(`${AUDIO_COM_TYPE}\n[EvAudio]::Set(${scalar})\n[EvAudio]::Mute($false)\nWrite-Output "VOL:${pct}%"`);
      return res.ok ? { ok: true, summary: `Volume set to ${pct}%.` } : res;
    }
    case 'volume_up':
      await pressHotkey('volume_up');
      await pressHotkey('volume_up');
      return { ok: true, summary: 'Volume increased.' };
    case 'volume_down':
      await pressHotkey('volume_down');
      await pressHotkey('volume_down');
      return { ok: true, summary: 'Volume decreased.' };
    case 'mute':
      return pressHotkey('volume_mute');
    case 'media_play_pause':
      return pressHotkey('media_play_pause');
    case 'media_next':
      return pressHotkey('media_next');
    case 'media_prev':
      return pressHotkey('media_prev');
    case 'brightness': {
      const pct = Math.max(0, Math.min(100, Math.round(value ?? 70)));
      return runPowerShell(
        `(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1, ${pct})\nWrite-Output "BRIGHTNESS:${pct}%"`
      );
    }
    case 'status': {
      const script = `
$cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
$os = Get-CimInstance Win32_OperatingSystem
$ramUsed = [math]::Round(($os.TotalVisibleMemorySize - $os.FreePhysicalMemory) / 1MB, 1)
$ramTot = [math]::Round($os.TotalVisibleMemorySize / 1MB, 1)
$bat = Get-CimInstance Win32_Battery | Select-Object -First 1
$batStr = if ($bat) { "$($bat.EstimatedChargeRemaining)%" } else { "AC" }
Write-Output "CPU:$([math]::Round($cpu))% RAM:$($ramUsed)/$($ramTot)GB BAT:$batStr"
`;
      return runPowerShell(script);
    }
    case 'lock':
      return runPowerShell(`rundll32.exe user32.dll,LockWorkStation`);
    case 'sleep':
      return runPowerShell(`rundll32.exe powrprof.dll,SetSuspendState 0,1,0`);
    case 'restart':
      return runCmd('shutdown /r /t 5');
    case 'shutdown':
      return runCmd('shutdown /s /t 5');
    case 'cancel_shutdown':
      return runCmd('shutdown /a');
    default:
      return { ok: false, error: `Unknown system action: ${action}` };
  }
}

export async function focusSpotifyAndPlay(autoEnter = false): Promise<void> {
  if (!IS_WIN) return;
  await new Promise((r) => setTimeout(r, 1500));
  await focusWindow('spotify');
  await new Promise((r) => setTimeout(r, 350));
  if (autoEnter) {
    await pressHotkey('enter');
    await new Promise((r) => setTimeout(r, 250));
  }
  await pressHotkey('media_play_pause');
}
