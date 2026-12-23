const { normalizePreset } = require('./config-store.cjs');
const baseName = (file) => (typeof file === 'string' && file ? file.split(/[\\/]/).pop() || file : '');

function sanitizePresetForShare(source) {
  const preset = normalizePreset(source);
  const loraPaths = (preset.loraPaths || []).map(baseName).filter(Boolean);
  const loraScales = Object.fromEntries(
    Object.entries(preset.loraScales || {}).map(([k, v]) => [baseName(k), v]).filter(([k]) => Boolean(k)),
  );
  return {
    ...preset,
    apiKey: '',
    modelsDir: '',
    modelPath: baseName(preset.modelPath),
    draftModelPath: baseName(preset.draftModelPath),
    mmprojPath: baseName(preset.mmprojPath),
    loraPaths,
    loraScales,
  };
}

function preparePresetExport(source, { sanitize = false } = {}) {
  const preset = sanitize ? sanitizePresetForShare(source) : normalizePreset(source);
  let name = preset.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[ .]+$/, '').slice(0, 100) || 'preset';
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = `_${name}`;
  return { filename: `${name}.json`, content: JSON.stringify(preset, null, 2) };
}
module.exports = { preparePresetExport, sanitizePresetForShare };
