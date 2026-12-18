import { describe, expect, it } from 'vitest';
import { validateArguments } from './parameter-validation.cjs';
import { parseHelp } from '../help-parser.cjs';
import { splitArguments } from '../command-core.cjs';

const definitions = parseHelp('--threads N  number of threads\n--metrics  enable metrics (default: disabled)\n--grammar GRAMMAR  grammar text\n--chat-template JINJA_TEMPLATE  template text\n--chat-template-kwargs JSON  parameters\n--flash-attn [on|off|auto]  attention');
describe('shared backend parameter validation', () => {
  it.each(['nonsense', '--metrics nonsense', '--threads 8 nonsense', '--unknown 1', '--threads', '--threads -9', '--flash-attn maybe', '--metrics=disabled'])('rejects malformed arguments: %s', text => {
    expect(() => validateArguments(splitArguments(text), definitions)).toThrow();
  });
  it('accepts negative numeric values and text/JSON parameters', () => {
    const args = splitArguments("--threads -1 --grammar 'a b' --chat-template 'hello' --chat-template-kwargs '{\"key\":\"value\"}' --metrics");
    expect(validateArguments(args, definitions)).toEqual(args);
    expect(definitions.find(item => item.flag === '--chat-template').type).toBe('string');
    expect(definitions.find(item => item.flag === '--chat-template-kwargs').type).toBe('string');
  });
  it('rejects duplicate aliases and invalid quotes', () => {
    expect(() => validateArguments(['--threads', '8', '-t', '4'], definitions)).toThrow(/重复/);
    expect(() => splitArguments('--grammar "unfinished')).toThrow(/未闭合/);
  });
  it('allows repeatable flags like --override-tensor / -ot', () => {
    const extDefs = parseHelp('-ot, --override-tensor EXPR  override tensor buffer');
    const args = splitArguments('-ot blk.0.ffn=CPU --override-tensor blk.1.ffn=CPU');
    expect(validateArguments(args, extDefs)).toEqual(args);
  });
});
