import type { Preset } from './types';

const aliases: Record<string, string> = {
  '-m': '--model', '-md': '--model-draft', '-c': '--ctx-size', '-ngl': '--gpu-layers', '--n-gpu-layers': '--gpu-layers', '-fa': '--flash-attn',
  '-ctk': '--cache-type-k', '-ctv': '--cache-type-v', '-b': '--batch-size',
  '-ub': '--ubatch-size', '-t': '--threads', '-tb': '--threads-batch',
  '-n': '--n-predict', '--predict': '--n-predict', '-np': '--parallel', '--temperature': '--temp', '-lm': '--load-mode', '-rea': '--reasoning',
};

const managedFlags = new Set([
  '--model', '--model-draft', '--spec-type', '--host', '--port', '--ctx-size', '--gpu-layers',
  '--parallel', '--temp', '--api-key', '--mmproj', '--lora', '--flash-attn', '--cache-type-k',
  '--cache-type-v', '--batch-size', '--ubatch-size', '--threads', '--threads-batch', '--n-predict',
  '--top-k', '--top-p', '--min-p', '--dry-multiplier', '--load-mode', '--reasoning',
  '--reasoning-preserve', '--repeat-penalty',
]);

const passthroughFlags = new Set([
  '--flash-attn', '--cache-type-k', '--cache-type-v', '--batch-size', '--ubatch-size', '--threads',
  '--threads-batch', '--n-predict', '--top-k', '--top-p', '--min-p', '--dry-multiplier',
  '--load-mode', '--reasoning', '--repeat-penalty',
]);

export function canonicalFlag(value: string) {
  const [flag] = String(value).trim().replace(/^--\s+/, '--').split('=', 1);
  return aliases[flag] || flag;
}

function splitArguments(text: string) {
  return tokenize(String(text || ''));
}

