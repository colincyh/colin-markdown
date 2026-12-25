#!/usr/bin/env node
'use strict';

/**
 * Colin Markdown —— 命令行版（浏览器打开）
 * 用法: node server.js [文件夹或 .md 文件] [--no-open]
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { createAppServer, isMdFile } = require('./app-server');

const argv = process.argv.slice(2);
const NO_OPEN = argv.includes('--no-open') || process.env.NO_OPEN === '1';
const targetArg = argv.find((a) => !a.startsWith('--'));

function log(...a) { console.log(...a); }

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      const edges = [
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      ];
      const edge = edges.find((f) => fs.existsSync(f));
      if (edge) {
        const child = spawn(edge, [`--app=${url}`, '--window-size=1400,900'], { detached: true, stdio: 'ignore' });
        child.on('error', () => {});
        child.unref();
        return;
      }
      const child = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' });
      child.on('error', () => {});
      child.unref();
      return;
    }
    const cmd = process.platform === 'darwin' ? 'open' : 'xdg-open';
    const child = spawn(cmd, [url], { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
  } catch (e) {
    log('自动打开浏览器失败，请手动访问上面的地址。');
  }
}

function askFolder() {
  return new Promise((resolve) => {
    const readline = require('readline');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    rl.question('请输入要预览的文件夹路径（直接回车 = 当前目录）: ', (answer) => {
      rl.close();
      finish(answer);
    });
    rl.on('close', () => finish(''));
  });
}

async function main() {
  let target = targetArg;
  if (!target && process.stdin.isTTY) {
    target = await askFolder();
    target = String(target || '').trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
  }
  let root = path.resolve(target || process.cwd());
  let fileHash = null;
  if (fs.existsSync(root) && fs.statSync(root).isFile()) {
    if (isMdFile(root)) {
      fileHash = '#f=' + encodeURIComponent(path.basename(root));
      root = path.dirname(root);
    } else {
      log('不是 Markdown 文件: ' + root);
      process.exit(1);
    }
  }
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    log('目录不存在: ' + root);
    process.exit(1);
  }

  const app = createAppServer(root);
  let port;
  try {
    ({ port } = await app.listenOnFreePort(Number(process.env.PORT) || 4318));
  } catch (e) {
    log('启动失败: ' + e.message);
    process.exit(1);
  }
  const url = `http://127.0.0.1:${port}/` + (fileHash || '');
  log('');
  log('  Colin Markdown 文件夹预览已启动');
  log('  目录: ' + root);
  log('  地址: ' + url);
  log('  按 Ctrl+C 退出');
  log('');
  if (!NO_OPEN) openBrowser(url);
}

main();
