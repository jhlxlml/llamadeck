const { normalizePreset } = require('./config-store.cjs');
function preparePresetExport(source) {
  const preset = normalizePreset(source);
  let name = preset.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[ .]+$/, '').slice(0, 100) || 'preset';
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = `_${name}`;
  return { filename: `${name}.json`, content: JSON.stringify(preset, null, 2) };
}
module.exports = { preparePresetExport };
