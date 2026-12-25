'use strict';

/**
 * Colin Markdown —— 本地 HTTP 服务（可被 CLI 与 Electron 复用）
 */

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn } = require('child_process');

const MD_EXT = new Set(['.md', '.markdown', '.mdown', '.mkd']);
const IMG_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.bmp', '.ico', '.avif']);
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', '.idea', '.vscode', '.obsidian', '__pycache__',
]);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
};

const PUBLIC_DIR = path.join(__dirname, 'public');
const NM_DIR = path.join(__dirname, 'node_modules');

const VENDOR_FILES = {
  '/vendor/marked.js': path.join(NM_DIR, 'marked', 'lib', 'marked.umd.js'),
  '/vendor/highlight.js': path.join(NM_DIR, '@highlightjs', 'cdn-assets', 'highlight.min.js'),
  '/vendor/hljs-light.css': path.join(NM_DIR, '@highlightjs', 'cdn-assets', 'styles', 'github.min.css'),
  '/vendor/hljs-dark.css': path.join(NM_DIR, '@highlightjs', 'cdn-assets', 'styles', 'github-dark.min.css'),
  '/vendor/mermaid.js': path.join(NM_DIR, 'mermaid', 'dist', 'mermaid.min.js'),
  '/vendor/katex/katex.min.js': path.join(NM_DIR, 'katex', 'dist', 'katex.min.js'),
  '/vendor/katex/katex.min.css': path.join(NM_DIR, 'katex', 'dist', 'katex.min.css'),
  '/vendor/katex/contrib/auto-render.min.js': path.join(NM_DIR, 'katex', 'dist', 'contrib', 'auto-render.min.js'),
  '/vendor/katex/contrib/auto-render.mjs': path.join(NM_DIR, 'katex', 'dist', 'contrib', 'auto-render.mjs'),
};
const KATEX_DIR = path.join(NM_DIR, 'katex', 'dist');

function isInside(base, p) {
  const rel = path.relative(base, p);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function isMdFile(name) {
  return MD_EXT.has(path.extname(name).toLowerCase());
}

function findMdviewExe() {
  const candidates = [
    process.env.MDVIEW_EXE,
    'D:\\Program\\mdview.exe',
    'C:\\Program Files\\MDView\\mdview.exe',
    'C:\\Program Files (x86)\\MDView\\mdview.exe',
  ].filter(Boolean);
  for (const p of candidates) {
    try { if (fs.existsSync(p)) return p; } catch (e) { /* ignore */ }
  }
  if (process.platform !== 'win32') return 'mdview';
  return null;
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendText(res, status, text, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(text);
}

function serveFile(res, req, abs, cache = 'no-cache') {
  fs.stat(abs, (err, st) => {
    if (err || !st.isFile()) return sendText(res, 404, 'Not Found');
    const ext = path.extname(abs).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': cache,
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(abs).on('error', () => res.end()).pipe(res);
  });
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => resolve(data));
    req.on('error', () => resolve(''));
  });
}

