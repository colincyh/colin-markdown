'use strict';

const { app, BrowserWindow, dialog, Menu, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');
const { createAppServer, isMdFile } = require('../app-server');

app.setAppUserModelId('com.colin.markdown');

const APP_TITLE = 'Colin Markdown';
const TITLEBAR = {
  light: { color: '#FBFCFC', symbolColor: '#26323E' },
  dark: { color: '#121A17', symbolColor: '#C6D4CE' },
};

/* ---------------- 配置持久化 ---------------- */

function configPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), 'utf8')) || {};
  } catch (e) {
    return {};
  }
}

function writeConfig(patch) {
  try {
    const next = Object.assign({}, readConfig(), patch);
    fs.mkdirSync(path.dirname(configPath()), { recursive: true });
    fs.writeFileSync(configPath(), JSON.stringify(next, null, 2), 'utf8');
  } catch (e) { /* ignore */ }
}

/* ---------------- 路径解析 ---------------- */

function cleanArg(raw) {
  let p = String(raw || '').trim();
  if (p.length >= 2 && p.startsWith('"') && p.endsWith('"')) p = p.slice(1, -1);
  return p;
}

/** 从 argv 中找到第一个存在的文件/文件夹路径（用于双击 .md、右键文件夹、拖拽到 exe） */
function findPathArg(argv, cwd) {
  const base = cwd || process.cwd();
  for (const raw of argv.slice(1)) {
    if (!raw || raw.startsWith('-')) continue;
    const token = cleanArg(raw);
    if (!token || token === '.') continue;
    let abs;
    try { abs = path.resolve(base, token); } catch (e) { continue; }
    if (process.defaultApp && abs.toLowerCase() === path.resolve(app.getAppPath()).toLowerCase()) continue;
    if (path.basename(abs).toLowerCase() === 'electron.exe') continue;
    try {
      if (fs.existsSync(abs)) return abs;
    } catch (e) { /* ignore */ }
  }
  return null;
}

function resolveTarget(absPath) {
  if (!absPath) return null;
  let st;
  try { st = fs.statSync(absPath); } catch (e) { return null; }
  if (st.isDirectory()) return { root: absPath, file: null };
  if (st.isFile() && isMdFile(absPath)) return { root: path.dirname(absPath), file: path.basename(absPath) };
  return null;
}

function rootKey(p) {
  const r = path.resolve(p);
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

/* ---------------- 窗口管理 ---------------- */

/** rootKey -> { win, appServer, url } */
const windows = new Map();

function looksAlive(win) {
  return win && !win.isDestroyed();
}

async function openTarget(absPath) {
  const resolved = resolveTarget(absPath);
  if (!resolved) return null;

  // 打开的是文件时：优先复用已打开的、包含它的文件夹窗口（选最深的那个根目录）
  if (resolved.file) {
    const fileAbs = path.join(resolved.root, resolved.file);
    let best = null;
    for (const entry of windows.values()) {
      if (!looksAlive(entry.win)) continue;
      const rel = path.relative(entry.appServer.root, fileAbs);
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
        if (!best || entry.appServer.root.length > best.entry.appServer.root.length) {
          best = { entry, rel: rel.split(path.sep).join('/') };
        }
      }
    }
    if (best) {
      const win = best.entry.win;
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      try { await win.loadURL(best.entry.url + '#f=' + encodeURIComponent(best.rel)); } catch (e) { /* ignore */ }
      writeConfig({ lastRoot: best.entry.appServer.root });
      return win;
    }
  }

  const key = rootKey(resolved.root);
  const existing = windows.get(key);

  if (existing && looksAlive(existing.win)) {
    const win = existing.win;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    if (resolved.file) {
      try { await win.loadURL(existing.url + '#f=' + encodeURIComponent(resolved.file)); } catch (e) { /* ignore */ }
    }
    writeConfig({ lastRoot: resolved.root });
    return win;
  }

  const appServer = createAppServer(resolved.root);
  let url;
  try {
    ({ url } = await appServer.listenOnFreePort(4318));
  } catch (e) {
    dialog.showErrorBox(APP_TITLE, '无法启动本地服务：' + e.message);
    return null;
  }

  const cfg = readConfig();
  let bounds = cfg.bounds;
  if (!bounds || !Number.isFinite(bounds.width) || !Number.isFinite(bounds.height)) bounds = null;
  const width = bounds ? Math.max(900, Math.min(bounds.width, 3840)) : 1400;
  const height = bounds ? Math.max(560, Math.min(bounds.height, 2160)) : 900;

  const win = new BrowserWindow({
    width,
    height,
    x: bounds && Number.isFinite(bounds.x) ? bounds.x : undefined,
    y: bounds && Number.isFinite(bounds.y) ? bounds.y : undefined,
    minWidth: 900,
    minHeight: 560,
    show: false,
    title: APP_TITLE,
    backgroundColor: '#F3F6F5',
    icon: path.join(__dirname, 'icon.ico'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { ...TITLEBAR.light, height: 64 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  windows.set(key, { win, appServer, url });
  writeConfig({ lastRoot: resolved.root });

  win.once('ready-to-show', () => {
    if (looksAlive(win)) win.show();
  });

  let boundsTimer = null;
  const saveBounds = () => {
    if (!looksAlive(win)) return;
    if (win.isMinimized() || win.isMaximized() || win.isFullScreen()) return;
    const b = win.getBounds();
    writeConfig({ bounds: { x: b.x, y: b.y, width: b.width, height: b.height } });
  };
  const scheduleSaveBounds = () => {
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(saveBounds, 400);
  };
  win.on('resize', scheduleSaveBounds);
  win.on('move', scheduleSaveBounds);
  win.on('close', () => { clearTimeout(boundsTimer); saveBounds(); });
  win.on('closed', () => {
    const entry = windows.get(key);
    if (entry && entry.win === win) windows.delete(key);
    try { appServer.close(); } catch (e) { /* ignore */ }
  });

  win.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (/^https?:/i.test(targetUrl)) shell.openExternal(targetUrl);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, navUrl) => {
    if (!navUrl.startsWith(url)) {
      event.preventDefault();
      if (/^https?:/i.test(navUrl)) shell.openExternal(navUrl);
    }
  });

  try {
    await win.loadURL(url + (resolved.file ? '#f=' + encodeURIComponent(resolved.file) : ''));
  } catch (e) { /* ignore */ }

  return win;
}

function focusSomeWindow() {
  for (const { win } of windows.values()) {
    if (looksAlive(win)) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      return;
    }
  }
}

/* ---------------- IPC ---------------- */

ipcMain.on('set-titlebar-theme', (event, theme) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!looksAlive(win)) return;
  const c = TITLEBAR[theme === 'dark' ? 'dark' : 'light'];
  try { win.setTitleBarOverlay({ color: c.color, symbolColor: c.symbolColor, height: 64 }); } catch (e) { /* ignore */ }
  try { win.setBackgroundColor(theme === 'dark' ? '#0E1412' : '#F3F6F5'); } catch (e) { /* ignore */ }
});

