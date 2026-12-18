import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
const require = createRequire(import.meta.url);
const { devUrl, launchOptions } = require('./dev-electron.cjs');
const { scripts } = require('../package.json');

describe('development launch configuration', () => {
  it('waits for the same IPv4 HTTP page that Electron loads, with a timeout', () => {
    expect(scripts.dev).toContain(`http-get://${new URL(devUrl).host}/`);
    expect(scripts.dev).toContain('--timeout 30000');
  });
  it('launches a visible GUI and removes inherited Node-only mode without mutating the parent', () => {
    const source = { ELECTRON_RUN_AS_NODE: '1', VITE_DEV_SERVER_URL: 'http://old.invalid', PATH: 'example' };
    const options = launchOptions(source);
    expect(options.windowsHide).toBe(false);
    expect(options.env.VITE_DEV_SERVER_URL).toBe(devUrl);
    expect(options.env.ELECTRON_RUN_AS_NODE).toBeUndefined();
    expect(options.env.PATH).toBe('example');
    expect(source.ELECTRON_RUN_AS_NODE).toBe('1');
  });
});
