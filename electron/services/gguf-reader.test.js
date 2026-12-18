import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readGguf, checkGguf } from './gguf-reader.cjs';
const directories = [];
const u32 = value => { const b = Buffer.alloc(4); b.writeUInt32LE(value); return b; };
const u64 = value => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(value)); return b; };
const string = value => { const b = Buffer.from(value); return Buffer.concat([u64(b.length), b]); };
const pair = (key, type, value) => Buffer.concat([string(key), u32(type), value]);
function fixture(metadata, tensorData, truncate = false) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'llamadeck-gguf-test-')); directories.push(directory);
  const file = path.join(directory, 'model.gguf');
  let bytes = Buffer.concat([Buffer.from('GGUF'), u32(3), u64(tensorData ? 1 : 0), u64(metadata.length), ...metadata]);
  if (tensorData) {
    bytes = Buffer.concat([bytes, string('weight'), u32(1), u64(4), u32(0), u64(0)]);
    bytes = Buffer.concat([bytes, Buffer.alloc((32 - bytes.length % 32) % 32), Buffer.alloc(truncate ? 2 : 16)]);
  }
  fs.writeFileSync(file, bytes); return file;
}
afterEach(() => { for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true }); });
describe('bounded GGUF reader', () => {
  it('keeps metadata beyond an 8 MB tokenizer field', () => {
    const file = fixture([pair('general.architecture', 8, string('gemma3')), pair('tokenizer.long', 8, string('x'.repeat(9 * 1024 * 1024))), pair('gemma3.context_length', 4, u32(32768)), pair('general.size_label', 8, string('268M'))]);
    const info = readGguf(file); expect(info.error).toBeUndefined(); expect(info.metadata['gemma3.context_length']).toBe(32768); expect(info.metadata['general.size_label']).toBe('268M');
  });
  it('rejects four-byte headers and truncated tensor data', () => {
    const file = fixture([], true, true); expect(checkGguf(file).valid).toBe(false);
    fs.writeFileSync(file, 'GGUF'); expect(checkGguf(file).valid).toBe(false);
  });
  it('checks data boundaries and counts tensor parameters', () => { const file = fixture([], true); const info = readGguf(file, { tensors: true }); expect(info.parameters).toBe(4); expect(checkGguf(file).valid).toBe(true); expect(checkGguf(file).message).toContain('未校验内容哈希'); });
});
