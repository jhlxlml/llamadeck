const fs = require('fs/promises');
const path = require('path');

const CACHE_SUBDIRS = [
  'Cache',
  'Code Cache',
  'GPUCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'GrShaderCache',
  'ShaderCache',
  path.join('Service Worker', 'CacheStorage'),
];

const CLEANABLE_TARGETS = new Set(['logs', 'cache', 'updates', 'partFiles', 'benchmarks', 'backups']);

async function statSafe(target) {
  try {
    return await fs.lstat(target);
  } catch {
    return null;
  }
}

async function measurePath(target, { maxDepth = 8, filter } = {}) {
  const st = await statSafe(target);
  if (!st) return { bytes: 0, files: 0 };
  if (st.isSymbolicLink()) return { bytes: 0, files: 0 };
  if (st.isFile()) {
    if (filter && !filter(target)) return { bytes: 0, files: 0 };
    return { bytes: st.size, files: 1 };
  }
  if (!st.isDirectory() || maxDepth <= 0) return { bytes: 0, files: 0 };
  let bytes = 0;
  let files = 0;
  let entries = [];
  try {
    entries = await fs.readdir(target, { withFileTypes: true });
  } catch {
    return { bytes: 0, files: 0 };
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(target, entry.name);
    if (entry.isFile()) {
      if (filter && !filter(full)) continue;
      const fst = await statSafe(full);
      if (fst && fst.isFile()) {
        bytes += fst.size;
        files += 1;
      }
    } else if (entry.isDirectory()) {
      const sub = await measurePath(full, { maxDepth: maxDepth - 1, filter });
      bytes += sub.bytes;
      files += sub.files;
    }
  }
  return { bytes, files };
}

async function listPartFiles(modelDirectories = []) {
  const found = [];
  const seen = new Set();
  for (const dir of modelDirectories) {
    if (!dir || typeof dir !== 'string') continue;
    const walk = async (current, depth) => {
      if (depth <= 0) return;
      let entries = [];
      try {
        entries = await fs.readdir(current, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const full = path.join(current, entry.name);
        if (entry.isFile() && /\.part$/i.test(entry.name)) {
          const key = full.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          const st = await statSafe(full);
          if (st && st.isFile()) found.push({ path: full, size: st.size });
        } else if (entry.isDirectory()) {
          await walk(full, depth - 1);
        }
      }
    };
    await walk(dir, 4);
  }
  return found;
}

async function measureModelLibraries(modelDirectories = []) {
  let bytes = 0;
  let files = 0;
  let dirCount = 0;
  const seenDirs = new Set();
  for (const dir of modelDirectories) {
    if (!dir || typeof dir !== 'string') continue;
    const key = path.resolve(dir).toLowerCase();
    if (seenDirs.has(key)) continue;
    seenDirs.add(key);
    const st = await statSafe(dir);
    if (!st || !st.isDirectory()) continue;
    dirCount += 1;
    const measured = await measurePath(dir, {
      maxDepth: 4,
      filter: filePath => /\.gguf$/i.test(filePath),
    });
    bytes += measured.bytes;
    files += measured.files;
  }
  return { bytes, files, dirCount };
}

async function inspectStorage({ dataRoot, modelDirectories = [], updateDownloadDir = '' }) {
  const profileDir = path.join(dataRoot, 'electron-profile');
  const logsDir = path.join(dataRoot, 'logs');
  const updatesDir = updateDownloadDir || path.join(dataRoot, 'updates');
  const enginesDir = path.join(dataRoot, 'engines');
  const benchmarksFile = path.join(dataRoot, 'benchmarks.json');

  const [logsM, updatesM, enginesM, benchmarksM, partFiles, modelsSummary] = await Promise.all([
    measurePath(logsDir, { maxDepth: 3 }),
    measurePath(updatesDir, { maxDepth: 3 }),
    measurePath(enginesDir, { maxDepth: 5 }),
    measurePath(benchmarksFile, { maxDepth: 1 }),
    listPartFiles(modelDirectories),
    measureModelLibraries(modelDirectories),
  ]);

  // Measure Chromium cache subdirs inside electron-profile
  let cacheBytes = 0;
  let cacheFiles = 0;
  for (const sub of CACHE_SUBDIRS) {
    const m = await measurePath(path.join(profileDir, sub), { maxDepth: 5 });
    cacheBytes += m.bytes;
    cacheFiles += m.files;
  }

  // Measure root-level backups & core config files
  let backupBytes = 0;
  let backupFiles = 0;
  let configBytes = 0;
  let configFiles = 0;
  let rootEntries = [];
  try {
    rootEntries = await fs.readdir(dataRoot, { withFileTypes: true });
  } catch {
    rootEntries = [];
  }
  for (const entry of rootEntries) {
    if (!entry.isFile()) continue;
    const full = path.join(dataRoot, entry.name);
    const st = await statSafe(full);
    if (!st || !st.isFile()) continue;
    if (entry.name.endsWith('.backup')) {
      backupBytes += st.size;
      backupFiles += 1;
    } else if (entry.name !== 'benchmarks.json') {
      configBytes += st.size;
      configFiles += 1;
    }
  }

  // Non-cache electron-profile data (Local Storage, Preferences, etc.) counts toward core config
  const profileTotal = await measurePath(profileDir, { maxDepth: 5 });
  const profileNonCacheBytes = Math.max(0, profileTotal.bytes - cacheBytes);
  const profileNonCacheFiles = Math.max(0, profileTotal.files - cacheFiles);
  configBytes += profileNonCacheBytes;
  configFiles += profileNonCacheFiles;

  const partBytes = partFiles.reduce((sum, item) => sum + item.size, 0);

  const items = [
    {
      id: 'cache',
      bytes: cacheBytes,
      files: cacheFiles,
      cleanable: true,
      color: '#466ea8',
    },
    {
      id: 'logs',
      bytes: logsM.bytes,
      files: logsM.files,
      cleanable: true,
      color: '#2a7b76',
    },
    {
      id: 'updates',
      bytes: updatesM.bytes,
      files: updatesM.files,
      cleanable: true,
      color: '#6d64a8',
    },
    {
      id: 'partFiles',
      bytes: partBytes,
      files: partFiles.length,
      cleanable: true,
      color: '#a86b3d',
    },
    {
      id: 'benchmarks',
      bytes: benchmarksM.bytes,
      files: benchmarksM.files,
      cleanable: true,
      color: '#a8586e',
    },
    {
      id: 'backups',
      bytes: backupBytes,
      files: backupFiles,
      cleanable: true,
      color: '#7c8a88',
    },
    {
      id: 'engines',
      bytes: enginesM.bytes,
      files: enginesM.files,
      cleanable: false,
      color: '#52796f',
    },
    {
      id: 'config',
      bytes: configBytes,
      files: configFiles,
      cleanable: false,
      color: '#94a3b8',
    },
  ];

  const totalBytes = items.reduce((sum, item) => sum + item.bytes, 0);
  const cleanableBytes = items.filter(item => item.cleanable).reduce((sum, item) => sum + item.bytes, 0);

  return {
    dataRoot,
    scannedAt: Date.now(),
    totalBytes,
    cleanableBytes,
    items,
    modelsSummary,
  };
}

async function removeDirectoryContents(dir) {
  let removed = 0;
  let freed = 0;
  let entries = [];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return { removed, freed };
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const measured = await measurePath(full, { maxDepth: 6 });
    try {
      await fs.rm(full, { recursive: true, force: true });
      removed += Math.max(1, measured.files);
      freed += measured.bytes;
    } catch {
      // Skip locked files gracefully (e.g. active Chromium cache lock)
    }
  }
  return { removed, freed };
}