ipcMain.handle('open-folder-dialog', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const cfg = readConfig();
  const res = await dialog.showOpenDialog(win, {
    title: '选择要预览的文件夹',
    buttonLabel: '打开',
    properties: ['openDirectory'],
    defaultPath: cfg.lastRoot && fs.existsSync(cfg.lastRoot) ? cfg.lastRoot : app.getPath('home'),
  });
  if (res.canceled || !res.filePaths.length) return null;
  const dir = res.filePaths[0];
  await openTarget(dir);
  return dir;
});

ipcMain.on('drop-paths', async (event, paths) => {
  if (!Array.isArray(paths)) return;
  const win = BrowserWindow.fromWebContents(event.sender);
  for (const p of paths) {
    try {
      const st = fs.statSync(p);
      if (st.isDirectory() || (st.isFile() && isMdFile(p))) {
        await openTarget(p);
      }
    } catch (e) { /* ignore */ }
  }
  if (looksAlive(win)) win.focus();
});

/* ---------------- Windows 系统集成 ---------------- */

function exePath() {
  return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
}

function runReg(args) {
  try {
    spawnSync('reg.exe', args, { windowsHide: true, stdio: 'ignore' });
  } catch (e) { /* ignore */ }
}

function ensureShortcut(exe) {
  try {
    const desktop = path.join(app.getPath('desktop'), 'Colin Markdown.lnk');
    const dir = path.dirname(exe);
    // 用 PowerShell 写快捷方式；不存在则创建，exe 移动后自动修正指向
    const ps = [
      "$ws = New-Object -ComObject WScript.Shell;",
      `$lnk = $ws.CreateShortcut(${psQuote(desktop)});`,
      `if ($lnk.TargetPath -ne ${psQuote(exe)}) {`,
      `  $lnk.TargetPath = ${psQuote(exe)};`,
      `  $lnk.WorkingDirectory = ${psQuote(dir)};`,
      `  $lnk.IconLocation = ${psQuote(exe + ',0')};`,
      `  $lnk.Description = 'Colin Markdown —— 本地 Markdown 文件夹预览';`,
      `  $lnk.Save();`,
      `}`,
    ].join(' ');
    spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], {
      windowsHide: true, stdio: 'ignore', timeout: 15000,
    });
  } catch (e) { /* ignore */ }
}

// 给 PowerShell 字符串字面量做安全转义（单引号翻倍）
function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

