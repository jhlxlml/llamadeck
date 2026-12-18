import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createLogBuffer } from './log-buffer.cjs';
describe('batched raw logs', () => {
  it('preserves chunks, writes asynchronously and serializes clearing', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llamadeck-log-test-'));
    const published = [], errors = []; const buffer = createLogBuffer(dir, text => published.push(text), error => errors.push(error));
    try {
      buffer.push('0.1 W warning'); buffer.push(' split\n中文\n'); await buffer.flush();
      expect(published).toEqual(['0.1 W warning split\n中文\n']);
      expect(fs.readFileSync(path.join(dir, 'server.log'), 'utf8')).toBe(published[0]);
      await buffer.clear(); buffer.push('new\n'); await buffer.flush(); expect(fs.readFileSync(path.join(dir, 'server.log'), 'utf8')).toBe('new\n'); expect(errors).toEqual([]);
    } finally { await buffer.flush(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
