import commandCore from '../electron/command-core.cjs';
import type { Preset } from './types';

export const canonicalFlag = commandCore.canonicalFlag;
export const inferSpeculativeType = commandCore.inferSpeculativeType as (filePath: string) => NonNullable<Preset['speculativeType']>;
export const tokenize = commandCore.splitArguments;
export const normalizeOfficialArgs = (source: Preset['officialArgs']): Preset['officialArgs'] =>
  commandCore.normalizeOfficialArgs(source);

export function commandFor(preset: Preset, shell: 'cmd' | 'powershell' = 'cmd', executable = 'llama-server.exe') {
  return commandCore.formatCommand(executable, commandCore.buildServerArguments(preset), shell);
}

export function applyCommand(text: string, preset: Preset) {
  const tokens = tokenize(text);
  if (tokens[0] === '&') tokens.shift();
  const officialArgs: Preset['officialArgs'] = {};
  for (const flag of ['--ctx-size', '--gpu-layers', '--parallel', '--temp']) {
    officialArgs[flag] = { enabled: false, value: '' };
  }
  const next: Preset = {
    ...preset,
    launchMode: 'single',
    modelsDir: '',
    modelsMax: 2,
    modelPath: '',
    draftModelPath: '',
    speculativeType: 'none',
    draftMax: undefined,
    draftGpuLayers: undefined,
    host: '127.0.0.1',
    port: 8080,
    mmprojPath: '',
    loraPaths: [],
    loraScales: {},
    apiKey: '',
    extraArgs: '',
    officialArgs,
  };
  for (let index = 0; index < tokens.length; index += 1) {
    let token = tokens[index];
    if (index === 0 && /(?:llama-server|server)\.exe$/i.test(token)) continue;
    let value = '';
    if (token.includes('=')) [token, value] = token.split(/=(.*)/s);
    const flag = canonicalFlag(token);
    if (flag === '--no-reasoning-preserve') {
      officialArgs['--reasoning-preserve'] = { enabled: true, value: 'off' };
      continue;
    }
    if (!/^--?[a-z][a-z0-9-]*$/i.test(flag)) throw new Error(`无法识别命令内容：${token}`);
    const candidate = tokens[index + 1];
    if (!value && candidate && !/^--?[a-z]/i.test(candidate)) value = tokens[++index];
    if (flag === '--model') next.modelPath = value;
    else if (flag === '--models-dir') {
      next.launchMode = 'router';
      next.modelsDir = value;
    } else if (flag === '--models-max') {
      if (!value || !Number.isInteger(Number(value)) || Number(value) < 1) throw Error('--models-max 需要正整数');
      next.modelsMax = Number(value);
    } else if (flag === '--model-draft') {
      next.draftModelPath = value;
      if (!next.speculativeType || next.speculativeType === 'none') {
        next.speculativeType = inferSpeculativeType(value);
      }
    } else if (flag === '--spec-type') next.speculativeType = value as Preset['speculativeType'];
    else if (flag === '--spec-draft-n-max') {
      if (!value || !Number.isInteger(Number(value)) || Number(value) < 1) throw Error('--spec-draft-n-max 需要正整数');
      next.draftMax = Number(value);
    } else if (flag === '--gpu-layers-draft') {
      if (!value || !Number.isInteger(Number(value))) throw Error('--gpu-layers-draft 需要整数值');
      next.draftGpuLayers = Number(value);
    } else if (flag === '--host') next.host = value || next.host;
    else if (flag === '--port') {
      if (!value || !Number.isInteger(Number(value))) throw Error('端口需要整数值');
      next.port = Number(value);
    } else if (flag === '--api-key') next.apiKey = value;
    else if (flag === '--mmproj') next.mmprojPath = value;
    else if (flag === '--lora' && value) next.loraPaths.push(value);
    else if (flag === '--lora-scaled' && value) {
      const scaleToken = tokens[index + 1];
      if (!scaleToken || !Number.isFinite(Number(scaleToken))) throw Error('--lora-scaled 需要缩放系数');
      index += 1;
      next.loraPaths.push(value);
      next.loraScales = { ...(next.loraScales || {}), [value]: Number(scaleToken) };
    }
    else if (['--ctx-size', '--gpu-layers', '--parallel', '--temp'].includes(flag)) {
      if (!value || !Number.isFinite(Number(value))) throw Error(`${flag} 需要有效数值`);
      const field = (
        {
          '--ctx-size': 'contextSize',
          '--gpu-layers': 'gpuLayers',
          '--parallel': 'parallel',
          '--temp': 'temperature',
        } as const
      )[flag as '--ctx-size'];
      next[field] = Number(value);
      officialArgs[flag] = { enabled: true, value };
    } else {
      officialArgs[flag] = { enabled: true, value };
    }
  }
  return next;
}
