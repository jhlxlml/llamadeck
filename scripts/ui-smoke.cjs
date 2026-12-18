// Offline renderer verification with simulated IPC. Never loads the real
// Electron main process, user settings, engines or model files.
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.resolve(__dirname, '..');

if (!process.versions.electron) {
  const { spawn } = require('child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llamadeck-ui-smoke-'));
  const fixture = {
    engine: { id: 'ui-engine', name: 'llama-windows-cuda-x64', path: 'D:\\Engines\\llama-cuda', executablePath: 'D:\\Engines\\llama-cuda\\llama-server.exe', version: 'UI fixture', kind: 'cuda', valid: true, message: 'OK' },
    model: { name: 'Example-Instruct-Q4_K_M.gguf', path: 'D:\\Models\\Example-Instruct-Q4_K_M.gguf', size: 4320000000, kind: 'model', architecture: 'llama', quantization: 'Q4_K_M', parameterCount: 8, contextLength: 32768, estimatedMemoryMB: 6144, favorite: false },
    preset: { id: 'ui-preset', name: 'Example-Instruct', engineId: 'ui-engine', modelPath: 'D:\\Models\\Example-Instruct-Q4_K_M.gguf', loraPaths: [], host: '127.0.0.1', port: 8080, apiKey: '', contextSize: 8192, gpuLayers: 999, parallel: 1, temperature: 0.7, extraArgs: '', officialArgs: {} },
  };
  fs.writeFileSync(path.join(dir, 'preload.cjs'), `
    const { contextBridge } = require('electron');
    const fixture = ${JSON.stringify(fixture)};
    const settings = { language: 'zh-CN', themeColor: 'violet', modelDirectories: ['D:\\\\Models'], engines: [fixture.engine], favorites: [] };
    const stateListeners = [], logListeners = [];
    const emit = state => stateListeners.forEach(callback => callback(state));
    contextBridge.exposeInMainWorld('llama', {
      loadSettings: async () => settings, saveSettings: async () => {}, setUnsavedChanges: () => {},
      listPresets: async () => [fixture.preset], savePreset: async () => {},
      serverState: async () => ({ status: 'stopped' }),
      scanModels: async () => [fixture.model], scanAssets: async () => [],
      validateServer: async () => [{ name: '启动检查', ok: true, detail: 'OK' }],
      engineOptions: async () => [],
      onState: callback => { stateListeners.push(callback); return () => {}; },
      onLog: callback => { logListeners.push(callback); return () => {}; },
      startServer: async ({ preset }) => {
        const state = { status: 'ready', phase: 'ready', pid: 123, startedAt: Date.now(), endpoint: 'http://127.0.0.1:8080', preset };
        emit(state);
        logListeners.forEach(callback => callback('info: loading model\\nwarning: simulated warning\\nerror: simulated error\\nserver listening on http://127.0.0.1:8080\\n'));
        return state;
      },
      stopServer: async () => emit({ status: 'stopped' }),
      checkModel: async () => ({ valid: true, message: 'GGUF 结构检查通过（模拟数据）', size: fixture.model.size }),
      pickFolder: async () => undefined, openLogs: async () => '', openWebUI: async () => '', openReleasePage: async () => '',
      exportSettings: async () => false, exportWorkspace: async () => false
    });
  `);
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.VITE_DEV_SERVER_URL;
  const executable = process.argv.includes('--vendor') ? path.join(root, require('../package.json').build.electronDist, 'electron.exe') : require('electron');
  const child = spawn(executable, [__filename, dir, '--disable-gpu'], { env, stdio: 'inherit', windowsHide: true });
  const timer = setTimeout(() => { child.kill(); process.exitCode = 1; }, 45000);
  child.on('error', error => { clearTimeout(timer); console.error(error); process.exitCode = 1; });
  child.on('exit', code => { clearTimeout(timer); console.log('UI screenshots: ' + dir); process.exitCode = code === 0 && fs.existsSync(path.join(dir, 'passed.json')) ? 0 : 1; });
} else {
  const { app, BrowserWindow } = require('electron');
  const dir = process.argv[2];
  app.setPath('userData', path.join(dir, 'user-data'));
  app.whenReady().then(async () => {
    const win = new BrowserWindow({ width: 1280, height: 850, title: 'LlamaDeck UI 回归测试（模拟数据）', show: true, focusable: false, skipTaskbar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload: path.join(dir, 'preload.cjs'), backgroundThrottling: false } });
    const failures = [];
    win.webContents.on('console-message', event => { if (event.level === 'error') failures.push(event.message); });
    const evaluate = code => win.webContents.executeJavaScript(code);
    const settle = () => new Promise(resolve => setTimeout(resolve, 180));
    const nav = async label => { await evaluate(`Array.from(document.querySelectorAll('.s-sidebar nav button')).find(button => button.textContent.trim() === ${JSON.stringify(label)}).click()`); await settle(); };
    const screenshot = async name => { await new Promise(resolve => setTimeout(resolve, 350)); fs.writeFileSync(path.join(dir, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const assert = async (code, message) => { if (!await evaluate(code)) throw Error(message); };
    try {
      await win.loadFile(path.join(root, 'dist', 'index.html'));
      await new Promise(resolve => setTimeout(resolve, 900));
      await assert(`Boolean(document.querySelector('.s-main .s-header')) && !document.querySelector('[role="alert"]')`, 'Renderer startup failed');
      for (const mode of ['light', 'dark']) {
        if (mode === 'dark') { await evaluate(`document.querySelector('.s-theme-toggle').click()`); await settle(); }
        for (const [label, name] of [['启动', 'launch'], ['模型', 'models'], ['控制台', 'server'], ['设置', 'settings']]) {
          await nav(label);
          await assert(`document.querySelector('.s-sidebar nav [aria-current="page"]').textContent.trim() === ${JSON.stringify(label)}`, 'Navigation selection failed');
          await assert(`document.querySelector('.s-main').scrollWidth <= document.querySelector('.s-main').clientWidth + 1`, 'Page overflow: ' + mode + name);
          await screenshot(mode + '-' + name);
        }
      }
      // Verify all accent themes, the model details dialog and the official
      // parameter switches that have historically regressed.
      for (const label of ['海湾蓝', '青绿色', '玫瑰红', '琥珀金', '紫罗兰']) {
        await evaluate(`Array.from(document.querySelectorAll('.s-theme-option')).find(button => button.textContent.includes(${JSON.stringify(label)})).click()`);
        await settle();
        await assert(`Array.from(document.querySelectorAll('.s-theme-option')).find(button => button.textContent.includes(${JSON.stringify(label)})).getAttribute('aria-pressed') === 'true'`, 'Theme selection failed');
      }
      await nav('模型');
      await evaluate(`document.querySelector('.s-model-detail').click()`); await settle();
      await assert(`document.querySelector('[role="dialog"]') && document.activeElement.getAttribute('aria-label') === '关闭详情'`, 'Dialog focus failed');
      await screenshot('dark-model-detail');
      await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`); await settle();
      await assert(`!document.querySelector('[role="dialog"]')`, 'Escape did not close dialog');
      await nav('启动');
      await evaluate(`document.querySelector('.s-official-summary').click()`); await settle();
      await assert(`Boolean(document.querySelector('.s-param-row'))`, 'Official parameters did not open');
      await evaluate(`document.querySelector('.s-param-switch input[aria-label="启用 --flash-attn"]').click()`); await settle();
      await assert(`Boolean(document.querySelector('.s-param-row.enabled'))`, 'Official parameter toggle failed');
      await evaluate(`document.querySelector('.s-main').scrollTop = document.querySelector('.s-official').offsetTop - 24`);
      await screenshot('dark-parameters');
      await assert(`document.querySelector('.s-sidebar').getBoundingClientRect().top === 0`, 'Sidebar scrolled with content');
      await evaluate(`document.querySelector('.s-main').scrollTop = 0; Array.from(document.querySelectorAll('.s-header-actions button')).find(button => button.textContent.trim() === '启动服务').click()`); await settle();
      await nav('控制台'); await screenshot('dark-ready-logs');
      await assert(`Boolean(document.querySelector('.s-log.warning')) && Boolean(document.querySelector('.s-log.error')) && Boolean(document.querySelector('.s-status-pill.ready'))`, 'Log or ready styling missing');
      win.setContentSize(960, 760); await settle();
      for (const [label, name] of [['启动', 'launch'], ['模型', 'models'], ['控制台', 'server'], ['设置', 'settings']]) {
        await nav(label);
        await assert(`document.querySelector('.s-main').scrollWidth <= document.querySelector('.s-main').clientWidth + 1`, 'Narrow page overflow: ' + name);
        await screenshot('narrow-' + name);
      }
      if (failures.length) throw Error(failures.join('\n'));
      fs.writeFileSync(path.join(dir, 'passed.json'), JSON.stringify({ passed: true, runtime: process.versions.electron, screenshots: fs.readdirSync(dir).filter(file => file.endsWith('.png')) }));
      console.log('UI smoke passed: four pages, two modes, five accents, parameter switch, dialog, logs and narrow layouts.');
      app.exit(0);
    } catch (error) { console.error(error); await screenshot('failure').catch(() => {}); app.exit(1); }
  });
}
