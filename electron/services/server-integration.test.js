import { spawn } from 'node:child_process';
import http from 'node:http';
import { describe, expect, it } from 'vitest';
import { ServerController } from './server-controller.cjs';
import { terminateProcessTree } from './process-manager.cjs';
import { health, waitForHealth } from './server-probe.cjs';
import { formatCommand } from '../command-core.cjs';
import { diagnose } from './startup-diagnostics.cjs';
describe('real local mock server integration', () => {
  it('starts, streams output, reaches ready, stops and restarts', async () => {
    const reservation = http.createServer();
    await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
    const port = reservation.address().port; await new Promise(resolve => reservation.close(resolve));
    const source = `const http=require('http');let healthy=true;const server=http.createServer((req,res)=>{if(req.url==='/fail')healthy=false;if(req.url==='/recover')healthy=true;res.writeHead(req.url==='/health'&&!healthy?503:200);res.end('ok');});server.listen(${port},'127.0.0.1',()=>console.log('mock server ready'));`;
    const controller = new ServerController({ spawn, prepare: async () => ({ executable: process.execPath, args: ['-e', source], probeEndpoint: `http://127.0.0.1:${port}`, endpoint: `http://127.0.0.1:${port}`, timeoutMs: 4000, preset: { modelPath: 'mock.gguf', apiKey: '' } }), waitForHealth, healthCheck: health, healthIntervalMs: 50, healthFailureThreshold: 2, terminate: terminateProcessTree, formatCommand, diagnose });
    let logs = ''; const states = []; controller.on('log', text => { logs += text; }); controller.on('state', state => states.push(state.status));
    try {
      expect((await controller.start({})).status).toBe('ready');
      expect(logs).toContain('mock server ready'); expect(controller.state.pid).toBeGreaterThan(0);
      const call = route => new Promise((resolve, reject) => http.get(`http://127.0.0.1:${port}/${route}`, response => { response.resume(); response.on('end', resolve); }).on('error', reject));
      await call('fail'); await expect.poll(() => controller.state.health.status).toBe('degraded');
      expect(controller.state.status).toBe('ready'); expect(controller.state.pid).toBeGreaterThan(0);
      await call('recover'); await expect.poll(() => controller.state.health.status).toBe('healthy');
      await controller.stop(); expect(controller.state.status).toBe('stopped');
      expect((await controller.start({})).status).toBe('ready');
      await controller.stop(); expect(states).not.toContain('failed');
    } finally { await controller.stop(); }
  }, 10000);
});
