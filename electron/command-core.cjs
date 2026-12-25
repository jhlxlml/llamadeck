const aliases = {
  '-m': '--model', '-md': '--model-draft', '--spec-draft-model': '--model-draft', '-c': '--ctx-size', '-ngl': '--gpu-layers', '--n-gpu-layers': '--gpu-layers', '-fa': '--flash-attn',
  '-ngld': '--gpu-layers-draft', '--n-gpu-layers-draft': '--gpu-layers-draft', '--spec-draft-ngl': '--gpu-layers-draft',
  '--draft-max': '--spec-draft-n-max', '--draft-n': '--spec-draft-n-max',
  '-ctk': '--cache-type-k', '-ctv': '--cache-type-v', '-b': '--batch-size',
  '-ub': '--ubatch-size', '-t': '--threads', '-tb': '--threads-batch',
  '-n': '--n-predict', '--predict': '--n-predict', '-np': '--parallel', '--temperature': '--temp', '-lm': '--load-mode', '-rea': '--reasoning', '-ot': '--override-tensor',
};

const managedFlags = new Set([
  '--model', '--models-dir', '--models-max', '--model-draft', '--spec-type', '--spec-draft-n-max', '--gpu-layers-draft', '--host', '--port', '--ctx-size', '--gpu-layers',
  '--parallel', '--temp', '--api-key', '--mmproj', '--lora', '--lora-scaled', '--flash-attn', '--cache-type-k',
  '--cache-type-v', '--batch-size', '--ubatch-size', '--threads', '--threads-batch', '--n-predict',
  '--top-k', '--top-p', '--min-p', '--dry-multiplier', '--load-mode', '--reasoning',
  '--reasoning-preserve', '--repeat-penalty',
]);

const structuredFlags = new Set([
  '--model', '--model-draft', '--spec-type', '--spec-draft-n-max', '--gpu-layers-draft', '--ctx-size', '--gpu-layers', '--parallel', '--temp',
  '--host', '--port', '--api-key', '--mmproj', '--lora',
]);

function inferSpeculativeType(filePath) {
  const name = String(filePath || '').toLowerCase();
  if (/(?:^|[-_.\\/])dflash[-_]?v?2(?:[-_.]|$)/.test(name)) return 'draft-dflash2';
  if (/(?:^|[-_.\\/])dflash(?:[-_.]|$)/.test(name)) return 'draft-dflash';
  if (/(?:^|[-_.\\/])dspark(?:[-_.]|$)/.test(name)) return 'draft-dspark';
  if (/(?:^|[-_.\\/])eagle\d*(?:[-_.]|$)/.test(name)) return 'draft-eagle3';
  if (/(?:^|[-_.\\/])mtp(?:[-_.]|$)/.test(name)) return 'draft-mtp';
  return 'draft-simple';
}

const passthroughFlags = new Set([
  '--flash-attn', '--cache-type-k', '--cache-type-v', '--batch-size', '--ubatch-size', '--threads',
  '--threads-batch', '--n-predict', '--top-k', '--top-p', '--min-p', '--dry-multiplier',
  '--load-mode', '--reasoning', '--repeat-penalty',
]);

function canonicalFlag(value) {
  const [flag] = String(value).trim().replace(/^--\s+/, '--').split('=', 1);
  return aliases[flag] || flag;
}

function normalizeOfficialArgs(source) {
  const normalized = {};
  for (const [rawFlag, item] of Object.entries(source || {})) {
    const flag = canonicalFlag(rawFlag);
    if (!/^--?[a-z][a-z0-9-]*$/i.test(flag)) continue;
    normalized[flag] = {
      enabled: item?.enabled === true,
      value: typeof item?.value === 'string' ? item.value : String(item?.value ?? ''),
      ...(typeof item?.takesValue === 'boolean' ? { takesValue: item.takesValue } : {}),
    };
  }
  return normalized;
}

