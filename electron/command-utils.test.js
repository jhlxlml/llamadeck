import { describe, expect, it } from 'vitest';
import utils from './command-utils.cjs';

const { splitArguments, quoteForDisplay, findConflictingArgument } = utils;

describe('command utilities', () => {
  it('parses quoted Windows paths', () => {
    expect(splitArguments('--model "D:\\AI Models\\q4.gguf" --ctx-size 8192')).toEqual(['--model', 'D:\\AI Models\\q4.gguf', '--ctx-size', '8192']);
  });

  it('quotes paths with spaces for the visible command', () => {
    expect(quoteForDisplay('D:\\AI Models\\llama-server.exe')).toBe('"D:\\AI Models\\llama-server.exe"');
    expect(quoteForDisplay('8080')).toBe('8080');
  });

  it('detects direct and equals-form conflicts', () => {
    const managed = ['--model', '--ctx-size'];
    expect(findConflictingArgument('--model other.gguf', managed)).toBe('--model');
    expect(findConflictingArgument('--ctx-size=8192', managed)).toBe('--ctx-size=8192');
    expect(findConflictingArgument('--jinja', managed)).toBeUndefined();
  });

  it('detects short aliases that duplicate managed parameters', () => {
    expect(findConflictingArgument('-c 8192', ['--ctx-size'])).toBe('-c');
    expect(findConflictingArgument('-ngl=999', ['--gpu-layers'])).toBe('-ngl=999');
  });

});
