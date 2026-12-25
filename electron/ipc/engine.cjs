const fs = require('fs');
const path = require('path');
const https = require('https');

function registerEngineReleaseIpc({ ipcMain, shell, root, json, normaliseSettings, execute, engineRecord, getWin }) {
  let activeEngineDownload = null;

  ipcMain.handle('engine:check-release', () => new Promise((resolve, reject) => {
    const req = https.get(
      'https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=10',
      { headers: { 'User-Agent': 'LlamaDeck', Accept: 'application/vnd.github+json' }, timeout: 8000 },
      res => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { raw += chunk; });
        res.on('end', () => {
          if (res.statusCode !== 200) { reject(Error(`GitHub API 返回状态 ${res.statusCode}`)); return; }
          try {
            const list = JSON.parse(raw);
            const releases = Array.isArray(list) ? list.filter(r => r && !r.draft) : [];
            const winZipFilter = a => typeof a?.name === 'string' && /win.*x64.*\.zip$/i.test(a.name) && typeof a.browser_download_url === 'string';
            const pick =
              releases.find(r => /^b\d+/i.test(String(r.tag_name || '')) && Array.isArray(r.assets) && r.assets.some(winZipFilter)) ||
              releases.find(r => Array.isArray(r.assets) && r.assets.some(winZipFilter)) ||
              releases[0];
            if (!pick) { reject(Error('未获取到有效的 llama.cpp 发布版本')); return; }
            const winAssets = (Array.isArray(pick.assets) ? pick.assets : [])
              .filter(winZipFilter)
              .sort((a, b) => (/^cudart-/i.test(a.name) ? 1 : 0) - (/^cudart-/i.test(b.name) ? 1 : 0))
              .slice(0, 10)
              .map(a => ({ name: a.name, url: a.browser_download_url, sizeMB: Math.round((Number(a.size) || 0) / 1048576) }));
            const rawTag = String(pick.tag_name || '');
            const assetBuild = winAssets.map(a => a.name.match(/llama-(b\d+)-/i)?.[1]).find(Boolean) || '';
            const tag = /^b\d+/i.test(rawTag) ? rawTag : (assetBuild || rawTag);
            resolve({
              tag,
              url: String(pick.html_url || 'https://github.com/ggml-org/llama.cpp/releases'),
              publishedAt: String(pick.published_at || ''),
              assets: winAssets,
            });
          } catch (error) { reject(error); }
        });
      },
    );
    req.on('timeout', () => { req.destroy(); reject(Error('连接 GitHub Releases 超时')); });
    req.on('error', error => reject(error));
  }));

  ipcMain.handle('engine:download-cancel', () => {
    if (activeEngineDownload) {
      activeEngineDownload.cancel();
      activeEngineDownload = null;
      return true;
    }
    return false;
  });

  ipcMain.handle('engine:download-release', async (_event, input) => {
    const url = String(input?.url || '');
    const name = String(input?.name || 'llama-release.zip').replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!url.startsWith('https://github.com/ggml-org/llama.cpp/releases/download/')) {
      throw Error('仅允许从官方 ggml-org/llama.cpp Releases 下载发布包。');
    }
    const currentSettings = normaliseSettings(json('settings.json', {}));
    const baseDir = currentSettings.engineDownloadDir?.trim() || path.join(path.dirname(root()), 'LlamacppEgine');
    fs.mkdirSync(baseDir, { recursive: true });
    const targetDir = path.join(baseDir, name.replace(/\.zip$/i, ''));
    const zipPath = path.join(baseDir, `${name}.downloading.zip`);
    const sendProgress = payload => {
      const win = getWin();
      if (win && !win.isDestroyed()) win.webContents.send('engine:download-progress', { name, ...payload });
    };
    let cancelled = false;
    const downloadFile = (targetUrl, depth = 0) => new Promise((resolve, reject) => {
      if (cancelled) { reject(Error('已取消下载')); return; }
      if (depth > 5) { reject(Error('重定向次数过多')); return; }
      const req = https.get(targetUrl, { headers: { 'User-Agent': 'LlamaDeck' }, timeout: 30000 }, res => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          downloadFile(res.headers.location, depth + 1).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) { res.resume(); reject(Error(`下载失败 (HTTP ${res.statusCode})`)); return; }
        const totalBytes = Number(res.headers['content-length']) || 0;
        let receivedBytes = 0;
        let lastEmit = 0;
        const startedAt = Date.now();
        const out = fs.createWriteStream(zipPath);
        activeEngineDownload = {
          cancel: () => {
            cancelled = true;
            try { req.destroy(); } catch {}
            try { res.destroy(); } catch {}
            try { out.destroy(); } catch {}
          },
        };
        res.on('data', chunk => {
          receivedBytes += chunk.length;
          const now = Date.now();
          if (now - lastEmit >= 180) {
            lastEmit = now;
            const elapsedSec = Math.max(0.1, (now - startedAt) / 1000);
            const percent = totalBytes > 0 ? Math.min(99, Math.round((receivedBytes / totalBytes) * 100)) : 0;
            sendProgress({ phase: 'downloading', percent, receivedBytes, totalBytes, speedBps: Math.round(receivedBytes / elapsedSec) });
          }
        });
        res.pipe(out);
        out.on('finish', () => out.close(() => {
          if (cancelled) reject(Error('已取消下载'));
          else resolve();
        }));
        out.on('error', err => reject(cancelled ? Error('已取消下载') : err));
        res.on('error', err => reject(cancelled ? Error('已取消下载') : err));
      });
      activeEngineDownload = { cancel: () => { cancelled = true; try { req.destroy(); } catch {} } };
      req.on('timeout', () => { req.destroy(); reject(Error('下载超时')); });
      req.on('error', err => reject(cancelled ? Error('已取消下载') : err));
    });
    try {
      sendProgress({ phase: 'downloading', percent: 0, receivedBytes: 0, totalBytes: 0, speedBps: 0 });
      await downloadFile(url);
      sendProgress({ phase: 'extracting', percent: 100, receivedBytes: 0, totalBytes: 0, speedBps: 0 });
      fs.mkdirSync(targetDir, { recursive: true });
      await execute('powershell', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${targetDir.replace(/'/g, "''")}' -Force`], 120000);
      sendProgress({ phase: 'done', percent: 100, receivedBytes: 0, totalBytes: 0, speedBps: 0 });
      return await engineRecord(targetDir);
    } finally {
      activeEngineDownload = null;
      try { fs.rmSync(zipPath, { force: true }); } catch {}
    }
  });

  ipcMain.handle('app:open-release-page', async () => {
    const target = 'https://github.com/ggml-org/llama.cpp/releases';
    await shell.openExternal(target);
    return target;
  });
}

module.exports = { registerEngineReleaseIpc };
