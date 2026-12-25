const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');

const ALLOWED_EXTERNAL_PREFIXES = [
  'https://github.com/jhlxlml/llamadeck',
  'https://github.com/jhlxlml/llamadeck/releases',
  'https://github.com/jhlxlml/llamadeck/issues',
  'https://github.com/ggml-org/llama.cpp/releases',
];

function parseSemver(v) {
  return String(v || '').replace(/^v/i, '').split('.').map(n => Number.parseInt(n, 10) || 0);
}

function isNewerVersion(latest, current) {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] || 0) > (b[i] || 0)) return true;
    if ((a[i] || 0) < (b[i] || 0)) return false;
  }
  return false;
}

function getLanIps() {
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const entries of Object.values(ifaces)) {
    if (!Array.isArray(entries)) continue;
    for (const info of entries) {
      if (info && info.family === 'IPv4' && !info.internal && info.address && !info.address.startsWith('169.254.')) {
        ips.push(info.address);
      }
    }
  }
  const rank = ip => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
  return [...new Set(ips)].sort((a, b) => rank(a) - rank(b));
}

function registerAppUpdateIpc({ ipcMain, app, shell, root, ensure, getWin, getSettings }) {
  ipcMain.handle('app:info', () => ({
    name: app.getName(),
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: `${os.platform()} ${os.arch()}`,
    packaged: app.isPackaged,
    appRoot: path.dirname(root()),
    dataRoot: root(),
    lanIps: getLanIps(),
    repoUrl: 'https://github.com/jhlxlml/llamadeck',
    releasesUrl: 'https://github.com/jhlxlml/llamadeck/releases',
  }));

  ipcMain.handle('app:open-data-dir', () => shell.openPath(ensure()));

  ipcMain.handle('app:open-external', (_event, rawUrl) => {
    const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!ALLOWED_EXTERNAL_PREFIXES.some(prefix => url === prefix || url.startsWith(`${prefix}/`))) {
      throw Error('不支持打开该外部链接');
    }
    return shell.openExternal(url);
  });

  ipcMain.handle('app:check-update', () => new Promise((resolve, reject) => {
    const currentVersion = app.getVersion();
    const req = https.get(
      'https://api.github.com/repos/jhlxlml/llamadeck/releases/latest',
      { headers: { 'User-Agent': `LlamaDeck/${currentVersion}`, Accept: 'application/vnd.github+json' }, timeout: 8000 },
      res => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { raw += chunk; });
        res.on('end', () => {
          if (res.statusCode === 404) {
            resolve({
              currentVersion,
              latestVersion: currentVersion,
              hasUpdate: false,
              noReleaseYet: true,
              url: 'https://github.com/jhlxlml/llamadeck/releases',
              publishedAt: '',
              notes: '',
            });
            return;
          }
          if (res.statusCode !== 200) {
            reject(Error(`GitHub API 返回状态 ${res.statusCode}`));
            return;
          }
          try {
            const data = JSON.parse(raw);
            const tag = String(data.tag_name || '');
            const latestVersion = tag.replace(/^v/i, '') || currentVersion;
            const zipAsset = (Array.isArray(data.assets) ? data.assets : []).find(
              a => typeof a?.name === 'string' && /win-x64-portable\.zip$/i.test(a.name) && typeof a.browser_download_url === 'string',
            );
            resolve({
              currentVersion,
              latestVersion,
              tag: tag || `v${latestVersion}`,
              hasUpdate: isNewerVersion(latestVersion, currentVersion),
              noReleaseYet: false,
              url: String(data.html_url || 'https://github.com/jhlxlml/llamadeck/releases'),
              publishedAt: String(data.published_at || ''),
              notes: String(data.body || '').slice(0, 1200),
              ...(zipAsset ? { assetName: zipAsset.name, assetUrl: zipAsset.browser_download_url, assetSizeMB: Math.round((Number(zipAsset.size) || 0) / 1048576) } : {}),
            });
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    req.on('timeout', () => { req.destroy(); reject(Error('连接 GitHub Releases 超时')); });
    req.on('error', reject);
  }));

  ipcMain.handle('app:download-update', async (_event, input) => {
    const url = String(input?.url || '');
    const name = path.basename(String(input?.name || 'LlamaDeck-update.zip')).replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!url.startsWith('https://github.com/jhlxlml/llamadeck/releases/download/') || !name.toLowerCase().endsWith('.zip')) {
      throw Error('仅允许从 LlamaDeck 官方 GitHub Releases 下载更新压缩包');
    }
    const customDir = typeof getSettings === 'function' ? String(getSettings()?.updateDownloadDir || '').trim() : '';
    const updatesDir = customDir || path.join(ensure(), 'updates');
    fs.mkdirSync(updatesDir, { recursive: true });
    const dest = path.join(updatesDir, name);
    const part = `${dest}.part`;
    await new Promise((resolve, reject) => {
      const fetchFile = (targetUrl, depth = 0) => {
        if (depth > 6) { reject(Error('重定向次数过多')); return; }
        https.get(targetUrl, { headers: { 'User-Agent': `LlamaDeck/${app.getVersion()}` }, timeout: 30000 }, res => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            fetchFile(new URL(res.headers.location, targetUrl).toString(), depth + 1);
            return;
          }
          if (res.statusCode !== 200) {
            res.resume();
            reject(Error(`下载失败：HTTP ${res.statusCode}`));
            return;
          }
          const total = Number(res.headers['content-length']) || 0;
          let received = 0;
          let lastEmit = 0;
          const out = fs.createWriteStream(part);
          res.on('data', chunk => {
            received += chunk.length;
            const now = Date.now();
            if (now - lastEmit >= 200) {
              lastEmit = now;
              const percent = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0;
              const win = getWin();
              if (win && !win.isDestroyed()) win.webContents.send('app:update-progress', { percent, received, total });
            }
          });
          out.on('finish', () => {
            try {
              fs.renameSync(part, dest);
              const win = getWin();
              if (win && !win.isDestroyed()) win.webContents.send('app:update-progress', { percent: 100, received, total });
              resolve();
            } catch (e) { reject(e); }
          });
          out.on('error', reject);
          res.on('error', reject);
          res.pipe(out);
        }).on('error', reject);
      };
      fetchFile(url, 0);
    });
    shell.showItemInFolder(dest);
    return { path: dest };
  });
}

module.exports = { registerAppUpdateIpc, isNewerVersion };
