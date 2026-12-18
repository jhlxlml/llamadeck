import { afterEach, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import http from 'node:http';
import probe from './server-probe.cjs';
import { terminateProcessTree } from './process-manager.cjs';

const children = [];
afterEach(async () => { for (const child of children.splice(0)) await terminateProcessTree(child); });

describe('simulated llama-server session', () => {
  it('sends the configured API key and bounds requests that never send headers', async () => {
    let authorization;
    const server = http.createServer((request, response) => { authorization = request.headers.authorization; if (request.url === '/health') { response.writeHead(authorization === 'Bearer test-key' ? 200 : 401); response.end(); } });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const endpoint = `http://127.0.0.1:${server.address().port}`;
    try {
      expect(await probe.health(endpoint, 500, { apiKey: 'test-key' })).toBe(true);
      expect(authorization).toBe('Bearer test-key');
      const start = Date.now(); expect(await probe.health(`${endpoint}/hang`, 100)).toBe(false); expect(Date.now() - start).toBeLessThan(1000);
    } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  });
  it('waits for health and can stop a child process', async () => {
    const server = http.createServer((_request, response) => { response.writeHead(200); response.end('OK'); });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const child = spawn(process.execPath, ['-e', "console.log('llama-server mock ready'); setInterval(() => {}, 1000)"], { windowsHide: true });
    children.push(child);
    let output = '';
    const outputReady = new Promise((resolve) => {
      child.stdout.on('data', (data) => {
        output += data.toString();
        if (output.includes('llama-server mock ready')) resolve();
      });
    });
    const healthy = await probe.waitForHealth(`http://127.0.0.1:${address.port}`, () => child.exitCode === null, { attempts: 4, intervalMs: 20 });
    expect(healthy).toBe(true);
    await outputReady;
    expect(output).toContain('llama-server mock ready');
    terminateProcessTree(child);
    const termination = await new Promise((resolve) => child.once('close', (code, signal) => resolve({ code, signal })));
    expect(termination.code !== null || termination.signal !== null || child.killed).toBe(true);
    await new Promise((resolve) => server.close(resolve));
  });

  it('returns failure when the managed process exits before becoming healthy', async () => {
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => process.exit(3), 30)'], { windowsHide: true });
    children.push(child);
    const healthy = await probe.waitForHealth('http://127.0.0.1:1', () => child.exitCode === null, { attempts: 20, intervalMs: 10, timeoutMs: 20 });
    expect(healthy).toBe(false);
    if (child.exitCode === null) await new Promise((resolve) => child.once('close', resolve));
  });

  it('returns failure after bounded health-check attempts', async () => {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { windowsHide: true });
    children.push(child);
    const started = Date.now();
    const healthy = await probe.waitForHealth('http://127.0.0.1:1', () => child.exitCode === null, { attempts: 3, intervalMs: 10, timeoutMs: 20 });
    expect(healthy).toBe(false);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
