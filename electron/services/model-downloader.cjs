const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

const SOURCES = {
  'hf-mirror': 'https://hf-mirror.com',
  huggingface: 'https://huggingface.co',
  modelscope: 'https://modelscope.cn',
};

const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'hf-mirror.com',
  'huggingface.co',
  'modelscope.cn',
  'www.modelscope.cn',
  'cdn-lfs.hf.co',
  'cdn-lfs-us-1.hf.co',
  'cdn-lfs-eu-1.hf.co',
  'cas-bridge.xethub.hf.co',
  'transfer.xethub.hf.co',
]);

function sourceBase(source) {
  return SOURCES[source] || SOURCES['hf-mirror'];
}

function isValidRepoId(repoId) {
  return typeof repoId === 'string' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repoId);
}

function detectQuant(filename) {
  const match = String(filename || '').match(/(IQ\d_[A-Z0-9_]+|Q\d_[A-Z0-9_]+|BF16|F16|F32)/i);
  return match ? match[1].toUpperCase() : 'GGUF';
}

function safeFilePath(targetDir, repoId, filename) {
  const repoFolder = String(repoId || 'downloads').replace(/[^A-Za-z0-9._-]/g, '_');
  const baseName = path.basename(String(filename || 'model.gguf')).replace(/[<>:"/\\|?*]/g, '_');
  if (!baseName.toLowerCase().endsWith('.gguf')) throw Error('仅允许下载 .gguf 模型文件');
  const destDir = path.resolve(targetDir, repoFolder);
  const destFile = path.resolve(destDir, baseName);
  const rel = path.relative(path.resolve(targetDir), destFile);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw Error('非法下载目标路径');
  }
  return { destDir, destFile };
}

function fetchJson(url, { method = 'GET', body, timeoutMs = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const client = parsed.protocol === 'http:' ? http : https;
    const payload = body ? JSON.stringify(body) : undefined;
    const headers = {
      'User-Agent': 'LlamaDeck/0.5',
      Accept: 'application/json',
      ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
    };
    const req = client.request(
      parsed,
      { method, headers, timeout: timeoutMs },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && method === 'GET') {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          resolve(fetchJson(next, { method, timeoutMs }));
          return;
        }
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          if (res.statusCode !== 200) {
            reject(Error(`模型源返回 HTTP ${res.statusCode}`));
            return;
          }
          try {
            resolve(JSON.parse(raw));
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on('timeout', () => { req.destroy(); reject(Error('连接模型源超时，请尝试切换镜像源')); });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function groupShardFiles(files) {
  const shardGroups = new Map();
  const singles = [];
  for (const file of files) {
    const match = file.filename.match(/^(.+)-(\d{5})-of-(\d{5})\.gguf$/i);
    if (match) {
      const prefix = match[1];
      const expected = Number(match[3]) || 1;
      const key = `${path.dirname(file.path)}/${prefix}`.toLowerCase();
      if (!shardGroups.has(key)) {
        shardGroups.set(key, { prefix, expected, items: [] });
      }
      shardGroups.get(key).items.push(file);
    } else {
      singles.push({ ...file, shardCount: 1, shards: [file] });
    }
  }
  const grouped = [];
  for (const group of shardGroups.values()) {
    group.items.sort((a, b) => a.filename.localeCompare(b.filename));
    const totalSize = group.items.reduce((sum, item) => sum + item.size, 0);
    const first = group.items[0];
    grouped.push({
      path: first.path,
      filename: `${group.prefix}.gguf`,
      quant: first.quant,
      size: totalSize,
      sizeGB: Number((totalSize / 1073741824).toFixed(2)),
      url: first.url,
      shardCount: group.items.length,
      shards: group.items,
    });
  }
  return [...singles, ...grouped].sort((a, b) => a.size - b.size);
}

async function searchGgufModels({ query = '', source = 'hf-mirror', limit = 12 } = {}) {
  const safeLimit = Math.max(1, Math.min(25, Number(limit) || 12));
  const q = String(query || '').trim();
  if (source === 'modelscope') {
    const data = await fetchJson('https://modelscope.cn/api/v1/dolphin/models', {
      method: 'POST',
      body: {
        PageSize: safeLimit,
        PageNumber: 1,
        SortBy: 'Default',
        Target: '',
        SingleCriterion: [],
        Name: q ? (q.toLowerCase().includes('gguf') ? q : `${q} GGUF`) : 'GGUF',
      },
    });
    const list = data?.Data?.Model?.Models;
    if (!Array.isArray(list)) return [];
    return list
      .map((item) => ({
        id: `${item?.Path || ''}/${item?.Name || ''}`,
        downloads: Number(item?.Downloads) || 0,
        likes: Number(item?.Stars) || 0,
        lastModified: item?.LastUpdatedTime ? new Date(Number(item.LastUpdatedTime) * 1000).toISOString() : '',
      }))
      .filter((item) => isValidRepoId(item.id));
  }
  const base = sourceBase(source);
  const params = new URLSearchParams({
    filter: 'gguf',
    sort: 'downloads',
    direction: '-1',
    limit: String(safeLimit),
  });
  if (q) params.set('search', q);
  const data = await fetchJson(`${base}/api/models?${params.toString()}`);
  if (!Array.isArray(data)) return [];
  return data
    .filter((item) => item && typeof item.id === 'string' && isValidRepoId(item.id))
    .map((item) => ({
      id: item.id,
      downloads: Number(item.downloads) || 0,
      likes: Number(item.likes) || 0,
      lastModified: String(item.lastModified || ''),
    }));
}

async function listRepoGgufFiles({ repoId, source = 'hf-mirror' } = {}) {
  if (!isValidRepoId(repoId)) throw Error('无效的模型仓库 ID');
  if (source === 'modelscope') {
    const data = await fetchJson(`https://modelscope.cn/api/v1/models/${repoId}/repo/files?Recursive=true`);
    const list = data?.Data?.Files;
    if (!Array.isArray(list)) return [];
    const raw = list
      .filter((item) => item && item.Type === 'blob' && typeof item.Path === 'string' && item.Path.toLowerCase().endsWith('.gguf'))
      .map((item) => {
        const size = Number(item.Size) || 0;
        const encodedPath = item.Path.split('/').map(encodeURIComponent).join('/');
        return {
          path: item.Path,
          filename: path.basename(item.Path),
          quant: detectQuant(item.Path),
          size,
          sizeGB: Number((size / 1073741824).toFixed(2)),
          url: `https://modelscope.cn/models/${repoId}/resolve/master/${encodedPath}`,
        };
      });
    return groupShardFiles(raw);
  }
  const base = sourceBase(source);
  const data = await fetchJson(`${base}/api/models/${repoId}/tree/main?recursive=true`);
  if (!Array.isArray(data)) return [];
  const raw = data
    .filter((item) => item && item.type === 'file' && typeof item.path === 'string' && item.path.toLowerCase().endsWith('.gguf'))
    .map((item) => {
      const size = Number(item.lfs?.size ?? item.size) || 0;
      const encodedPath = item.path.split('/').map(encodeURIComponent).join('/');
      return {
        path: item.path,
        filename: path.basename(item.path),
        quant: detectQuant(item.path),
        size,
        sizeGB: Number((size / 1073741824).toFixed(2)),
        url: `${base}/${repoId}/resolve/main/${encodedPath}?download=true`,
      };
    });
  return groupShardFiles(raw);
}

function cleanupPartFiles(directories) {
  let removedCount = 0;
  let freedBytes = 0;
  const walk = (dir, depth) => {
    if (depth > 3) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.gguf.part')) {
        try {
          const stat = fs.statSync(full);
          fs.rmSync(full, { force: true });
          removedCount += 1;
          freedBytes += stat.size || 0;
        } catch {}
      }
    }
  };
  for (const dir of Array.isArray(directories) ? directories : []) {
    if (typeof dir === 'string' && dir.trim()) walk(dir, 0);
  }
  return { removedCount, freedMB: Number((freedBytes / 1048576).toFixed(1)) };
}

function createDownloadManager() {
  const active = new Map();

  function cancel(id) {
    const job = active.get(id);
    if (!job) return false;
    job.canceled = true;
    try { job.req?.destroy(); } catch {}
    try { job.stream?.close(); } catch {}
    active.delete(id);
    return true;
  }

  function download({ id, repoId, filename, url, targetDir, onProgress = () => {} }) {
    if (!isValidRepoId(repoId)) return Promise.reject(Error('无效的模型仓库 ID'));
    const parsedInitial = new URL(url);
    if (parsedInitial.protocol !== 'https:' || !ALLOWED_DOWNLOAD_HOSTS.has(parsedInitial.hostname)) {
      return Promise.reject(Error(`不允许的下载域名：${parsedInitial.hostname}`));
    }
    const { destDir, destFile } = safeFilePath(targetDir, repoId, filename);
    fs.mkdirSync(destDir, { recursive: true });
    const partFile = `${destFile}.part`;
    const existingBytes = fs.existsSync(partFile) ? fs.statSync(partFile).size : 0;

    const job = { id, canceled: false, req: null, stream: null };
    active.set(id, job);

    return new Promise((resolve, reject) => {
      const requestUrl = (currentUrl, redirects = 0) => {
        if (job.canceled) { reject(Error('下载已取消')); return; }
        if (redirects > 6) { reject(Error('重定向次数过多')); return; }
        const client = currentUrl.startsWith('http://') ? http : https;
        const headers = { 'User-Agent': 'LlamaDeck/0.4' };
        if (existingBytes > 0) headers.Range = `bytes=${existingBytes}-`;

        const req = client.get(currentUrl, { headers, timeout: 30000 }, (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            const nextUrl = new URL(res.headers.location, currentUrl).toString();
            requestUrl(nextUrl, redirects + 1);
            return;
          }
          if (res.statusCode !== 200 && res.statusCode !== 206) {
            res.resume();
            active.delete(id);
            reject(Error(`下载失败：HTTP ${res.statusCode}`));
            return;
          }

          const resumed = res.statusCode === 206 && existingBytes > 0;
          const startOffset = resumed ? existingBytes : 0;
          const contentLength = Number(res.headers['content-length']) || 0;
          const totalBytes = contentLength > 0 ? startOffset + contentLength : 0;
          let receivedBytes = startOffset;
          let lastReportTime = Date.now();
          let lastReportBytes = receivedBytes;

          const stream = fs.createWriteStream(partFile, { flags: resumed ? 'a' : 'w' });
          job.stream = stream;

          const emit = (status) => {
            const now = Date.now();
            const dtSec = Math.max(0.1, (now - lastReportTime) / 1000);
            const speedBps = Math.max(0, Math.round((receivedBytes - lastReportBytes) / dtSec));
            lastReportTime = now;
            lastReportBytes = receivedBytes;
            const percent = totalBytes > 0 ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100)) : 0;
            onProgress({ id, repoId, filename, receivedBytes, totalBytes, speedBps, percent, status });
          };

          emit('downloading');
          res.on('data', (chunk) => {
            receivedBytes += chunk.length;
            if (Date.now() - lastReportTime >= 250) emit('downloading');
          });
          res.on('error', (err) => {
            try { stream.close(); } catch {}
            active.delete(id);
            reject(err);
          });
          stream.on('error', (err) => {
            active.delete(id);
            reject(err);
          });
          stream.on('finish', () => {
            active.delete(id);
            if (job.canceled) {
              reject(Error('下载已取消'));
              return;
            }
            try {
              fs.renameSync(partFile, destFile);
              emit('done');
              resolve({ path: destFile, size: receivedBytes });
            } catch (err) {
              reject(err);
            }
          });
          res.pipe(stream);
        });
        job.req = req;
        req.on('timeout', () => {
          req.destroy();
          active.delete(id);
          reject(Error('下载连接超时'));
        });
        req.on('error', (err) => {
          active.delete(id);
          if (job.canceled) reject(Error('下载已取消'));
          else reject(err);
        });
      };

      requestUrl(url, 0);
    });
  }

  return { download, cancel };
}

module.exports = {
  searchGgufModels,
  listRepoGgufFiles,
  createDownloadManager,
  groupShardFiles,
  cleanupPartFiles,
  isValidRepoId,
  detectQuant,
  safeFilePath,
};