function createAppServer(rootInput, options = {}) {
  const ROOT = path.resolve(rootInput);
  const ROOT_NAME = path.basename(ROOT) || ROOT;
  const MDVIEW_EXE = findMdviewExe();
  const quiet = !!options.quiet;

  function safeResolve(rel) {
    if (typeof rel !== 'string' || rel.includes('\0')) return null;
    const abs = path.resolve(ROOT, rel);
    return isInside(ROOT, abs) ? abs : null;
  }

  async function readdirSorted(absDir) {
    try {
      return await fsp.readdir(absDir, { withFileTypes: true });
    } catch (e) {
      return [];
    }
  }

  async function buildTree() {
    let count = 0;

    async function walk(absDir, relDir) {
      const entries = await readdirSorted(absDir);
      const dirs = [];
      const files = [];
      for (const ent of entries) {
        if (ent.isSymbolicLink()) continue; // 忽略符号链接，避免越界/环
        const abs = path.join(absDir, ent.name);
        const rel = relDir ? relDir + '/' + ent.name : ent.name;
        if (ent.isDirectory()) {
          if (SKIP_DIRS.has(ent.name)) continue;
          const children = await walk(abs, rel);
          if (children.length > 0) dirs.push({ type: 'dir', name: ent.name, path: rel, children });
        } else if (ent.isFile()) {
          if (!isMdFile(ent.name)) continue;
          let stat = null;
          try { stat = await fsp.stat(abs); } catch (e) { /* ignore */ }
          count++;
          files.push({
            type: 'file', name: ent.name, path: rel,
            size: stat ? stat.size : 0,
            mtime: stat ? stat.mtimeMs : 0,
          });
        }
      }
      const cmp = (a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' });
      dirs.sort(cmp);
      files.sort(cmp);
      return dirs.concat(files);
    }

    const tree = await walk(ROOT, '');
    return { tree, count };
  }

  async function handleApi(req, res, url) {
    const p = url.pathname;

    if (p === '/api/info' && req.method === 'GET') {
      return sendJson(res, 200, {
        name: ROOT_NAME,
        root: ROOT,
        hasMdview: !!MDVIEW_EXE,
        mdviewExe: MDVIEW_EXE || null,
      });
    }

    if (p === '/api/tree' && req.method === 'GET') {
      try {
        const { tree, count } = await buildTree();
        return sendJson(res, 200, { name: ROOT_NAME, root: ROOT, tree, count });
      } catch (e) {
        return sendJson(res, 500, { error: '读取目录失败: ' + e.message });
      }
    }

    if (p === '/api/file' && req.method === 'GET') {
      const rel = url.searchParams.get('path') || '';
      const abs = safeResolve(rel);
      if (!abs || !isMdFile(abs)) return sendJson(res, 404, { error: '文件不存在或不是 Markdown' });
      try {
        const st = await fsp.stat(abs);
        if (!st.isFile()) return sendJson(res, 404, { error: '不是文件' });
        let content = await fsp.readFile(abs, 'utf8');
        if (content.charCodeAt(0) === 0xfeff) content = content.slice(1);
        return sendJson(res, 200, {
          path: rel, name: path.basename(abs), mtime: st.mtimeMs, size: st.size, content,
        });
      } catch (e) {
        return sendJson(res, 404, { error: '读取失败: ' + e.message });
      }
    }

    if (p === '/api/stat' && req.method === 'GET') {
      const rel = url.searchParams.get('path') || '';
      const abs = safeResolve(rel);
      if (!abs) return sendJson(res, 404, { error: '无效路径' });
      try {
        const st = await fsp.stat(abs);
        return sendJson(res, 200, { exists: true, mtime: st.mtimeMs, size: st.size });
      } catch (e) {
        return sendJson(res, 200, { exists: false });
      }
    }

    if (p === '/api/asset' && req.method === 'GET') {
      const rel = url.searchParams.get('path') || '';
      const abs = safeResolve(rel);
      if (!abs || !IMG_EXT.has(path.extname(abs).toLowerCase())) return sendText(res, 404, 'Not Found');
      return serveFile(res, req, abs, 'no-cache');
    }

    if (p === '/api/open-in-mdview' && req.method === 'POST') {
      const raw = await readBody(req);
      let rel = '';
      try { rel = (JSON.parse(raw || '{}').path) || ''; } catch (e) { /* ignore */ }
      const abs = safeResolve(rel);
      if (!abs || !isMdFile(abs)) return sendJson(res, 400, { error: '无效的文件路径' });
      if (!MDVIEW_EXE) return sendJson(res, 400, { error: '未找到 MDView' });
      try {
        const child = spawn(MDVIEW_EXE, [abs], { detached: true, stdio: 'ignore' });
        child.on('error', () => {});
        child.unref();
        return sendJson(res, 200, { ok: true });
      } catch (e) {
        return sendJson(res, 500, { error: e.message });
      }
    }

    return sendJson(res, 404, { error: 'Not Found' });
  }

  const server = http.createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url, 'http://127.0.0.1');
    } catch (e) {
      return sendText(res, 400, 'Bad Request');
    }
    const p = url.pathname;

    try {
      if (p.startsWith('/api/')) return await handleApi(req, res, url);

      if (p === '/' || p === '/index.html') {
        return serveFile(res, req, path.join(PUBLIC_DIR, 'index.html'), 'no-cache');
      }
      if (p === '/app.css') return serveFile(res, req, path.join(PUBLIC_DIR, 'app.css'), 'no-cache');
      if (p === '/app.js') return serveFile(res, req, path.join(PUBLIC_DIR, 'app.js'), 'no-cache');
      if (p === '/favicon.ico' || p === '/favicon.svg') {
        return serveFile(res, req, path.join(PUBLIC_DIR, 'favicon.svg'), 'max-age=3600');
      }

      if (VENDOR_FILES[p]) return serveFile(res, req, VENDOR_FILES[p], 'max-age=604800');

      if (p.startsWith('/vendor/katex/')) {
        const rel = p.slice('/vendor/katex/'.length);
        const abs = path.resolve(KATEX_DIR, rel);
        if (!isInside(KATEX_DIR, abs)) return sendText(res, 404, 'Not Found');
        return serveFile(res, req, abs, 'max-age=604800');
      }

      return sendText(res, 404, 'Not Found');
    } catch (e) {
      if (!quiet) console.error('[error]', (e && e.stack) || e);
      if (!res.headersSent) sendText(res, 500, 'Internal Server Error');
      else res.end();
    }
  });

  function listen(port, host = '127.0.0.1') {
    return new Promise((resolve, reject) => {
      const onError = (err) => { server.removeListener('listening', onListening); reject(err); };
      const onListening = () => {
        server.removeListener('error', onError);
        const addr = server.address();
        resolve({ port: addr.port, url: `http://${host}:${addr.port}/` });
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, host);
    });
  }

  async function listenOnFreePort(preferred = 4318, attempts = 30) {
    for (let i = 0; i < attempts; i++) {
      try {
        return await listen(preferred + i);
      } catch (e) {
        if (e && e.code === 'EADDRINUSE') continue;
        throw e;
      }
    }
    throw new Error('没有可用端口');
  }

  function close() {
    return new Promise((resolve) => {
      try {
        server.close(() => resolve());
        // 断开 keep-alive 连接，避免关闭被拖延
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      } catch (e) { resolve(); }
    });
  }

  return {
    root: ROOT,
    name: ROOT_NAME,
    server,
    listen,
    listenOnFreePort,
    close,
  };
}

module.exports = { createAppServer, findMdviewExe, isMdFile, MD_EXT };
