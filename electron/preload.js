'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isElectron: true,
  openFolderDialog: () => ipcRenderer.invoke('open-folder-dialog'),
  setTitlebarTheme: (theme) => ipcRenderer.send('set-titlebar-theme', theme),
  platform: process.platform,
});

/* 把文件 / 文件夹拖进窗口即可打开 */
window.addEventListener('dragover', (e) => {
  const dt = e.dataTransfer;
  if (!dt) return;
  const types = Array.from(dt.types || []);
  if (!types.includes('Files')) return;
  e.preventDefault();
  dt.dropEffect = 'copy';
  document.documentElement.classList.add('dragging-files');
}, true);

function clearDragOverlay() {
  document.documentElement.classList.remove('dragging-files');
}

window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget || e.clientX <= 0 || e.clientY <= 0 ||
      e.clientX >= window.innerWidth || e.clientY >= window.innerHeight) {
    clearDragOverlay();
  }
}, true);
window.addEventListener('dragend', clearDragOverlay, true);
window.addEventListener('blur', clearDragOverlay);
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') clearDragOverlay(); }, true);

window.addEventListener('drop', (e) => {
  const dt = e.dataTransfer;
  document.documentElement.classList.remove('dragging-files');
  if (!dt || !dt.files || !dt.files.length) return;
  e.preventDefault();
  const paths = [];
  for (const file of Array.from(dt.files)) {
    try {
      const p = webUtils.getPathForFile(file);
      if (p) paths.push(p);
    } catch (err) { /* ignore */ }
  }
  if (paths.length) ipcRenderer.send('drop-paths', paths);
}, true);