/** 把本程序排到 .md「打开方式」MRU 第一位（没有 UserChoice 时 Windows 会按它选默认程序） */
function ensureOpenWithListMru(exeName) {
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.md\\OpenWithList';
  const q = spawnSync('reg.exe', ['query', key], { encoding: 'utf8', windowsHide: true });
  const out = (q && q.stdout) || '';
  const entries = new Map();
  let mru = '';
  for (const line of out.split(/\r?\n/)) {
    const m = line.match(/^\s+(\S+)\s+REG_SZ\s*(.*?)\s*$/);
    if (!m) continue;
    if (m[1].toLowerCase() === 'mrulist') mru = m[2];
    else entries.set(m[1], m[2]);
  }
  let letter = null;
  for (const [k, v] of entries) {
    if (v.toLowerCase() === exeName.toLowerCase()) { letter = k; break; }
  }
  if (!letter) {
    for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
      if (!entries.has(ch)) { letter = ch; break; }
    }
    if (!letter) letter = 'a';
    runReg(['add', key, '/v', letter, '/t', 'REG_SZ', '/d', exeName, '/f']);
  }
  const rest = mru.split('').filter((c) => c && c !== letter).join('');
  const next = letter + rest;
  if (next !== mru) runReg(['add', key, '/v', 'MRUList', '/t', 'REG_SZ', '/d', next, '/f']);
}

function registerSystemIntegration() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const exe = exePath();
  const quotedExe = '"' + exe + '"';
  const icon = quotedExe + ',0';
  const HKCU = 'HKCU\\Software\\Classes';

  // 1) 右键文件夹 → 用 Colin Markdown 打开
  runReg(['add', `${HKCU}\\Directory\\shell\\ColinMarkdown`, '/ve', '/t', 'REG_SZ', '/d', '用 Colin Markdown 打开', '/f']);
  runReg(['add', `${HKCU}\\Directory\\shell\\ColinMarkdown`, '/v', 'Icon', '/t', 'REG_SZ', '/d', icon, '/f']);
  runReg(['add', `${HKCU}\\Directory\\shell\\ColinMarkdown\\command`, '/ve', '/t', 'REG_SZ', '/d', `${quotedExe} "%1"`, '/f']);

  // 2) 注册 ProgID 并设为 .md 默认打开方式
  const progId = 'ColinMarkdown.md';
  runReg(['add', `${HKCU}\\${progId}`, '/ve', '/t', 'REG_SZ', '/d', 'Markdown 文档（Colin Markdown）', '/f']);
  runReg(['add', `${HKCU}\\${progId}`, '/v', 'FriendlyTypeName', '/t', 'REG_SZ', '/d', 'Markdown 文档（Colin Markdown）', '/f']);
  runReg(['add', `${HKCU}\\${progId}\\DefaultIcon`, '/ve', '/t', 'REG_SZ', '/d', icon, '/f']);
  runReg(['add', `${HKCU}\\${progId}\\shell\\open\\command`, '/ve', '/t', 'REG_SZ', '/d', `${quotedExe} "%1"`, '/f']);
  runReg(['add', `${HKCU}\\.md`, '/ve', '/t', 'REG_SZ', '/d', progId, '/f']);
  runReg(['add', `${HKCU}\\.md`, '/v', 'Content Type', '/t', 'REG_SZ', '/d', 'text/markdown', '/f']);
  runReg(['add', `${HKCU}\\.md`, '/v', 'PerceivedType', '/t', 'REG_SZ', '/d', 'text', '/f']);
  runReg(['add', `${HKCU}\\.md\\OpenWithProgids`, '/v', progId, '/t', 'REG_SZ', '/d', '', '/f']);

  // 3) 首次运行时清掉 .md 的 UserChoice（Win10/11 的默认应用记录，带哈希保护无法直接写），
  //    让 Windows 回退到上面注册的 HKCR 默认关联；之后仍尊重用户在系统设置里的更改。
  if (readConfig().defaultsApplied !== true) {
    const fileExts = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.md';
    runReg(['delete', `${fileExts}\\UserChoiceLatest`, '/f']);
    runReg(['delete', `${fileExts}\\UserChoice`, '/f']);
    writeConfig({ defaultsApplied: true });
  }

  // 4) 打开方式 MRU 把本程序排第一
  ensureOpenWithListMru(path.basename(exe));

  // 5) 桌面快捷方式
  ensureShortcut(exe);
}

/* ---------------- 应用生命周期 ---------------- */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', async (event, argv, workingDirectory) => {
    const p = findPathArg(argv, workingDirectory);
    if (p) {
      await openTarget(p);
    } else {
      focusSomeWindow();
    }
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    registerSystemIntegration();

    let target = findPathArg(process.argv, process.cwd());
    if (!target) {
      const cfg = readConfig();
      if (cfg.lastRoot && fs.existsSync(cfg.lastRoot)) target = cfg.lastRoot;
    }

    if (target && resolveTarget(target)) {
      await openTarget(target);
      return;
    }

    const res = await dialog.showOpenDialog({
      title: '选择要预览的文件夹',
      buttonLabel: '打开',
      properties: ['openDirectory'],
      defaultPath: readConfig().lastRoot && fs.existsSync(readConfig().lastRoot)
        ? readConfig().lastRoot
        : app.getPath('home'),
    });
    if (res.canceled || !res.filePaths.length) {
      app.quit();
      return;
    }
    await openTarget(res.filePaths[0]);
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
