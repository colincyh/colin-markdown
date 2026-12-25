/* Colin Markdown —— 前端逻辑 */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const ICONS = {
    chevron: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>',
    folder: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>',
    folderOpen: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/></svg>',
    file: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M16 13H8M16 17H8M10 9H8"/></svg>',
    alert: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>',
    empty: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M9 15h6"/></svg>',
  };

  const els = {
    folderName: $('#folder-name'),
    fileCount: $('#file-count'),
    currentFile: $('#current-file'),
    btnPrev: $('#btn-prev'),
    btnNext: $('#btn-next'),
    btnOpenMdview: $('#btn-open-mdview'),
    btnOpenFolder: $('#btn-open-folder'),
    btnReload: $('#btn-reload'),
    btnTheme: $('#btn-theme'),
    sidebar: $('#sidebar'),
    btnCollapseSide: $('#btn-collapse-side'),
    btnExpandSide: $('#btn-expand-side'),
    tabFiles: $('#tab-files'),
    tabOutline: $('#tab-outline'),
    paneFiles: $('#pane-files'),
    paneOutline: $('#pane-outline'),
    tree: $('#tree'),
    outline: $('#outline'),
    filter: $('#file-filter'),
    main: $('#main'),
    article: $('#article'),
    toast: $('#toast'),
    hljsTheme: $('#hljs-theme'),
  };

  const state = {
    info: null,
    tree: [],
    flat: [],
    flatIndex: new Map(),
    expanded: new Set(),
    current: null,
    currentFolder: '',
    currentMtime: 0,
    currentContent: '',
    headings: [],
    pendingAnchor: null,
    loadSeq: 0,
    mermaidLoading: null,
    mermaidReady: false,
    toastTimer: null,
  };

  /* ---------- 小工具 ---------- */

  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  async function api(url, opts) {
    const res = await fetch(url, opts);
    let data = null;
    try { data = await res.json(); } catch (e) { /* ignore */ }
    if (!res.ok) throw new Error((data && data.error) || ('HTTP ' + res.status));
    return data;
  }

  function safeDecode(s) {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  }

  function resolveRel(dir, rel) {
    const parts = dir ? dir.split('/').filter(Boolean) : [];
    for (const seg of String(rel).replace(/\\/g, '/').split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') { if (parts.length) parts.pop(); }
      else parts.push(seg);
    }
    return parts.join('/');
  }

  function ancestorsOf(p) {
    const segs = p.split('/');
    segs.pop();
    const out = [];
    let cur = '';
    for (const s of segs) { cur = cur ? cur + '/' + s : s; out.push(cur); }
    return out;
  }

  function toast(msg, ms = 1800) {
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => els.toast.classList.remove('show'), ms);
  }

  const rootKey = (name) => `mdviewFolder.v1.${name}:${state.info ? state.info.root : ''}`;
  const lastKey = () => rootKey('last');
  const expandedKey = () => rootKey('expanded');

  /* ---------- 文件树 ---------- */

  function flattenTree(nodes, out = []) {
    for (const n of nodes) {
      if (n.type === 'dir') flattenTree(n.children, out);
      else out.push(n);
    }
    return out;
  }

  function setTreeData(t) {
    state.tree = t.tree || [];
    state.flat = flattenTree(state.tree);
    state.flatIndex = new Map(state.flat.map((f, i) => [f.path, i]));
    els.fileCount.textContent = `${t.count} 个文档`;
  }

  function saveExpanded() {
    try {
      const arr = Array.from(state.expanded).slice(-400);
      localStorage.setItem(expandedKey(), JSON.stringify(arr));
    } catch (e) { /* ignore */ }
  }

  function restoreExpanded() {
    try {
      const arr = JSON.parse(localStorage.getItem(expandedKey()) || '[]');
      if (Array.isArray(arr)) state.expanded = new Set(arr.filter((x) => typeof x === 'string'));
    } catch (e) { /* ignore */ }
  }

  function nodeMatches(node, q) {
    if (!q) return true;
    if (node.type === 'file') return node.name.toLowerCase().includes(q) || node.path.toLowerCase().includes(q);
    return node.children.some((c) => nodeMatches(c, q));
  }

  function makeRow(node, isOpen) {
    const isDir = node.type === 'dir';
    const row = document.createElement('div');
    row.className = 'tree-row ' + (isDir ? ('dir ' + (isOpen ? 'open' : '')) : 'file');
    if (!isDir && node.path === state.current) row.classList.add('active');
    row.dataset.path = node.path;
    row.title = node.path;

    if (isDir) {
      row.innerHTML = `<span class="chev">${ICONS.chevron}</span><span class="ico ico-folder">${isOpen ? ICONS.folderOpen : ICONS.folder}</span><span class="label"></span>`;
    } else {
      row.innerHTML = `<span class="chev"></span><span class="ico">${ICONS.file}</span><span class="label"></span>`;
    }
    row.querySelector('.label').textContent = node.name;

    row.addEventListener('click', () => {
      if (isDir) {
        if (els.filter.value.trim()) return; // 筛选时目录全部展开
        if (state.expanded.has(node.path)) state.expanded.delete(node.path);
        else state.expanded.add(node.path);
        saveExpanded();
        renderTree(els.filter.value);
      } else {
        navigate(node.path);
      }
    });
    return row;
  }

  function renderTree(filterText = '') {
    const q = filterText.trim().toLowerCase();
    const frag = document.createDocumentFragment();
    let shown = 0;

    const walk = (nodes, container) => {
      for (const node of nodes) {
        if (!nodeMatches(node, q)) continue;
        if (node.type === 'dir') {
          const isOpen = q ? true : state.expanded.has(node.path);
          container.appendChild(makeRow(node, isOpen));
          if (isOpen) {
            const box = document.createElement('div');
            box.className = 'tree-children';
            walk(node.children, box);
            container.appendChild(box);
          }
        } else {
          shown++;
          container.appendChild(makeRow(node, false));
        }
      }
    };
    walk(state.tree, frag);

    els.tree.replaceChildren();
    if (shown === 0) {
      const empty = document.createElement('div');
      empty.className = 'tree-empty';
      empty.textContent = q ? `没有匹配 “${filterText.trim()}” 的文件` : '文件夹内没有 Markdown 文件';
      els.tree.appendChild(empty);
      return;
    }
    els.tree.appendChild(frag);
    scrollActiveIntoView();
  }

  function scrollActiveIntoView() {
    const row = els.tree.querySelector('.tree-row.active');
    if (!row) return;
    const r = row.getBoundingClientRect();
    const tr = els.tree.getBoundingClientRect();
    if (r.top < tr.top + 4 || r.bottom > tr.bottom - 4) {
      row.scrollIntoView({ block: 'center' });
    }
  }

  /* ---------- 路由 ---------- */

  function parseHash() {
    const h = location.hash;
    if (h.startsWith('#f=')) {
      const p = safeDecode(h.slice(3));
      return p || null;
    }
    return null;
  }

  function navigate(path) {
    if (!path || !state.flatIndex.has(path)) return;
    const target = '#f=' + encodeURIComponent(path);
    if (location.hash === target) loadFile(path);
    else location.hash = target;
  }

  /* ---------- 加载与渲染 ---------- */

  async function loadFile(path, opts = {}) {
    const seq = ++state.loadSeq;
    if (!opts.silent) els.article.classList.add('loading');
    let data;
    try {
      data = await api('/api/file?path=' + encodeURIComponent(path));
    } catch (err) {
      if (seq !== state.loadSeq) return;
      els.article.classList.remove('loading');
      els.article.innerHTML = stateHtml('无法打开文件', `${path}：${err.message}`);
      state.headings = [];
      renderOutline();
      return;
    }
    if (seq !== state.loadSeq) return;

    state.current = path;
    state.currentMtime = data.mtime;
    state.currentContent = data.content;
    state.currentFolder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';

    for (const a of ancestorsOf(path)) state.expanded.add(a);
    saveExpanded();

    if (parseHash() !== path) history.replaceState(null, '', '#f=' + encodeURIComponent(path));
    els.currentFile.textContent = path;
    els.currentFile.title = path;
    document.title = `${path.split('/').pop()} · ${state.info.name}`;
    try { localStorage.setItem(lastKey(), path); } catch (e) { /* ignore */ }

    const keepScroll = opts.preserveScroll ? els.main.scrollTop : 0;
    await renderArticle(data.content, path);
    if (seq !== state.loadSeq) return;

    els.main.scrollTop = keepScroll;
    els.article.classList.remove('loading');
    renderTree(els.filter.value);
    updateNavButtons();
    updateOutlineActive(scrollSpyCurrent());

    if (state.pendingAnchor) {
      const anchor = safeDecode(state.pendingAnchor);
      state.pendingAnchor = null;
      requestAnimationFrame(() => {
        const el = document.getElementById(anchor);
        if (el) el.scrollIntoView({ block: 'start' });
      });
    }
  }

  async function renderArticle(md, filePath) {
    const dir = filePath.includes('/') ? filePath.slice(0, filePath.lastIndexOf('/')) : '';
    let html;
    try {
      html = window.marked.parse(md, { gfm: true, breaks: false });
    } catch (e) {
      html = '<pre>' + escapeHtml(md) + '</pre>';
    }
    els.article.innerHTML = html;

    processImages(dir);
    processTables();
    processHeadings();
    const hasMermaid = processCodeBlocks();
    renderMath();
    if (hasMermaid) await renderMermaid();
    renderOutline();
  }

  function processImages(dir) {
    for (const img of $$('img', els.article)) {
      const raw = img.getAttribute('src') || '';
      if (!raw) continue;
      img.loading = 'lazy';
      img.decoding = 'async';
      if (/^(https?:|data:|blob:|\/\/)/i.test(raw)) continue;
      const clean = safeDecode(raw.split('#')[0].split('?')[0]);
      const rel = resolveRel(dir, clean.replace(/^\/+/, ''));
      img.src = '/api/asset?path=' + encodeURIComponent(rel);
      img.addEventListener('error', () => { img.classList.add('broken'); });
    }
  }

  function processTables() {
    for (const table of $$('table', els.article)) {
      if (table.parentElement && table.parentElement.classList.contains('table-wrap')) continue;
      const wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      table.parentNode.insertBefore(wrap, table);
      wrap.appendChild(table);
    }
  }

  function slugify(text) {
    let s = String(text).toLowerCase().trim()
      .replace(/\s+/g, '-')
      .replace(/[^\p{L}\p{N}_-]+/gu, '')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '');
    return s || 'section';
  }

  function processHeadings() {
    const used = new Map();
    state.headings = [];
    for (const h of $$('h1, h2, h3, h4, h5, h6', els.article)) {
      const text = h.textContent.trim();
      if (!text) continue;
      let id = h.id || slugify(text);
      const n = used.get(id) || 0;
      used.set(id, n + 1);
      if (n > 0) id = `${id}-${n + 1}`;
      h.id = id;
      state.headings.push({ id, text, level: Number(h.tagName.slice(1)) });
    }
  }

  const LANG_NAMES = {
    js: 'JavaScript', javascript: 'JavaScript', jsx: 'JSX', mjs: 'JavaScript', cjs: 'JavaScript',
    ts: 'TypeScript', typescript: 'TypeScript', tsx: 'TSX',
    json: 'JSON', jsonc: 'JSONC', json5: 'JSON5',
    html: 'HTML', xml: 'XML', svg: 'SVG', vue: 'Vue', svelte: 'Svelte',
    css: 'CSS', scss: 'SCSS', less: 'Less', styl: 'Stylus',
    md: 'Markdown', markdown: 'Markdown', mdx: 'MDX',
    py: 'Python', python: 'Python', sh: 'Shell', bash: 'Bash', shell: 'Shell', zsh: 'Zsh',
    ps1: 'PowerShell', powershell: 'PowerShell', bat: 'Batch', cmd: 'Batch',
    yaml: 'YAML', yml: 'YAML', toml: 'TOML', ini: 'INI',
    sql: 'SQL', go: 'Go', golang: 'Go', java: 'Java', kotlin: 'Kotlin', kt: 'Kotlin',
    c: 'C', h: 'C', cpp: 'C++', 'c++': 'C++', cs: 'C#', csharp: 'C#',
    rust: 'Rust', rs: 'Rust', rb: 'Ruby', ruby: 'Ruby', php: 'PHP',
    swift: 'Swift', dart: 'Dart', lua: 'Lua', graphql: 'GraphQL',
    dockerfile: 'Dockerfile', nginx: 'Nginx', makefile: 'Makefile',
    tex: 'LaTeX', latex: 'LaTeX', diff: 'Diff', patch: 'Diff',
    text: '文本', txt: '文本', plaintext: '文本', plain: '文本',
  };

  function prettifyLang(lang) {
    if (!lang) return '文本';
    return LANG_NAMES[lang] || (lang.charAt(0).toUpperCase() + lang.slice(1));
  }

  function processCodeBlocks() {
    let hasMermaid = false;
    for (const code of $$('pre > code', els.article)) {
      const pre = code.parentElement;
      const m = (code.className || '').match(/language-([\w+#.-]+)/i);
      const lang = m ? m[1].toLowerCase() : '';

      if (lang === 'mermaid') {
        const div = document.createElement('div');
        div.className = 'mermaid';
        div.textContent = code.textContent;
        pre.replaceWith(div);
        hasMermaid = true;
        continue;
      }

      if (window.hljs && lang && window.hljs.getLanguage(lang)) {
        try {
          code.innerHTML = window.hljs.highlight(code.textContent, { language: lang }).value;
          code.classList.add('hljs');
        } catch (e) { /* 保留纯文本 */ }
      }

      const block = document.createElement('div');
      block.className = 'code-block';
      const head = document.createElement('div');
      head.className = 'code-head';
      const langEl = document.createElement('span');
      langEl.className = 'code-lang';
      langEl.textContent = prettifyLang(lang);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'copy-btn';
      btn.textContent = '复制';
      btn.addEventListener('click', () => copyText(code.textContent, btn));
      head.append(langEl, btn);

      pre.replaceWith(block);
      block.append(head, pre);
    }
    return hasMermaid;
  }

  async function copyText(text, btn) {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
      ta.remove();
    }
    const old = btn.textContent;
    btn.textContent = ok ? '已复制' : '复制失败';
    btn.classList.add('copied');
    setTimeout(() => { btn.textContent = old; btn.classList.remove('copied'); }, 1300);
    if (ok) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount) sel.removeAllRanges();
    }
  }

  function renderMath() {
    if (typeof window.renderMathInElement !== 'function') return;
    try {
      window.renderMathInElement(els.article, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '\\[', right: '\\]', display: true },
          { left: '$', right: '$', display: false },
          { left: '\\(', right: '\\)', display: false },
        ],
        throwOnError: false,
        ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code', 'option'],
      });
    } catch (e) {
      console.warn('KaTeX 渲染失败:', e);
    }
  }

  function ensureMermaid() {
    if (state.mermaidReady) return Promise.resolve();
    if (state.mermaidLoading) return state.mermaidLoading;
    state.mermaidLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/vendor/mermaid.js';
      s.onload = () => { state.mermaidReady = true; resolve(); };
      s.onerror = () => reject(new Error('Mermaid 脚本加载失败'));
      document.head.appendChild(s);
    });
    return state.mermaidLoading;
  }

  async function renderMermaid() {
    const nodes = $$('.mermaid', els.article);
    if (!nodes.length) return;
    try {
      await ensureMermaid();
      const isDark = document.documentElement.dataset.theme === 'dark';
      window.mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        themeVariables: isDark ? {
          darkMode: true,
          background: '#161F1B',
          primaryColor: '#1B322C',
          primaryTextColor: '#E9F1ED',
          primaryBorderColor: '#6FC8B7',
          lineColor: '#6FC8B7',
          secondaryColor: '#16221D',
          tertiaryColor: '#131D19',
          fontFamily: 'inherit',
        } : {
          darkMode: false,
          background: '#FFFFFF',
          primaryColor: '#E3EEEC',
          primaryTextColor: '#111826',
          primaryBorderColor: '#1A6E61',
          lineColor: '#1A6E61',
          secondaryColor: '#F3F8F7',
          tertiaryColor: '#FFFFFF',
          fontFamily: 'inherit',
        },
      });
      await window.mermaid.run({ nodes });
    } catch (e) {
      console.warn('Mermaid 渲染失败:', e);
      for (const n of nodes) {
        if (!n.querySelector('svg')) {
          n.style.whiteSpace = 'pre-wrap';
          n.style.fontFamily = 'var(--font-mono)';
          n.style.fontSize = '13px';
          n.style.justifyContent = 'flex-start';
        }
      }
    }
  }

  function renderOutline() {
    els.outline.replaceChildren();
    if (!state.headings.length) {
      const empty = document.createElement('div');
      empty.className = 'outline-empty';
      empty.textContent = '当前文档没有标题';
      els.outline.appendChild(empty);
      return;
    }
    const frag = document.createDocumentFragment();
    for (const h of state.headings) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'outline-item';
      btn.dataset.id = h.id;
      btn.title = h.text;
      btn.textContent = h.text;
      const lvl = Math.min(Math.max(h.level, 1), 4);
      btn.style.paddingLeft = (10 + (lvl - 1) * 14) + 'px';
      btn.addEventListener('click', () => scrollToHeading(h.id));
      frag.appendChild(btn);
    }
    els.outline.appendChild(frag);
  }

  function scrollToHeading(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    updateOutlineActive(id);
  }

  function scrollSpyCurrent() {
    if (!state.headings.length) return null;
    const mainTop = els.main.getBoundingClientRect().top;
    let current = state.headings[0].id;
    for (const h of state.headings) {
      const el = document.getElementById(h.id);
      if (!el) continue;
      if (el.getBoundingClientRect().top - mainTop <= 110) current = h.id;
      else break;
    }
    return current;
  }

  function updateOutlineActive(id) {
    for (const btn of $$('.outline-item', els.outline)) {
      btn.classList.toggle('active', btn.dataset.id === id);
    }
    const active = els.outline.querySelector('.outline-item.active');
    if (active) {
      const r = active.getBoundingClientRect();
      const or = els.outline.getBoundingClientRect();
      if (r.top < or.top + 4 || r.bottom > or.bottom - 4) active.scrollIntoView({ block: 'nearest' });
    }
  }

  /* ---------- 导航按钮 / 链接 ---------- */

  function updateNavButtons() {
    const idx = state.current ? state.flatIndex.get(state.current) : undefined;
    els.btnPrev.disabled = idx === undefined || idx <= 0;
    els.btnNext.disabled = idx === undefined || idx >= state.flat.length - 1;
  }

  function goRelative(delta) {
    if (!state.current) return;
    const idx = state.flatIndex.get(state.current);
    if (idx === undefined) return;
    const target = state.flat[idx + delta];
    if (target) navigate(target.path);
  }

  function stateHtml(title, msg) {
    return `<div class="state"><div class="state-ico">${ICONS.alert}</div><h2>${escapeHtml(title)}</h2><p>${escapeHtml(msg)}</p></div>`;
  }

  /* ---------- 事件绑定 ---------- */

  function setTab(name) {
    const files = name === 'files';
    els.tabFiles.classList.toggle('active', files);
    els.tabOutline.classList.toggle('active', !files);
    els.paneFiles.classList.toggle('hidden', !files);
    els.paneOutline.classList.toggle('hidden', files);
    if (!files) updateOutlineActive(scrollSpyCurrent());
  }

  function setSidebarCollapsed(collapsed) {
    els.sidebar.classList.toggle('collapsed', collapsed);
    els.btnExpandSide.classList.toggle('hidden', !collapsed);
    try { localStorage.setItem('mdviewFolder.sidebarCollapsed', collapsed ? '1' : '0'); } catch (e) { /* ignore */ }
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    els.hljsTheme.href = theme === 'dark' ? '/vendor/hljs-dark.css' : '/vendor/hljs-light.css';
    try { localStorage.setItem('mdviewFolder.theme', theme); } catch (e) { /* ignore */ }
    if (window.desktop && typeof window.desktop.setTitlebarTheme === 'function') {
      try { window.desktop.setTitlebarTheme(theme); } catch (e) { /* ignore */ }
    }
  }

  function bindEvents() {
    els.tabFiles.addEventListener('click', () => setTab('files'));
    els.tabOutline.addEventListener('click', () => setTab('outline'));
    els.btnCollapseSide.addEventListener('click', () => setSidebarCollapsed(true));
    els.btnExpandSide.addEventListener('click', () => setSidebarCollapsed(false));

    els.btnPrev.addEventListener('click', () => goRelative(-1));
    els.btnNext.addEventListener('click', () => goRelative(1));

    els.btnTheme.addEventListener('click', async () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      if (state.current && state.currentContent) {
        const top = els.main.scrollTop;
        await renderArticle(state.currentContent, state.current);
        els.main.scrollTop = top;
        updateOutlineActive(scrollSpyCurrent());
      }
    });

    els.btnReload.addEventListener('click', async () => {
      try {
        const t = await api('/api/tree');
        setTreeData(t);
        renderTree(els.filter.value);
        if (state.current && state.flatIndex.has(state.current)) {
          await loadFile(state.current, { preserveScroll: true, silent: true });
        } else if (state.flat.length) {
          navigate(state.flat[0].path);
        } else {
          renderTree(els.filter.value);
          showEmpty();
        }
        toast('已刷新');
      } catch (e) {
        toast('刷新失败：' + e.message);
      }
    });

    els.btnOpenFolder.addEventListener('click', async () => {
      if (window.desktop && typeof window.desktop.openFolderDialog === 'function') {
        try { await window.desktop.openFolderDialog(); } catch (e) { toast('打开文件夹失败：' + e.message); }
      }
    });

    els.btnOpenMdview.addEventListener('click', async () => {
      if (!state.current) return;
      try {
        await api('/api/open-in-mdview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: state.current }),
        });
        toast('已在 MDView 中打开');
      } catch (e) {
        toast(e.message);
      }
    });

    let filterTimer = null;
    els.filter.addEventListener('input', () => {
      clearTimeout(filterTimer);
      filterTimer = setTimeout(() => renderTree(els.filter.value), 100);
    });
    els.filter.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        els.filter.value = '';
        renderTree('');
        els.filter.blur();
      } else if (e.key === 'Enter') {
        const first = els.tree.querySelector('.tree-row.file');
        if (first) navigate(first.dataset.path);
      }
    });

    window.addEventListener('hashchange', () => {
      const p = parseHash();
      if (p && state.flatIndex.has(p)) loadFile(p);
    });

    window.addEventListener('keydown', (e) => {
      const t = e.target;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'o' &&
          window.desktop && typeof window.desktop.openFolderDialog === 'function') {
        e.preventDefault();
        window.desktop.openFolderDialog().catch(() => {});
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '[') { e.preventDefault(); goRelative(-1); }
      else if (e.key === ']') { e.preventDefault(); goRelative(1); }
      else if (e.key === '/') {
        e.preventDefault();
        setTab('files');
        els.filter.focus();
        els.filter.select();
      }
    });

    let spyRaf = 0;
    els.main.addEventListener('scroll', () => {
      if (spyRaf) return;
      spyRaf = requestAnimationFrame(() => {
        spyRaf = 0;
        if (state.headings.length) updateOutlineActive(scrollSpyCurrent());
      });
    }, { passive: true });

    els.article.addEventListener('click', (e) => {
      const a = e.target.closest('a');
      if (!a) return;
      const href = a.getAttribute('href') || '';
      if (!href) return;

      if (href.startsWith('#')) {
        e.preventDefault();
        scrollToHeading(safeDecode(href.slice(1)));
        return;
      }
      if (/^(https?:|mailto:|tel:)/i.test(href) || href.startsWith('//')) {
        e.preventDefault();
        window.open(href, '_blank', 'noopener,noreferrer');
        return;
      }

      e.preventDefault();
      const hashIdx = href.indexOf('#');
      const rawPath = hashIdx === -1 ? href : href.slice(0, hashIdx);
      const anchor = hashIdx === -1 ? '' : href.slice(hashIdx + 1);
      const clean = safeDecode(rawPath.split('?')[0]).replace(/^\.\//, '').replace(/^\/+/, '');
      const target = resolveRel(state.currentFolder, clean);

      if (state.flatIndex.has(target)) {
        if (anchor) state.pendingAnchor = anchor;
        navigate(target);
      } else if (/\.(png|jpe?g|gif|svg|webp|bmp|avif|ico)$/i.test(target)) {
        window.open('/api/asset?path=' + encodeURIComponent(target), '_blank', 'noopener');
      } else {
        toast('未找到链接目标：' + (target || href));
      }
    });

    // 文件变更自动刷新（仅当前文件、仅页面可见时）
    setInterval(async () => {
      if (document.visibilityState !== 'visible' || !state.current) return;
      try {
        const s = await api('/api/stat?path=' + encodeURIComponent(state.current));
        if (s.exists && s.mtime > state.currentMtime) {
          toast('文件已更新');
          await loadFile(state.current, { preserveScroll: true, silent: true });
        }
      } catch (e) { /* 忽略轮询错误 */ }
    }, 1800);
  }

  /* ---------- 初始状态 ---------- */

  function findDefaultFile() {
    const rootReadme = state.flat.find((f) => f.path.toLowerCase() === 'readme.md');
    if (rootReadme) return rootReadme.path;
    const anyReadme = state.flat.find((f) => f.name.toLowerCase() === 'readme.md');
    return anyReadme ? anyReadme.path : null;
  }

  function showEmpty() {
    state.current = null;
    els.currentFile.textContent = '';
    els.currentFile.title = '';
    document.title = `Colin Markdown · ${state.info.name}`;
    els.article.innerHTML = `<div class="state">
      <div class="state-ico">${ICONS.empty}</div>
      <h2>这个文件夹里还没有 Markdown 文件</h2>
      <p>把 <code>.md</code> 文件放进 <code>${escapeHtml(state.info.name)}</code>，然后点右上角的刷新按钮。</p>
    </div>`;
    state.headings = [];
    renderOutline();
    updateNavButtons();
    renderTree(els.filter.value);
  }

  async function init() {
    const savedTheme = localStorage.getItem('mdviewFolder.theme');
    applyTheme(savedTheme === 'dark' ? 'dark' : 'light');
    setSidebarCollapsed(localStorage.getItem('mdviewFolder.sidebarCollapsed') === '1');
    if (window.desktop && window.desktop.isElectron) {
      document.documentElement.classList.add('desktop');
      els.btnOpenFolder.classList.remove('hidden');
    }
    bindEvents();

    try {
      state.info = await api('/api/info');
      els.folderName.textContent = state.info.name;
      els.folderName.title = state.info.root;
      if (!state.info.hasMdview) els.btnOpenMdview.classList.add('hidden');

      const t = await api('/api/tree');
      setTreeData(t);
      restoreExpanded();

      const candidate = parseHash()
        || localStorage.getItem(lastKey())
        || findDefaultFile()
        || (state.flat[0] && state.flat[0].path);

      renderTree(els.filter.value);
      if (candidate && state.flatIndex.has(candidate)) {
        navigate(candidate);
      } else {
        showEmpty();
      }
    } catch (e) {
      els.article.innerHTML = stateHtml('加载失败', e.message);
    }
  }

  init();
})();