async function cleanStorage({ dataRoot, modelDirectories = [], updateDownloadDir = '', targets = [], clearLogs }) {
  const validTargets = [...new Set((Array.isArray(targets) ? targets : []).filter(t => CLEANABLE_TARGETS.has(t)))];
  let removedCount = 0;
  let freedBytes = 0;
  const cleanedTargets = [];

  for (const target of validTargets) {
    if (target === 'logs') {
      const before = await measurePath(path.join(dataRoot, 'logs'), { maxDepth: 3 });
      if (typeof clearLogs === 'function') {
        await clearLogs();
      }
      const res = await removeDirectoryContents(path.join(dataRoot, 'logs'));
      const after = await measurePath(path.join(dataRoot, 'logs'), { maxDepth: 3 });
      const delta = Math.max(0, before.bytes - after.bytes);
      freedBytes += Math.max(delta, res.freed);
      removedCount += Math.max(before.files - after.files, res.removed, 0);
      cleanedTargets.push('logs');
    } else if (target === 'cache') {
      const profileDir = path.join(dataRoot, 'electron-profile');
      for (const sub of CACHE_SUBDIRS) {
        const res = await removeDirectoryContents(path.join(profileDir, sub));
        freedBytes += res.freed;
        removedCount += res.removed;
      }
      cleanedTargets.push('cache');
    } else if (target === 'updates') {
      const res = await removeDirectoryContents(updateDownloadDir || path.join(dataRoot, 'updates'));
      freedBytes += res.freed;
      removedCount += res.removed;
      cleanedTargets.push('updates');
    } else if (target === 'partFiles') {
      const parts = await listPartFiles(modelDirectories);
      for (const item of parts) {
        try {
          await fs.rm(item.path, { force: true });
          removedCount += 1;
          freedBytes += item.size;
        } catch {}
      }
      cleanedTargets.push('partFiles');
    } else if (target === 'benchmarks') {
      const file = path.join(dataRoot, 'benchmarks.json');
      const st = await statSafe(file);
      if (st && st.isFile()) {
        try {
          await fs.rm(file, { force: true });
          removedCount += 1;
          freedBytes += st.size;
        } catch {}
      }
      cleanedTargets.push('benchmarks');
    } else if (target === 'backups') {
      let entries = [];
      try {
        entries = await fs.readdir(dataRoot, { withFileTypes: true });
      } catch {}
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.backup')) continue;
        const full = path.join(dataRoot, entry.name);
        const st = await statSafe(full);
        if (st && st.isFile()) {
          try {
            await fs.rm(full, { force: true });
            removedCount += 1;
            freedBytes += st.size;
          } catch {}
        }
      }
      cleanedTargets.push('backups');
    }
  }

  return { cleanedTargets, removedCount, freedBytes };
}

module.exports = { inspectStorage, cleanStorage, CACHE_SUBDIRS, CLEANABLE_TARGETS };
