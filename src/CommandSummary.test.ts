import { describe, expect, it } from 'vitest';
import { applyCommand, commandFor } from './command-model';
import type { Preset } from './types';
import backendCore from '../electron/command-core.cjs';

const preset: Preset = {
  id: 'test',
  name: 'Test',
  engineId: 'engine',
  modelPath: 'D:\\AI Models\\model.gguf',
  loraPaths: [],
  host: '127.0.0.1',
  port: 8080,
  apiKey: '',
  contextSize: 4096,
  gpuLayers: -1,
  parallel: 1,
  temperature: 0.8,
  extraArgs: '',
  officialArgs: {},
};

describe('command summary', () => {
  it('matches backend launch arguments in both command formats', () => {
    const variants: Preset[] = [preset, { ...preset, contextSize: 8192, gpuLayers: 999, temperature: 0.6, draftModelPath: 'D:\\Models\\draft.gguf', speculativeType: 'draft-simple', mmprojPath: 'D:\\Models\\mmproj.gguf', loraPaths: ['D:\\Models\\lora.gguf'], officialArgs: { '--temp': { enabled: true, value: '0.9' }, '--flash-attn': { enabled: true, value: 'on' }, '--metrics': { enabled: true, value: 'disabled', takesValue: false } } }, { ...preset, officialArgs: { '--gpu-layers': { enabled: false, value: '-1' } }, extraArgs: '--chat-template "custom template" --reasoning-budget -1' }];
    for (const value of variants) for (const shell of ['cmd', 'powershell'] as const) {
      expect(commandFor(value, shell)).toBe(backendCore.formatCommand('llama-server.exe', backendCore.buildServerArguments(value), shell));
    }
  });
  it('keeps every parameter and value on the same line', () => {
    const command = commandFor(preset);
    expect(command).toContain('-m "D:\\AI Models\\model.gguf" ^\n');
    expect(command).toContain('--gpu-layers -1 ^\n');
    expect(command).toContain('--port 8080');
  });

  it('applies pasted Windows multiline commands to the actual preset', () => {
    const command = 'llama-server.exe ^\n  -m "D:\\Models\\Qwen.gguf" ^\n  -c 8192 ^\n  -ngl -1 ^\n  --host 0.0.0.0 ^\n  --port 9090';
    const result = applyCommand(command, preset);
    expect(result.modelPath).toBe('D:\\Models\\Qwen.gguf');
    expect(result.contextSize).toBe(8192);
    expect(result.gpuLayers).toBe(-1);
    expect(result.host).toBe('0.0.0.0');
    expect(result.port).toBe(9090);
  });

  it('includes enabled official options and omits disabled ones', () => {
    const command = commandFor({
      ...preset,
      officialArgs: {
        '--flash-attn': { enabled: true, value: 'on' },
        '--top-p': { enabled: true, value: '0.9' },
        '--min-p': { enabled: false, value: '0.05' },
      },
    });
    expect(command).toContain('--flash-attn on');
    expect(command).toContain('--top-p 0.9');
    expect(command).not.toContain('--min-p');
  });

  it('keeps common parallel and temperature values in the generated command', () => {
    const command = commandFor({
      ...preset,
      parallel: 2,
      temperature: 0.6,
      officialArgs: {
        '--parallel': { enabled: true, value: '3' },
        '--temp': { enabled: true, value: '0.4' },
      },
    });
    expect(command).toContain('--parallel 2');
    expect(command).toContain('--temp 0.6');
  });

  it('canonicalizes flash attention aliases and ignores command continuation carets', () => {
    const result = applyCommand('llama-server.exe ^\n  --flash-attn on ^\n  --host 127.0.0.1', preset);
    expect(result.officialArgs['--flash-attn']).toEqual({ enabled: true, value: 'on' });
    expect(result.extraArgs).toBe('');
    expect(commandFor({ ...result, officialArgs: { '-fa': { enabled: true, value: 'on' } } })).toContain('--flash-attn on');
  });

  it('keeps values for all long options, including load mode auto', () => {
    const result = applyCommand('llama-server.exe ^\n  --load-mode auto ^\n  --reasoning on ^\n  --repeat-penalty 1.1', preset);
    expect(result.officialArgs['--load-mode']).toEqual({ enabled: true, value: 'auto' });
    expect(result.officialArgs['--reasoning']).toEqual({ enabled: true, value: 'on' });
    expect(result.officialArgs['--repeat-penalty']).toEqual({ enabled: true, value: '1.1' });
    expect(commandFor(result)).toContain('--load-mode auto');
    const spaced = applyCommand('llama-server.exe ^\n  -- load-mode auto', preset);
    expect(spaced.officialArgs['--load-mode']).toEqual({ enabled: true, value: 'auto' });
  });

  it('removes legacy malformed standalone dash parameters', () => {
    const dirty = { ...preset, officialArgs: { '--': { enabled: true, value: 'load-mode' }, '--load-mode': { enabled: true, value: 'auto' } } };
    const command = commandFor(dirty);
    expect(command.match(/--load-mode/g)).toHaveLength(1);
    expect(command).toContain('--load-mode auto');
    expect(command).not.toContain('-- load-mode');
    const applied = applyCommand(command, dirty);
    expect(applied.officialArgs['--']).toBeUndefined();
  });

  it('supports quoted executable paths, single-quoted values, and equals syntax', () => {
    const result = applyCommand('"D:\\llama cpp\\llama-server.exe" ^\n  -m \'D:\\Models\\Qwen 3.gguf\' ^\n  --load-mode=auto', preset);
    expect(result.modelPath).toBe('D:\\Models\\Qwen 3.gguf');
    expect(result.officialArgs['--load-mode']).toEqual({ enabled: true, value: 'auto' });
  });

  it('rejects malformed command text without changing the preset', () => {
    expect(() => applyCommand('llama-server.exe --load-mode "auto', preset)).toThrow(/未闭合/);
    expect(() => applyCommand('llama-server.exe arbitrary-text', preset)).toThrow(/无法识别/);
  });

  it('replaces omitted options rather than leaving stale values enabled', () => {
    const original = { ...preset, draftModelPath: 'old.gguf', officialArgs: { '--top-p': { enabled: true, value: '0.9' } } };
    const next = applyCommand('llama-server.exe -m new.gguf', original);
    expect(next.officialArgs['--top-p']).toBeUndefined();
    expect(next.draftModelPath).toBe('');
    expect(commandFor(next)).not.toContain('--ctx-size');
  });

  it('uses edited form values after pasting a command', () => {
    const next = applyCommand('llama-server.exe -m base.gguf -c 8192', preset);
    expect(commandFor({ ...next, contextSize: 2048 })).toContain('--ctx-size 2048');
  });

  it('omits parallel and temperature unless their official switches are on', () => {
    const command = commandFor(preset);
    expect(command).not.toContain('--parallel'); expect(command).not.toContain('--temp');
  });

  it('maps draft model flags without creating conflicting official options', () => {
    const next = applyCommand('llama-server.exe -m base.gguf --model-draft draft.gguf --spec-type draft-simple', preset);
    expect(next.draftModelPath).toBe('draft.gguf');
    expect(next.speculativeType).toBe('draft-simple');
    expect(commandFor(next)).toContain('--model-draft draft.gguf');
  });

  it('round trips PowerShell quoting and aliases', () => {
    const source = { ...preset, apiKey: "it's-secret", officialArgs: { '--chat-template-kwargs': { enabled: true, value: '{"key":"value"}' } } };
    const result = applyCommand(commandFor(source, 'powershell', 'D:\\llama cpp\\llama-server.exe'), preset);
    expect(result.modelPath).toBe(source.modelPath);
    expect(result.apiKey).toBe(source.apiKey);
    expect(result.officialArgs['--chat-template-kwargs'].value).toBe('{"key":"value"}');
    expect(applyCommand('llama-server.exe -np -1 --temperature 0.5', preset).parallel).toBe(-1);
  });

  it('rejects missing numeric values instead of converting them to zero', () => {
    expect(() => applyCommand('llama-server.exe -c --host 127.0.0.1', preset)).toThrow(/有效数值/);
  });
});