function quoteForShell(value: string, shell: 'cmd' | 'powershell') {
  if (!/[\s"'`^&|<>]/.test(value)) return value;
  if (shell === 'powershell') return `'${value.replaceAll("'", "''")}'`;
  return `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
}

function formatCommand(executable: string, args: string[], shell: 'cmd' | 'powershell') {
  const command = [executable, ...args].map((value) => quoteForShell(value, shell));
  const exe = shell === 'powershell' && command[0].startsWith("'") ? `& ${command[0]}` : command[0];
  const continuation = shell === 'powershell' ? ' `\n  ' : ' ^\n  ';
  const entries: string[] = [];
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

function buildServerArguments(preset: Preset) {
  const officialArgs = normalizeOfficialArgs(preset.officialArgs);
  const args: string[] = [];
  if (preset.modelPath) args.push('-m', preset.modelPath);
  for (const [flag, value] of [
    ['--ctx-size', preset.contextSize], ['--gpu-layers', preset.gpuLayers],
    ['--parallel', preset.parallel], ['--temp', preset.temperature],
  ] as [string, number][]) {
    if (['--parallel', '--temp'].includes(flag) && officialArgs[flag]?.enabled !== true) continue;
    args.push(flag, String(value));
  }
  if (preset.draftModelPath) args.push('--model-draft', preset.draftModelPath, '--spec-type', preset.speculativeType || '');
  if (preset.mmprojPath) args.push('--mmproj', preset.mmprojPath);
  for (const lora of preset.loraPaths || []) args.push('--lora', lora);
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
      // The form fields are the single source of truth; officialArgs stores the toggle only.
      continue;
    }
    if (managedFlags.has(flag) && !passthroughFlags.has(flag)) throw Error(`${flag} 已由启动配置控制。`);
    args.push(flag);
    if (option.takesValue !== false && option.value.trim()) args.push(option.value.trim());
  }
  if (preset.apiKey) args.push('--api-key', preset.apiKey);
  if (preset.extraArgs) args.push(...splitArguments(preset.extraArgs));
  args.push('--host', preset.host, '--port', String(preset.port));
  return args;
}

export function tokenize(text: string) {
  const source = text.replace(/[\^`]\s*(\r?\n|$)/g, ' ').replace(/--\s+([a-z][a-z0-9-]*)/gi, '--$1');
  const tokens: string[] = [];
  let current = '';
  let quoted = '';
  let started = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (quoted === "'" && char === "'" && source[index + 1] === "'") { current += "'"; index++; }
      else if (quoted === '"' && char === '\\') {
        let count = 1;
        while (source[index + count] === '\\') count++;
        if (source[index + count] === '"') {
          current += '\\'.repeat(Math.floor(count / 2));
          if (count % 2) current += '"'; else quoted = '';
          index += count;
        } else { current += '\\'.repeat(count); index += count - 1; }
      }
      else if (char === quoted) quoted = '';
      else current += char;
    } else if (char === '"' || char === "'") { quoted = char; started = true; }
    else if (/\s/.test(char)) { if (started) { tokens.push(current); current = ''; started = false; } }
    else { current += char; started = true; }
  }
  if (quoted) throw new Error('命令中存在未闭合的引号。');
  if (started) tokens.push(current);
  return tokens.filter((token) => token !== '^' && token !== '`');
}

export function normalizeOfficialArgs(source: Preset['officialArgs']) {
  const normalized: NonNullable<Preset['officialArgs']> = {};
  for (const [rawFlag, item] of Object.entries(source || {})) {
    const flag = canonicalFlag(rawFlag);
    if (!/^--?[a-z][a-z0-9-]*$/i.test(flag)) continue;
    normalized[flag] = { enabled: item?.enabled === true, value: typeof item?.value === 'string' ? item.value : String(item?.value ?? ''), ...(typeof item?.takesValue === 'boolean' ? { takesValue: item.takesValue } : {}) };
  }
  return normalized;
}

export function commandFor(preset: Preset, shell: 'cmd' | 'powershell' = 'cmd', executable = 'llama-server.exe') {
  return formatCommand(executable, buildServerArguments(preset), shell);
}

export function applyCommand(text: string, preset: Preset) {
  const tokens = tokenize(text);
  if (tokens[0] === '&') tokens.shift();
  const officialArgs: Preset['officialArgs'] = {};
  for (const flag of ['--ctx-size', '--gpu-layers', '--parallel', '--temp']) officialArgs[flag] = { enabled: false, value: '' };
  const next: Preset = { ...preset, modelPath: '', draftModelPath: '', speculativeType: 'none', host: '127.0.0.1', port: 8080, mmprojPath: '', loraPaths: [], apiKey: '', extraArgs: '', officialArgs };
  for (let index = 0; index < tokens.length; index += 1) {
    let token = tokens[index];
    if (index === 0 && /(?:llama-server|server)\.exe$/i.test(token)) continue;
    let value = '';
    if (token.includes('=')) [token, value] = token.split(/=(.*)/s);
    const flag = canonicalFlag(token);
    if (flag === '--no-reasoning-preserve') { officialArgs['--reasoning-preserve'] = { enabled: true, value: 'off' }; continue; }
    if (!/^--?[a-z][a-z0-9-]*$/i.test(flag)) throw new Error(`无法识别命令内容：${token}`);
    const candidate = tokens[index + 1];
    if (!value && candidate && !/^--?[a-z]/i.test(candidate)) value = tokens[++index];
    if (flag === '--model') next.modelPath = value;
    else if (flag === '--model-draft') next.draftModelPath = value;
    else if (flag === '--spec-type') next.speculativeType = value as Preset['speculativeType'];
    else if (flag === '--host') next.host = value || next.host;
    else if (flag === '--port') { if (!value || !Number.isInteger(Number(value))) throw Error('端口需要整数值'); next.port = Number(value); }
    else if (flag === '--api-key') next.apiKey = value;
    else if (flag === '--mmproj') next.mmprojPath = value;
    else if (flag === '--lora' && value) next.loraPaths.push(value);
    else if (['--ctx-size', '--gpu-layers', '--parallel', '--temp'].includes(flag)) {
      if (!value || !Number.isFinite(Number(value))) throw Error(`${flag} 需要有效数值`);
      const field = ({ '--ctx-size': 'contextSize', '--gpu-layers': 'gpuLayers', '--parallel': 'parallel', '--temp': 'temperature' } as const)[flag as '--ctx-size'];
      next[field] = Number(value); officialArgs[flag] = { enabled: true, value };
    }
    else officialArgs[flag] = { enabled: true, value };
  }
  return next;
}
