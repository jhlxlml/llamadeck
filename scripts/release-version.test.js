import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
describe('portable release filename', () => {
  it('reads its version from package.json instead of a separate hardcoded version', () => {
    const script = fs.readFileSync(new URL('./package-portable.ps1', import.meta.url), 'utf8');
    expect(script).toContain('$manifest.version'); expect(script).toContain('LlamaDeck-$releaseVersion-win-x64-portable.zip');
    expect(script).not.toContain('LlamaDeck-0.1.0-win-x64-portable.zip');
  });
});
