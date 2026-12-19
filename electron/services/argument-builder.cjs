const { buildServerArguments, findConflictingArgument, normalizeOfficialArgs, canonicalFlag } = require('../command-core.cjs');
const { validateArguments } = require('./parameter-validation.cjs');

function buildServerArgs(p, { fs, definitions }) {
  const isRouter = p.launchMode === 'router';
  if (isRouter) {
    if (!p.modelsDir) throw Error('Select a models directory for Router mode.');
    if (!fs.existsSync(p.modelsDir)) throw Error(`Models directory was not found: ${p.modelsDir}`);
  } else {
    if (!p.modelPath) throw Error('Select a main GGUF model first.');
    if (!fs.existsSync(p.modelPath)) throw Error(`Model file was not found: ${p.modelPath}`);
    if (p.mmprojPath && !fs.existsSync(p.mmprojPath)) throw Error(`mmproj file was not found: ${p.mmprojPath}`);
    if ((p.loraPaths || []).some((file) => !fs.existsSync(file))) throw Error('One or more LoRA files were not found.');
    if (p.modelPath.toLowerCase().includes('dspark') && !p.draftModelPath) throw Error('DSpark is a draft model. Select a base model as Main and DSpark as Draft.');
    if (/(?:^|[-_.\\/])dflash\d*(?:[-_.]|$)/i.test(p.modelPath) && !p.draftModelPath) throw Error('DFlash is a speculative draft model. Select a base model as Main and the DFlash model as Draft.');
    if (p.draftModelPath && (!p.speculativeType || p.speculativeType === 'none')) throw Error('Choose a speculative type for the draft model.');
    if (p.draftModelPath && !fs.existsSync(p.draftModelPath)) throw Error(`Draft model was not found: ${p.draftModelPath}`);
  }
  if (!Number.isInteger(Number(p.port)) || Number(p.port) < 1 || Number(p.port) > 65535) throw Error('Port must be an integer between 1 and 65535.');
  if (p.host !== '127.0.0.1' && !p.apiKey?.trim()) throw Error('An API key is required for LAN mode.');
  const activeFlags = new Set(buildServerArguments({ ...p, extraArgs: '' }).filter(value => /^--?[a-z]/i.test(value)).map(canonicalFlag));
  const conflict = findConflictingArgument(p.extraArgs, activeFlags);
  if (conflict) throw Error(`Raw parameter conflicts with a form field: ${conflict}`);
  const officialArgs = normalizeOfficialArgs(p.officialArgs);
  for (const definition of definitions || []) {
    for (const alias of [definition.flag, ...(definition.aliases || [])]) {
      const flag = canonicalFlag(alias);
      if (officialArgs[flag]) {
        const option = officialArgs[flag];
        if (option.enabled && !definition.takesValue && flag !== '--reasoning-preserve' && option.value.trim() && !['enabled', 'disabled'].includes(option.value.trim())) throw Error(`${flag} 是无需参数值的开关`);
        officialArgs[flag] = { ...option, takesValue: definition.takesValue };
      }
    }
  }
  return validateArguments(buildServerArguments({ ...p, officialArgs }), definitions);
}

module.exports = { buildServerArgs };