function splitArguments(text) {
  const source = String(text || '').replace(/[\^`]\s*(\r?\n|$)/g, ' ').replace(/--\s+([a-z][a-z0-9-]*)/gi, '--$1');
  const tokens = []; let current = '', quoted = '', started = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (quoted === "'" && char === "'" && source[index + 1] === "'") { current += "'"; index++; }
      else if (quoted === '"' && char === '\\') {
        let count = 1; while (source[index + count] === '\\') count++;
        if (source[index + count] === '"') { current += '\\'.repeat(Math.floor(count / 2)); if (count % 2) current += '"'; else quoted = ''; index += count; }
        else { current += '\\'.repeat(count); index += count - 1; }
      } else if (char === quoted) quoted = ''; else current += char;
    } else if (char === '"' || char === "'") { quoted = char; started = true; }
    else if (/\s/.test(char)) { if (started) { tokens.push(current); current = ''; started = false; } }
    else { current += char; started = true; }
  }
  if (quoted) throw Error('命令中存在未闭合的引号。');
  if (started) tokens.push(current);
  return tokens.filter(token => token !== '^' && token !== '`');
}

function findConflictingArgument(text, activeFlags = managedFlags) {
  return splitArguments(text).find((value) => {
    const rawFlag = value.split('=', 1)[0];
    return activeFlags.has(canonicalFlag(rawFlag));
  });
}

function buildServerArguments(preset) {
  const officialArgs = normalizeOfficialArgs(preset.officialArgs);
  const args = [];
  const isRouter = preset.launchMode === 'router';
  if (isRouter) {
    if (preset.modelsDir) args.push('--models-dir', preset.modelsDir);
    if (Number.isInteger(Number(preset.modelsMax)) && Number(preset.modelsMax) > 0) {
      args.push('--models-max', String(Number(preset.modelsMax)));
    }
  } else if (preset.modelPath) {
    args.push('-m', preset.modelPath);
  }
  if (preset.serviceRole === 'embeddings' && !officialArgs['--embeddings']?.enabled) {
    args.push('--embeddings');
  } else if (preset.serviceRole === 'rerank' && !officialArgs['--reranking']?.enabled) {
    args.push('--reranking');
  }
  for (const [flag, value] of [
    ['--ctx-size', preset.contextSize],
    ['--gpu-layers', preset.gpuLayers],
    ['--parallel', preset.parallel],
    ['--temp', preset.temperature],
  ]) {
    if (['--parallel', '--temp'].includes(flag) && officialArgs[flag]?.enabled !== true) continue;
    args.push(flag, String(value));
  }

  if (!isRouter) {
    if (preset.draftModelPath) {
      args.push('--model-draft', preset.draftModelPath, '--spec-type', preset.speculativeType || inferSpeculativeType(preset.draftModelPath));
      if (Number.isInteger(Number(preset.draftMax)) && Number(preset.draftMax) > 0) {
        args.push('--spec-draft-n-max', String(Number(preset.draftMax)));
      }
      if (preset.draftGpuLayers !== undefined && preset.draftGpuLayers !== null && preset.draftGpuLayers !== '' && Number.isInteger(Number(preset.draftGpuLayers))) {
        args.push('--gpu-layers-draft', String(Number(preset.draftGpuLayers)));
      }
    }
    if (preset.mmprojPath) args.push('--mmproj', preset.mmprojPath);
    const loraScales = preset.loraScales || {};
    for (const lora of preset.loraPaths || []) {
      const scale = Number(loraScales[lora]);
      if (Number.isFinite(scale) && scale !== 1) args.push('--lora-scaled', lora, String(scale));
      else args.push('--lora', lora);
    }
  }

  for (const flag of ['--ctx-size', '--gpu-layers', '--parallel', '--temp']) {
    if (officialArgs[flag]?.enabled === false) {
      const index = args.indexOf(flag);
      if (index >= 0) args.splice(index, 2);
    }
  }

  for (const [flag, option] of Object.entries(officialArgs)) {
    if (!option.enabled) continue;
    if (flag === '--reasoning-preserve') {
      args.push(option.value === 'off' ? '--no-reasoning-preserve' : '--reasoning-preserve');
      continue;
    }
    if (['--ctx-size', '--gpu-layers', '--temp', '--parallel'].includes(flag)) {
      // Structured fields own the value; officialArgs controls enabled state.
      continue;
    }
    if (managedFlags.has(flag) && !passthroughFlags.has(flag)) {
      throw Error(`${flag} 已由启动配置控制。`);
    }
    args.push(flag);
    if (option.takesValue !== false && option.value.trim()) args.push(option.value.trim());
  }

  if (preset.apiKey) args.push('--api-key', preset.apiKey);
  if (preset.extraArgs) args.push(...splitArguments(preset.extraArgs));
  args.push('--host', preset.host, '--port', String(preset.port));
  return args;
}

function quoteForShell(value, shell) {
  const text = String(value);
  if (!/[\s"'`^&|<>]/.test(text)) return text;
  if (shell === 'powershell') return `'${text.replaceAll("'", "''")}'`;
  return `"${text.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
}

function formatCommand(executable, args, shell = 'cmd') {
  const command = [executable, ...args].map((value) => quoteForShell(value, shell));
  const exe = shell === 'powershell' && command[0].startsWith("'") ? `& ${command[0]}` : command[0];
  const continuation = shell === 'powershell' ? ' `\n  ' : ' ^\n  ';
  const entries = [];
  for (let index = 1; index < command.length; index += 1) {
    const current = command[index];
    const next = command[index + 1];
    const nextIsNegativeNumber = Boolean(next && /^-\d/.test(next));
    const nextIsFlag = Boolean(next && /^--?[a-z]/i.test(next));
    if (next && !nextIsFlag || nextIsNegativeNumber) {
      entries.push(`${current} ${next}`);
      index += 1;
    } else entries.push(current);
  }
  return [exe, ...entries].join(continuation);
}

module.exports = {
  buildServerArguments,
  canonicalFlag,
  findConflictingArgument,
  formatCommand,
  inferSpeculativeType,
  managedFlags,
  normalizeOfficialArgs,
  splitArguments,
};
