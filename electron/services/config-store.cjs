const fs = require('fs');
const path = require('path');
const { normalizeOfficialArgs } = require('../command-core.cjs');
function object(value, label) { if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(`${label}必须是 JSON 对象`); return value; }
const strings = value => Array.isArray(value) ? [...new Set(value.filter(item => typeof item === 'string' && item.trim()))] : [];
const text = (value, fallback = '') => typeof value === 'string' ? value : fallback;
function normalizeSettings(value) {
  const source = object(value, '设置');
  return {
    schemaVersion: 1, language: source.language === 'en' ? 'en' : 'zh-CN', themeColor: ['violet', 'blue', 'teal', 'rose', 'amber'].includes(source.themeColor) ? source.themeColor : 'teal',
    activeEngineId: text(source.activeEngineId),
    minimizeToTray: source.minimizeToTray === true,
    autoRestartOnCrash: source.autoRestartOnCrash === true,
    desktopNotifications: source.desktopNotifications !== false,
    gpuTempAlertC: Number.isInteger(Number(source.gpuTempAlertC)) && Number(source.gpuTempAlertC) >= 0 && Number(source.gpuTempAlertC) <= 110 ? Number(source.gpuTempAlertC) : 85,
    autoStartPresetId: text(source.autoStartPresetId),
    engineDownloadDir: text(source.engineDownloadDir),
    modelDownloadDir: text(source.modelDownloadDir),
    updateDownloadDir: text(source.updateDownloadDir),
    modelMeta: source.modelMeta && typeof source.modelMeta === 'object' && !Array.isArray(source.modelMeta)
      ? Object.fromEntries(
          Object.entries(source.modelMeta)
            .filter(([k, v]) => typeof k === 'string' && v && typeof v === 'object')
            .map(([k, v]) => [k, { tags: strings(v.tags).slice(0, 8), note: text(v.note).slice(0, 200) }]),
        )
      : {},
    modelDirectories: strings(source.modelDirectories), favorites: strings(source.favorites), recentModels: strings(source.recentModels).slice(0, 12),
    engines: (Array.isArray(source.engines) ? source.engines : []).filter(item => item && typeof item.path === 'string' && typeof item.id === 'string').map(item => ({ id: item.id, path: item.path, name: text(item.name, path.basename(item.path)), executablePath: text(item.executablePath), version: text(item.version), kind: ['cpu', 'cuda', 'vulkan', 'rocm', 'sycl', 'opencl', 'unknown'].includes(item.kind) ? item.kind : 'unknown', valid: item.valid === true, message: text(item.message) })),
  };
}
function normalizePreset(value) {
  const source = object(value, '预设');
  if (typeof source.id !== 'string' || !source.id) throw Error('预设缺少有效 id');
  const officialArgs = normalizeOfficialArgs(source.officialArgs);
  const result = {
    id: source.id,
    name: text(source.name, '未命名配置'),
    ...(source.pinned === true ? { pinned: true } : {}),
    launchMode: source.launchMode === 'router' ? 'router' : 'single',
    ...(source.serviceRole === 'embeddings' || source.serviceRole === 'rerank' ? { serviceRole: source.serviceRole } : {}),
    modelsDir: text(source.modelsDir),
    modelsMax: Number.isInteger(Number(source.modelsMax)) && Number(source.modelsMax) > 0 ? Number(source.modelsMax) : 2,
    modelPath: text(source.modelPath),
    draftModelPath: text(source.draftModelPath),
    speculativeType: text(source.speculativeType, 'none'),
    ...(Number.isInteger(Number(source.draftMax)) && Number(source.draftMax) > 0 ? { draftMax: Number(source.draftMax) } : {}),
    ...(source.draftGpuLayers !== undefined && source.draftGpuLayers !== null && source.draftGpuLayers !== '' && Number.isInteger(Number(source.draftGpuLayers)) ? { draftGpuLayers: Number(source.draftGpuLayers) } : {}),
    mmprojPath: text(source.mmprojPath),
    loraPaths: strings(source.loraPaths),
    loraScales: source.loraScales && typeof source.loraScales === 'object' && !Array.isArray(source.loraScales)
      ? Object.fromEntries(Object.entries(source.loraScales).filter(([k, v]) => typeof k === 'string' && Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)]))
      : {},
    host: text(source.host, '127.0.0.1'),
    apiKey: text(source.apiKey),
    extraArgs: text(source.extraArgs),
    officialArgs,
  };
  for (const [field, fallback, flag] of [['port', 8080], ['contextSize', 4096, '--ctx-size'], ['gpuLayers', -1, '--gpu-layers'], ['parallel', 1, '--parallel'], ['temperature', .8, '--temp']]) {
    if (source[field] === null) throw Error(`预设 ${field} 不是有效数值`);
    if (flag && officialArgs[flag]?.enabled && (!officialArgs[flag].value.trim() || !Number.isFinite(Number(officialArgs[flag].value)))) throw Error(`${flag} 需要有效数值`);
    const candidate = source[field] ?? (flag && officialArgs[flag]?.value) ?? fallback;
    if (candidate === '' || !Number.isFinite(Number(candidate))) throw Error(`预设 ${field} 不是有效数值`);
    result[field] = Number(candidate);
    if (flag && officialArgs[flag]) officialArgs[flag].value = String(result[field]);
  }
  return result;
}
function normalizePresets(value) {
  if (!Array.isArray(value)) throw Error('预设列表必须是数组');
  const ids = new Set();
  return value.map(normalizePreset).filter(item => { if (ids.has(item.id)) return false; ids.add(item.id); return true; });
}
function portableRoot({ packaged, executable, appPath, env = process.env }) {
  return path.join(packaged ? env.PORTABLE_EXECUTABLE_DIR || (env.PORTABLE_EXECUTABLE_FILE ? path.dirname(env.PORTABLE_EXECUTABLE_FILE) : path.dirname(executable)) : appPath, 'LlamaDeck-data');
}
function createConfigStore(directory) {
  const ensure = () => { fs.mkdirSync(directory, { recursive: true }); return directory; };
  const validate = (name, value) => name === 'settings.json' ? normalizeSettings(value) : name === 'presets.json' ? normalizePresets(value) : value;
  function read(name, fallback) {
    const file = path.join(ensure(), name);
    if (!fs.existsSync(file)) return validate(name, fallback);
    try { return validate(name, JSON.parse(fs.readFileSync(file, 'utf8'))); }
    catch (primaryError) { try { return validate(name, JSON.parse(fs.readFileSync(`${file}.backup`, 'utf8'))); } catch { throw Error(`${name} 无法读取，原文件和备份均未修改。请导入有效配置或恢复默认设置。原因：${primaryError.message}`); } }
  }
  function write(name, value, { backup = true } = {}) {
    const normalized = validate(name, value), file = path.join(ensure(), name);
    // Never replace a valid backup with a corrupt primary file.
    if (backup && fs.existsSync(file)) {
      let valid = false;
      try { validate(name, JSON.parse(fs.readFileSync(file, 'utf8'))); valid = true; } catch {}
      if (valid) fs.copyFileSync(file, `${file}.backup`);
    }
    const temp = `${file}.tmp`, fd = fs.openSync(temp, 'w');
    try { fs.writeFileSync(fd, JSON.stringify(normalized, null, 2)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(temp, file); return normalized;
  }
  function restore(name) { const value = validate(name, JSON.parse(fs.readFileSync(path.join(ensure(), `${name}.backup`), 'utf8'))); return write(name, value, { backup: false }); }
  return { read, write, restore, ensure };
}
module.exports = { normalizeSettings, normalizePreset, normalizePresets, portableRoot, createConfigStore };
