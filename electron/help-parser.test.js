import { describe, expect, it } from 'vitest';
import parser from './help-parser.cjs';

describe('llama help parser', () => {
  it('detects booleans, enums and numeric values', () => {
    const options = parser.parseHelp('  -fa, --flash-attn [on|off]  enable flash attention (default: auto)\n  -c, --ctx-size N  context size >= 1\n  --jinja  enable jinja');
    expect(options.find(item => item.flag === '--flash-attn')).toMatchObject({ type: 'enum', takesValue: true });
    expect(options.find(item => item.flag === '--ctx-size')).toMatchObject({ type: 'number', takesValue: true });
    expect(options.find(item => item.flag === '--jinja')).toMatchObject({ type: 'boolean', takesValue: false });
  });

  it('reads a value hint after a long-option alias list', () => {
    const options = parser.parseHelp('  --temp, --temperature N                 temperature (default: 0.80)\n  --predict, --n-predict N                  number of tokens\n  -np, --parallel N                        number of server slots (default: -1)');
    expect(options.find(item => item.flag === '--temp')).toMatchObject({ takesValue: true, type: 'number', valueHint: 'N' });
    expect(options.find(item => item.flag === '--predict')).toMatchObject({ takesValue: true, type: 'number', aliases: ['--n-predict'] });
    expect(options.find(item => item.flag === '--parallel')).toMatchObject({ takesValue: true, type: 'number', valueHint: 'N' });
  });

  it('recognizes lowercase comma-separated value lists like --spec-type', () => {
    const options = parser.parseHelp(
      '  --spec-type none,draft-simple,draft-eagle3,draft-mtp,draft-dflash,draft-dspark,draft-dflash2\n                                          comma-separated list of types of speculative decoding to use\n  --spec-draft-n-max N                    number of tokens to draft',
    );
    expect(options.find(item => item.flag === '--spec-type')).toMatchObject({ takesValue: true, type: 'string' });
    expect(options.find(item => item.flag === '--spec-draft-n-max')).toMatchObject({ takesValue: true, type: 'number' });
  });
});
