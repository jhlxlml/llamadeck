const { app, BrowserWindow, dialog, ipcMain, Menu, Notification, screen, shell, Tray } = require('electron');
const { spawn, execFile } = require('child_process');
const { Worker } = require('worker_threads');
const fs = require('fs'); const path = require('path'); const net = require('net'); const http = require('http'); const https = require('https'); const crypto = require('crypto');
const { formatCommand } = require('./command-core.cjs');
const { parseHelp } = require('./help-parser.cjs');
const { terminateProcessTree } = require('./services/process-manager.cjs');
const { waitForHealth: probeServerHealth, health: checkServerHealth } = require('./services/server-probe.cjs');
const { buildServerArgs } = require('./services/argument-builder.cjs');
const { ServerController } = require('./services/server-controller.cjs');
const { InstancePool } = require('./services/instance-pool.cjs');
const { createConfigStore, normalizeSettings, normalizePreset, normalizePresets, portableRoot } = require('./services/config-store.cjs');
const { createLogBuffer } = require('./services/log-buffer.cjs');
const { createQuitGuard } = require('./services/quit-guard.cjs');
const { preparePresetExport } = require('./services/configuration-transfer.cjs');
const { diagnose } = require('./services/startup-diagnostics.cjs');
const { collectHardwareSnapshot } = require('./services/hardware-monitor.cjs');
const { createWatchdog } = require('./services/watchdog.cjs');
const { searchGgufModels, listRepoGgufFiles, createDownloadManager, cleanupPartFiles } = require('./services/model-downloader.cjs');
const { createModelToolRunner } = require('./services/model-tools.cjs');
const downloadManager = createDownloadManager();
const modelToolRunner = createModelToolRunner();
const os = require('os');
let win;
let tray;
let server = { status: 'stopped' };
const activeChatReqs = new Map();
let lastLaunchApiKey = '';
let hasUnsavedChanges = false;
let lastThermalAlertAt = 0;

const devSmokeTest = process.argv.includes('--dev-smoke-test');
const smokeTest = devSmokeTest || process.argv.includes('--smoke-test');
const dataRoot = smokeTest ? fs.mkdtempSync(path.join(os.tmpdir(), 'llamadeck-smoke-')) : portableRoot({ packaged: app.isPackaged, executable: process.execPath, appPath: app.getAppPath() });
const root = () => dataRoot;
const store = createConfigStore(dataRoot);
app.disableHardwareAcceleration();
// app.getAppPath() points inside app.asar in a packaged build, which is read-only.
// Keep Electron's profile beside the portable EXE with the rest of its user data.
const profile = path.join(root(), 'electron-profile');
try { fs.mkdirSync(profile, { recursive: true }); fs.accessSync(root(), fs.constants.W_OK); app.setPath('userData', profile); }
catch (error) { dialog.showErrorBox('便携数据目录不可写', `${root()}\n请将应用移至可写目录，不会静默改用用户目录。\n${error.message}`); app.exit(1); }
const ensure = () => { for (const dir of ['', 'logs']) fs.mkdirSync(path.join(root(), dir), { recursive: true }); return root(); };
const json = (name, fallback) => store.read(name, fallback);
const write = (name, value) => store.write(name, value);

// Releases have used both llama-server.exe (current) and server.exe (older
// Windows builds). Search a few levels so users can select either the unpacked
// archive root or its bin/build subdirectory.
async function engineRecord(dir) {
  const inspection = await inspectAsync(dir); let version;
  if (inspection.valid) { try { version = (await execute(inspection.executablePath, ['--version'])).trim().split(/\r?\n/)[0]; } catch (error) { return { id: crypto.randomUUID(), name: path.basename(dir), path: dir, ...inspection, valid: false, message: error.message }; } }
  return { id: crypto.randomUUID(), name: path.basename(dir), path: dir, ...inspection, version };
}
function normaliseSettings(settings) {
  return normalizeSettings(settings);
}
function startupDiagnostic(text) { return diagnose(text); }
function emitState() { if (server.status === 'failed' && !server.diagnostic) server = { ...server, diagnostic: startupDiagnostic(server.message) }; win?.webContents.send('server:state', server); }
const logBuffer = createLogBuffer(path.join(root(), 'logs'), text => { if (win && !win.isDestroyed()) win.webContents.send('server:log', text); });
function emitLog(text) { if (text) logBuffer.push(text); }
function workerRequest(file, workerData) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, file), { workerData }); let settled = false;
    const timer = setTimeout(() => { if (!settled) { settled = true; void worker.terminate(); reject(Error('目录扫描超时')); } }, 60000);
    worker.once('message', value => { settled = true; clearTimeout(timer); resolve(value); });
    worker.once('error', error => { settled = true; clearTimeout(timer); reject(error); });
    worker.once('exit', code => { clearTimeout(timer); if (!settled) reject(Error(`扫描进程提前退出 (${code})`)); });
  });
}
function scanInWorker(mode, directories, favorites = [], recentModels = []) { return workerRequest('model-scan-worker.cjs', { mode, directories, favorites, recentModels }); }
function inspectAsync(directory) { return workerRequest('engine-worker.cjs', { directory }); }
function execute(executable, args, timeout = 8000) {
  return new Promise((resolve, reject) => execFile(executable, args, { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
    if (error) reject(Error(`${path.basename(executable)} 自检失败：${error.message}\n${stderr || stdout || ''}`));
    else resolve(`${stdout || ''}\n${stderr || ''}`);
  }));
}
const capabilityCache = new Map();
async function helpOptions(executable, force = false) {
  const stat = await fs.promises.stat(executable), key = `${executable}|${stat.size}|${stat.mtimeMs}`;
  if (!force && capabilityCache.has(key)) return capabilityCache.get(key);
  const pending = execute(executable, ['--help']).then(text => { const options = parseHelp(text); if (!options.length) throw Error('引擎 --help 未返回可识别的参数'); return options; });
  capabilityCache.set(key, pending); if (capabilityCache.size > 16) capabilityCache.delete(capabilityCache.keys().next().value);
  try { return await pending; } catch (error) { capabilityCache.delete(key); throw error; }
}
function isPortFree(port, host = '127.0.0.1') {
  return new Promise(resolve => {
    const socket = net.createServer();
    socket.once('error', () => resolve(false));
    socket.once('listening', () => socket.close(() => resolve(true)));
    socket.listen(port, host);
  });
}
async function serverStats() {
  const result = { ...systemStats(), uptime: server.startedAt ? Math.max(0, Math.floor((Date.now() - server.startedAt) / 1000)) : 0, memoryMB: 0, gpuUsedMB: 0, gpuTotalMB: 0, gpuName: '', gpus: [], promptTokens: 0, predictedTokens: 0, requests: 0 };
  if (server.pid) { try { const text = await execute('tasklist', ['/FI', 'PID eq ' + server.pid, '/FO', 'CSV', '/NH'], 1500); const match = text.match(/"([0-9.,]+) K"/i); if (match) result.memoryMB = Math.round(Number(match[1].replace(/,/g, '')) / 1024); } catch {} }
  try {
    const raw = (await execute('nvidia-smi', ['--query-gpu=name,memory.used,memory.total', '--format=csv,noheader,nounits'], 1500)).trim();
    const gpus = raw
      .split(/\r?\n/)
      .map(line => line.split(','))
      .filter(parts => parts.length >= 3)
      .map(parts => ({ name: parts[0].trim(), usedMB: Number(parts[1]) || 0, totalMB: Number(parts[2]) || 0 }));
    if (gpus.length) {
      result.gpus = gpus;
      result.gpuName = gpus[0].name;
      result.gpuUsedMB = gpus[0].usedMB;
      result.gpuTotalMB = gpus[0].totalMB;
    }
  } catch {}
  return result;
}
function localServerGet(pathname, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    if (server.status !== 'ready' || !server.endpoint) { reject(Error('服务未就绪')); return; }
    const endpoint = new URL(server.endpoint);
    const headers = lastLaunchApiKey ? { Authorization: `Bearer ${lastLaunchApiKey}` } : undefined;
    const req = http.get({ hostname: '127.0.0.1', port: Number(endpoint.port) || 80, path: pathname, headers, timeout: timeoutMs }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        if (res.statusCode !== 200) { reject(Error(`HTTP ${res.statusCode}`)); return; }
        try { resolve(JSON.parse(body)); } catch (err) { reject(err); }
      });
    });
    req.on('timeout', () => { req.destroy(); reject(Error('请求超时')); });
    req.on('error', reject);
  });
}
function systemStats() { const total = os.totalmem(), free = os.freemem(); return { cpuPercent: 0, memoryTotalMB: Math.round(total / 1048576), memoryUsedMB: Math.round((total - free) / 1048576), temperatureC: null }; }

function registered(file, directories) {
  try {
    const target = fs.realpathSync(file);
    return directories.some(directory => {
      try { const relative = path.relative(fs.realpathSync(directory), target); return Boolean(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative); } catch { return false; }
    });
  } catch { return false; }
}
async function validateLaunch(input, { allowSelfPort = false } = {}) {
  const preset = normalizePreset(input?.preset), engine = input?.engine, checks = [];
  const inspection = await inspectAsync(engine?.path);
  checks.push({ name: '引擎文件', ok: inspection.valid === true, detail: inspection.executablePath || inspection.message, advice: '重新选择有效的 llama.cpp 引擎目录。' });
  const settings = json('settings.json', {});
  const engineRegistered = settings.engines.some(item => item.id === engine?.id && typeof engine?.path === 'string' && path.resolve(item.path).toLowerCase() === path.resolve(engine.path).toLowerCase());
  checks.push({ name: '引擎注册', ok: engineRegistered, detail: engineRegistered ? '已添加引擎目录' : '该引擎已移除或尚未添加', advice: '在设置中重新添加引擎目录。' });
  const isRouter = preset.launchMode === 'router';
  if (isRouter) {
    let dirValid = false;
    try {
      dirValid = Boolean(
        preset.modelsDir &&
          fs.statSync(preset.modelsDir).isDirectory() &&
          settings.modelDirectories.some(dir => path.resolve(dir).toLowerCase() === path.resolve(preset.modelsDir).toLowerCase()),
      );
    } catch {}
    checks.push({ name: '路由模型目录', ok: dirValid, detail: preset.modelsDir || '未选择模型目录', advice: '目录必须存在且属于当前已添加的模型目录。' });
  } else {
    for (const [name, file] of [['主模型', preset.modelPath], ['Draft 模型', preset.draftModelPath], ['mmproj', preset.mmprojPath], ...preset.loraPaths.map(file => ['LoRA', file])]) {
      if (!file && name !== '主模型') continue;
      let valid = false;
      try { valid = Boolean(file && fs.statSync(file).isFile() && registered(file, settings.modelDirectories)); } catch {}
      checks.push({ name, ok: valid, detail: file || '未选择模型', advice: '文件必须存在且属于当前已添加的模型目录。' });
    }
  }
  const validPort = Number.isInteger(preset.port) && preset.port > 0 && preset.port < 65536;
  const validHost = ['127.0.0.1', '0.0.0.0'].includes(preset.host);
  checks.push({ name: '监听地址', ok: validHost, detail: preset.host, advice: '请选择本机或局域网监听。' });
  const freePort = validPort && validHost && await isPortFree(preset.port, preset.host);
  const selfRunningOnPort =
    allowSelfPort &&
    !freePort &&
    Object.values(pool.snapshot().instances || {}).some(
      inst => (inst.status === 'ready' || inst.status === 'starting') && inst.preset?.id === preset.id && Number(inst.preset?.port) === Number(preset.port),
    );
  checks.push({
    name: '端口',
    ok: freePort || selfRunningOnPort,
    detail: !validPort
      ? '端口应为 1–65535 的整数'
      : selfRunningOnPort
        ? `${preset.port} 当前预设运行中`
        : freePort
          ? `${preset.port} 可用`
          : `Port ${preset.port} is already in use.`,
    advice: '更换端口或停止占用它的程序。',
  });
  checks.push({ name: '局域网安全', ok: preset.host === '127.0.0.1' || Boolean(preset.apiKey.trim()), detail: preset.host === '127.0.0.1' ? '仅本机监听' : '局域网监听需要 API Key', advice: '设置 API Key 后再启动。' });
  let args;
  try {
    const definitions = inspection.valid ? await helpOptions(inspection.executablePath) : undefined;
    args = buildServerArgs(preset, { fs, definitions });
    checks.push({ name: '启动参数', ok: true, detail: '结构化参数、附加参数及引擎能力检查通过' });
  } catch (error) { checks.push({ name: '启动参数', ok: false, detail: error.message, advice: '修正参数；自检失败时检查引擎 DLL 或驱动。' }); }
  try {
    const estimate = Math.ceil(fs.statSync(preset.modelPath).size / 1048576 * 1.2 + preset.contextSize * .02), available = Math.floor(os.freemem() / 1048576);
    checks.push({ name: '内存预估', ok: estimate <= available, level: estimate <= available ? 'ok' : 'warning', detail: `粗略预估 ${estimate} MB，系统可用 ${available} MB`, advice: '启发式预估，不包含可靠显存估算；警告不阻止启动。' });
  } catch {}
  return { checks, preset, executable: inspection.executablePath, args };
}
const pool = new InstancePool(() =>
  new ServerController({
    spawn: (executable, args, options) => {
      const proc = spawn(executable, args, options);
      proc.stdout?.setEncoding('utf8');
      proc.stderr?.setEncoding('utf8');
      return proc;
    },
    waitForHealth: probeServerHealth,
    healthCheck: checkServerHealth,
    terminate: terminateProcessTree,
    formatCommand,
    diagnose,
    prepare: async input => {
      const result = await validateLaunch(input), failures = result.checks.filter(check => !check.ok && check.level !== 'warning');
      if (failures.length) throw Error(failures.map(check => `${check.name}：${check.detail}`).join('\n'));
      const latestSettings = json('settings.json', {});
      if (!latestSettings.engines.some(item => item.id === input.engine.id && path.resolve(item.path).toLowerCase() === path.resolve(input.engine.path).toLowerCase())) throw Error('准备启动期间引擎目录已移除，请重新选择。');
      if (result.preset.launchMode === 'router') {
        if (!latestSettings.modelDirectories.some(dir => path.resolve(dir).toLowerCase() === path.resolve(result.preset.modelsDir).toLowerCase())) {
          throw Error('准备启动期间路由模型目录已移除，请重新选择。');
        }
        return { ...result, cwd: path.dirname(result.executable), endpoint: `http://${result.preset.host}:${result.preset.port}`, probeEndpoint: `http://127.0.0.1:${result.preset.port}`, timeoutMs: 90 * 1000 };
      }
      for (const file of [result.preset.modelPath, result.preset.draftModelPath, result.preset.mmprojPath, ...result.preset.loraPaths].filter(Boolean)) {
        if (!registered(file, latestSettings.modelDirectories)) throw Error('准备启动期间模型目录已移除，请重新选择。');
      }
      const sizeGB = fs.statSync(result.preset.modelPath).size / 1073741824;
      return { ...result, cwd: path.dirname(result.executable), endpoint: `http://${result.preset.host}:${result.preset.port}`, probeEndpoint: `http://127.0.0.1:${result.preset.port}`, timeoutMs: (sizeGB >= 12 ? 120 : sizeGB >= 4 ? 90 : 60) * 1000 };
    },
  }),
);
const watchdog = createWatchdog({
  onRestart: input => {
    void pool.start(input).catch(err => emitLog(`[watchdog] 自动重启失败：${err?.message || err}\n`));
  },
  onLog: text => emitLog(text),
  onNotify: ({ title, body }) => {
    if (smokeTest) return;
    try {
      if (Notification && Notification.isSupported()) {
        new Notification({ title, body }).show();
      }
    } catch {}
  },
});
pool.on('state', next => {
  server = next;
  lastLaunchApiKey = pool.activeApiKey();
  emitState();
  try {
    const s = json('settings.json', {});
    watchdog.handleState(next, {
      autoRestart: s.autoRestartOnCrash === true,
      notifications: s.desktopNotifications !== false,
    });
  } catch {}
});
pool.on('pool', snapshot => {
  if (win && !win.isDestroyed()) win.webContents.send('instances:update', snapshot);
});
pool.on('log', ({ formatted }) => emitLog(formatted));

function setupTray(icon) {
  if (smokeTest || tray) return;
  try {
    tray = new Tray(icon);
    tray.setToolTip('LlamaDeck');
    const showWindow = () => {
      if (!win || win.isDestroyed()) return;
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    };
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: '显示 LlamaDeck', click: showWindow },
        { type: 'separator' },
        { label: '退出 LlamaDeck', click: () => app.quit() },
      ]),
    );
    tray.on('click', showWindow);
  } catch {}
}

function loadWindowBounds() {
  const defaults = { width: 1280, height: 820 };
  if (smokeTest) return defaults;
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(root(), 'window-state.json'), 'utf8'));
    const width = Number.isInteger(raw.width) && raw.width >= 960 && raw.width <= 3840 ? raw.width : defaults.width;
    const height = Number.isInteger(raw.height) && raw.height >= 640 && raw.height <= 2160 ? raw.height : defaults.height;
    if (Number.isInteger(raw.x) && Number.isInteger(raw.y)) {
      const display = screen.getDisplayMatching({ x: raw.x, y: raw.y, width, height });
      const area = display.workArea;
      const visible = raw.x < area.x + area.width - 80 && raw.x + width > area.x + 80 && raw.y >= area.y - 20 && raw.y < area.y + area.height - 60;
      if (visible) return { width, height, x: raw.x, y: raw.y };
    }
    return { width, height };
  } catch {
    return defaults;
  }
}

function saveWindowBounds(windowInstance) {
  if (smokeTest || !windowInstance || windowInstance.isDestroyed() || windowInstance.isMinimized() || windowInstance.isMaximized()) return;
  try {
    const bounds = windowInstance.getBounds();
    fs.writeFileSync(path.join(ensure(), 'window-state.json'), JSON.stringify(bounds));
  } catch {}
}

function createWindow() { Menu.setApplicationMenu(null); const icon = app.isPackaged ? path.join(process.resourcesPath, 'icon.png') : path.join(app.getAppPath(), 'build', 'icon.png'); setupTray(icon); const bounds = loadWindowBounds(); win = new BrowserWindow({ show: !smokeTest || devSmokeTest, ...bounds, minWidth: 960, minHeight: 640, icon, autoHideMenuBar: true, backgroundColor: '#090c12', titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#64748b', height: 38 }, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, backgroundThrottling: !smokeTest } }); win.setMenuBarVisibility(false); win.on('close', event => { saveWindowBounds(win); if (quitGuard.approved) return; event.preventDefault(); let toTray = false; try { toTray = !smokeTest && Boolean(tray) && json('settings.json', {}).minimizeToTray === true; } catch {} if (toTray) { win.hide(); return; } app.quit(); }); if (!smokeTest || devSmokeTest) win.once('ready-to-show', () => { win.show(); }); win.webContents.setWindowOpenHandler(({ url }) => { if (url === 'https://github.com/ggml-org/llama.cpp/releases') { void shell.openExternal(url); } return { action: 'deny' }; }); win.webContents.on('console-message', entry => { console.error(`[renderer ${entry.sourceId || entry.source || ''}:${entry.lineNumber || entry.line || 0}] ${entry.message}`); }); win.webContents.on('did-fail-load', (_event, code, description, url) => console.error(`[load failed ${code}] ${description}: ${url}`)); if (smokeTest) require('./services/renderer-smoke.cjs').verifyRenderer(win, app); if ((!smokeTest || devSmokeTest) && process.env.VITE_DEV_SERVER_URL) win.loadURL(process.env.VITE_DEV_SERVER_URL); else win.loadFile(path.join(__dirname, '../dist/index.html')); }
function registerIpc() {
  ipcMain.on('app:dirty-state', (event, dirty) => { if (!smokeTest && event.sender === win?.webContents && typeof dirty === 'boolean') hasUnsavedChanges = dirty; });
  ipcMain.on('app:theme', (event, theme) => {
    if (event.sender !== win?.webContents || !win || win.isDestroyed()) return;
    try {
      if (typeof win.setTitleBarOverlay === 'function') {
        win.setTitleBarOverlay({ color: '#00000000', symbolColor: theme === 'dark' ? '#cbd5e1' : '#334155', height: 38 });
      }
    } catch {}
  });
  ipcMain.handle('dialog:folder', async () => { const result = await dialog.showOpenDialog(win, { properties: ['openDirectory'] }); return result.canceled ? undefined : result.filePaths[0]; });
  ipcMain.handle('settings:load', () => normaliseSettings(json('settings.json', { language: 'zh-CN', modelDirectories: [], engines: [], favorites: [] })));
  ipcMain.handle('settings:save', (_event, settings) => write('settings.json', settings));
  ipcMain.handle('settings:restore', () => store.restore('settings.json'));
  ipcMain.handle('settings:reset', () => { const settings = { language: 'zh-CN', modelDirectories: [], engines: [], favorites: [] }; write('settings.json', settings); return settings; });
  ipcMain.handle('settings:export', async () => { const result = await dialog.showSaveDialog(win, { defaultPath: 'llamadeck-settings.json', filters: [{ name: 'JSON', extensions: ['json'] }] }); if (!result.canceled && result.filePath) fs.writeFileSync(result.filePath, JSON.stringify(normaliseSettings(json('settings.json', {})), null, 2)); return !result.canceled; });
  ipcMain.handle('settings:import', async () => { const result = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] }); if (result.canceled || !result.filePaths[0]) return undefined; const settings = normaliseSettings(JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8'))); write('settings.json', settings); return settings; });
  ipcMain.handle('workspace:export', async () => { const result = await dialog.showSaveDialog(win, { defaultPath: 'llamadeck-workspace.json', filters: [{ name: 'JSON', extensions: ['json'] }] }); if (!result.canceled && result.filePath) { const settings = normaliseSettings(json('settings.json', {})); const presets = json('presets.json', []).filter(item => item && item.id); fs.writeFileSync(result.filePath, JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), settings, presets }, null, 2)); } return !result.canceled; });
  ipcMain.handle('workspace:import', async () => {
    const result = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (result.canceled || !result.filePaths[0]) return undefined;
    const bundle = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8'));
    const settings = normaliseSettings(bundle.settings || bundle), presets = normalizePresets(bundle.presets || []);
    const oldSettings = json('settings.json', {}), oldPresets = json('presets.json', []);
    try { write('settings.json', settings); write('presets.json', presets); }
    catch (error) { store.write('settings.json', oldSettings, { backup: false }); store.write('presets.json', oldPresets, { backup: false }); throw error; }
    return { settings, presets };
  });
  ipcMain.handle('preset:list', () => json('presets.json', []).filter(item => item && item.id));
  ipcMain.handle('preset:save', (_event, preset) => {
    const normalized = normalizePreset(preset);
    const presets = json('presets.json', []).filter(item => item.id !== normalized.id);
    presets.push(normalized);
    write('presets.json', presets);
  });
  ipcMain.handle('preset:delete', (_event, id) => { const presets = json('presets.json', []).filter(item => item.id !== id); write('presets.json', presets); return presets; });
  ipcMain.handle('preset:export', async (_event, preset) => { const exported = preparePresetExport(preset); const result = await dialog.showSaveDialog(win, { defaultPath: exported.filename, filters:[{name:'JSON',extensions:['json']}] }); if (!result.canceled && result.filePath) fs.writeFileSync(result.filePath, exported.content); return !result.canceled; });
  ipcMain.handle('preset:import', async () => { const result = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] }); if (result.canceled || !result.filePaths[0]) return undefined; return normalizePreset(JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8'))); });
  ipcMain.handle('diagnostics:export', async (_event, payload) => { const result = await dialog.showSaveDialog(win, { defaultPath:'llamadeck-diagnostics.json', filters:[{name:'JSON',extensions:['json']}] }); if (!result.canceled && result.filePath) fs.writeFileSync(result.filePath, JSON.stringify(payload,null,2)); return !result.canceled; });
  ipcMain.handle('engine:import', (_event, directory) => engineRecord(directory));
  ipcMain.handle('engine:options', async (_event, engine, force) => {
    const settings = json('settings.json', { engines: [] });
    const enginePath = typeof engine?.path === 'string' ? engine.path : '';
    const isRegistered = settings.engines.some(item => item.id === engine?.id && path.resolve(item.path).toLowerCase() === path.resolve(enginePath).toLowerCase());
    if (!enginePath || !isRegistered) throw Error('引擎尚未注册或已被移除，请在设置中重新添加。');
    const inspection = await inspectAsync(enginePath);
    if (!inspection.valid) throw Error(inspection.message);
    return helpOptions(inspection.executablePath, force === true);
  });
  ipcMain.handle('engine:devices', async (_event, engine) => {
    const settings = json('settings.json', { engines: [] });
    const enginePath = typeof engine?.path === 'string' ? engine.path : '';
    const isRegistered = settings.engines.some(item => item.id === engine?.id && path.resolve(item.path).toLowerCase() === path.resolve(enginePath).toLowerCase());
    if (!enginePath || !isRegistered) throw Error('引擎尚未注册或已被移除，请在设置中重新添加。');
    const inspection = await inspectAsync(enginePath);
    if (!inspection.valid) throw Error(inspection.message);
    const output = await execute(inspection.executablePath, ['--list-devices'], 6000);
    const devices = [];
    for (const line of output.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z][A-Za-z0-9_.-]*\d+|none)\s*:\s*(.+)$/);
      if (match) devices.push({ id: match[1].trim(), label: match[2].trim() });
    }
    return devices;
  });
  ipcMain.handle('models:scan-all', (_event, input) => scanInWorker('all', input?.directories, input?.favorites, input?.recentModels));
  ipcMain.handle('models:scan', (_event, input) => scanInWorker('models', input.directories, input.favorites, input.recentModels));
  ipcMain.handle('models:assets', (_event, directories) => scanInWorker('assets', directories));
  ipcMain.handle('models:check', (_event, file) => {
    const settings = json('settings.json', { modelDirectories: [] });
    if (typeof file !== 'string' || !registered(file, settings.modelDirectories)) {
      throw Error('模型文件不属于当前已添加的模型目录，无法校验。');
    }
    return workerRequest('model-scan-worker.cjs', { mode: 'check', file });
  });
  ipcMain.handle('models:reveal', (_event, file) => {
    const settings = json('settings.json', { modelDirectories: [] });
    if (typeof file !== 'string' || !registered(file, settings.modelDirectories)) {
      throw Error('模型文件不属于当前已添加的模型目录。');
    }
    shell.showItemInFolder(file);
    return true;
  });
  ipcMain.handle('models:search-online', (_event, input) => searchGgufModels(input));
  ipcMain.handle('models:repo-files', (_event, input) => listRepoGgufFiles(input));
  ipcMain.handle('models:download', async (_event, input) => {
    const settings = json('settings.json', { modelDirectories: [] });
    const targetDir = typeof input?.targetDir === 'string' ? input.targetDir : settings.modelDirectories[0] || '';
    const allowed = targetDir && settings.modelDirectories.some(dir => path.resolve(dir).toLowerCase() === path.resolve(targetDir).toLowerCase());
    if (!allowed) throw Error('目标目录不属于当前已添加的模型目录，请先在模型库中添加目录。');
    const result = await downloadManager.download({
      id: String(input?.id || crypto.randomUUID()),
      repoId: String(input?.repoId || ''),
      filename: String(input?.filename || ''),
      url: String(input?.url || ''),
      targetDir,
      onProgress: payload => {
        if (win && !win.isDestroyed()) win.webContents.send('models:download-progress', payload);
      },
    });
    try {
      if (!smokeTest && settings.desktopNotifications !== false && Notification && Notification.isSupported()) {
        new Notification({ title: 'LlamaDeck 模型下载完成', body: path.basename(result.path) }).show();
      }
    } catch {}
    return result;
  });
  ipcMain.handle('models:download-cancel', (_event, id) => downloadManager.cancel(String(id || '')));
  ipcMain.handle('models:trash', async (_event, file) => {
    const settings = json('settings.json', { modelDirectories: [] });
    if (typeof file !== 'string' || !registered(file, settings.modelDirectories)) {
      throw Error('模型文件不属于当前已添加的模型目录，无法移入回收站。');
    }
    await shell.trashItem(file);
    return true;
  });
  ipcMain.handle('models:cleanup-parts', () => {
    const settings = json('settings.json', { modelDirectories: [] });
    return cleanupPartFiles(settings.modelDirectories || []);
  });
  ipcMain.handle('models:quantize', async (_event, input) => {
    const settings = json('settings.json', { engines: [], modelDirectories: [] });
    const engine = settings.engines.find(e => e.id === input?.engineId);
    if (!engine) throw Error('请先选择一个有效的 llama.cpp 引擎。');
    const sourceFile = String(input?.sourceFile || '');
    if (!registered(sourceFile, settings.modelDirectories)) throw Error('源模型不属于已注册的模型目录。');
    return modelToolRunner.quantize({
      engineDir: engine.path,
      sourceFile,
      quantType: String(input?.quantType || 'Q4_K_M'),
      onLog: text => { if (win && !win.isDestroyed()) win.webContents.send('models:tool-log', text); },
    });
  });
  ipcMain.handle('models:merge-shards', async (_event, input) => {
    const settings = json('settings.json', { engines: [], modelDirectories: [] });
    const engine = settings.engines.find(e => e.id === input?.engineId);
    if (!engine) throw Error('请先选择一个有效的 llama.cpp 引擎。');
    const sourceFile = String(input?.sourceFile || '');
    if (!registered(sourceFile, settings.modelDirectories)) throw Error('源模型不属于已注册的模型目录。');
    return modelToolRunner.mergeShards({
      engineDir: engine.path,
      sourceFile,
      onLog: text => { if (win && !win.isDestroyed()) win.webContents.send('models:tool-log', text); },
    });
  });
  ipcMain.handle('models:tool-cancel', () => modelToolRunner.cancel());
  ipcMain.handle('engine:check-release', () => new Promise((resolve, reject) => {
    const req = https.get(
      'https://api.github.com/repos/ggml-org/llama.cpp/releases/latest',
      { headers: { 'User-Agent': 'LlamaDeck', Accept: 'application/vnd.github+json' }, timeout: 6000 },
      res => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { raw += chunk; });
        res.on('end', () => {
          if (res.statusCode !== 200) { reject(Error(`GitHub API 返回状态 ${res.statusCode}`)); return; }
          try {
            const data = JSON.parse(raw);
            const assets = (Array.isArray(data.assets) ? data.assets : [])
              .filter(a => typeof a?.name === 'string' && /win.*x64.*\.zip$/i.test(a.name) && typeof a.browser_download_url === 'string')
              .slice(0, 8)
              .map(a => ({ name: a.name, url: a.browser_download_url, sizeMB: Math.round((Number(a.size) || 0) / 1048576) }));
            resolve({ tag: String(data.tag_name || ''), url: String(data.html_url || 'https://github.com/ggml-org/llama.cpp/releases'), publishedAt: String(data.published_at || ''), assets });
          } catch (error) { reject(error); }
        });
      },
    );
    req.on('timeout', () => { req.destroy(); reject(Error('连接 GitHub Releases 超时')); });
    req.on('error', error => reject(error));
  }));
  ipcMain.handle('engine:download-release', async (_event, input) => {
    const url = String(input?.url || '');
    const name = String(input?.name || 'llama-release.zip').replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!url.startsWith('https://github.com/ggml-org/llama.cpp/releases/download/')) {
      throw Error('仅允许从官方 ggml-org/llama.cpp Releases 下载发布包。');
    }
    const picked = await dialog.showOpenDialog(win, { title: '选择引擎解压存放目录', properties: ['openDirectory', 'createDirectory'] });
    if (picked.canceled || !picked.filePaths[0]) return undefined;
    const baseDir = picked.filePaths[0];
    const targetDir = path.join(baseDir, name.replace(/\.zip$/i, ''));
    const zipPath = path.join(baseDir, `${name}.downloading.zip`);
    const downloadFile = (targetUrl, depth = 0) => new Promise((resolve, reject) => {
      if (depth > 5) { reject(Error('重定向次数过多')); return; }
      const req = https.get(targetUrl, { headers: { 'User-Agent': 'LlamaDeck' }, timeout: 30000 }, res => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          downloadFile(res.headers.location, depth + 1).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) { res.resume(); reject(Error(`下载失败 (HTTP ${res.statusCode})`)); return; }
        const out = fs.createWriteStream(zipPath);
        res.pipe(out);
        out.on('finish', () => out.close(() => resolve()));
        out.on('error', reject);
      });
      req.on('timeout', () => { req.destroy(); reject(Error('下载超时')); });
      req.on('error', reject);
    });
    try {
      await downloadFile(url);
      fs.mkdirSync(targetDir, { recursive: true });
      await execute('powershell', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${targetDir.replace(/'/g, "''")}' -Force`], 120000);
      return await engineRecord(targetDir);
    } finally {
      try { fs.rmSync(zipPath, { force: true }); } catch {}
    }
  });
  ipcMain.handle('server:state', () => server);
  ipcMain.handle('server:open-webui', async () => { if (server.status !== 'ready' || !server.endpoint) throw Error('The llama.cpp service is not ready.'); const endpoint = new URL(server.endpoint); const target = `http://127.0.0.1:${endpoint.port || '80'}/`; await shell.openExternal(target); return target; });
  ipcMain.handle('app:open-release-page', async () => { const target = 'https://github.com/ggml-org/llama.cpp/releases'; await shell.openExternal(target); return target; });
  ipcMain.handle('server:validate', async (_event, input) => (await validateLaunch(input, { allowSelfPort: true })).checks);
  ipcMain.handle('server:stats', () => serverStats());
  ipcMain.handle('system:monitor', async () => {
    const settings = json('settings.json', { modelDirectories: [] });
    const snapshot = await collectHardwareSnapshot({
      dataRoot: root(),
      modelDirectories: settings.modelDirectories || [],
      serverPid: server.pid,
    });
    try {
      const threshold = typeof settings.gpuTempAlertC === 'number' ? settings.gpuTempAlertC : 85;
      if (!smokeTest && threshold > 0 && settings.desktopNotifications !== false && Date.now() - lastThermalAlertAt > 180000) {
        const hotGpu = (snapshot?.gpus || []).find(g => typeof g.tempC === 'number' && g.tempC >= threshold);
        if (hotGpu && Notification && Notification.isSupported()) {
          lastThermalAlertAt = Date.now();
          new Notification({
            title: 'LlamaDeck GPU 高温预警',
            body: `${hotGpu.name} 当前温度 ${hotGpu.tempC}°C（已达到设定阈值 ${threshold}°C）`,
          }).show();
        }
      }
    } catch {}
    return snapshot;
  });
  ipcMain.handle('server:models', async () => {
    try {
      const data = await localServerGet('/v1/models', 2500);
      return Array.isArray(data?.data) ? data.data.map(item => String(item.id || '')).filter(Boolean) : [];
    } catch { return []; }
  });
  ipcMain.handle('server:slots', async () => {
    try {
      const data = await localServerGet('/slots', 2000);
      if (!Array.isArray(data)) return [];
      return data.map(slot => ({
        id: Number(slot.id ?? 0),
        isProcessing: Boolean(slot.is_processing),
        nCtx: Number(slot.n_ctx || 0),
        nPast: Number(slot.next_token?.[0]?.n_decoded || slot.n_past || 0),
      }));
    } catch { return []; }
  });
  ipcMain.handle('benchmarks:list', () => {
    try {
      const file = path.join(ensure(), 'benchmarks.json');
      if (!fs.existsSync(file)) return [];
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  });
  ipcMain.handle('benchmarks:save', (_event, entry) => {
    const file = path.join(ensure(), 'benchmarks.json');
    let list = [];
    try { if (fs.existsSync(file)) list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
    if (!Array.isArray(list)) list = [];
    const next = [entry, ...list].slice(0, 30);
    fs.writeFileSync(file, JSON.stringify(next, null, 2));
    return next;
  });
  ipcMain.handle('benchmarks:clear', () => {
    try { fs.rmSync(path.join(ensure(), 'benchmarks.json'), { force: true }); } catch {}
    return [];
  });
  ipcMain.handle('app:login-item-get', () => {
    try { return Boolean(app.getLoginItemSettings().openAtLogin); } catch { return false; }
  });
  ipcMain.handle('app:login-item-set', (_event, openAtLogin) => {
    if (!app.isPackaged) return false;
    app.setLoginItemSettings({ openAtLogin: Boolean(openAtLogin) });
    return Boolean(app.getLoginItemSettings().openAtLogin);
  });
  ipcMain.handle('app:info', () => ({
    name: app.getName(),
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: `${os.platform()} ${os.arch()}`,
    packaged: app.isPackaged,
    dataRoot: root(),
    repoUrl: 'https://github.com/jhlxlml/llamadeck',
    releasesUrl: 'https://github.com/jhlxlml/llamadeck/releases',
  }));
  ipcMain.handle('app:open-data-dir', () => shell.openPath(ensure()));
  ipcMain.handle('app:open-external', (_event, rawUrl) => {
    const allowed = [
      'https://github.com/jhlxlml/llamadeck',
      'https://github.com/jhlxlml/llamadeck/releases',
      'https://github.com/jhlxlml/llamadeck/issues',
      'https://github.com/ggml-org/llama.cpp/releases',
    ];
    const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!allowed.some(prefix => url === prefix || url.startsWith(`${prefix}/`))) {
      throw Error('不支持打开该外部链接');
    }
    return shell.openExternal(url);
  });
  ipcMain.handle('app:check-update', () => new Promise((resolve, reject) => {
    const currentVersion = app.getVersion();
    const parseSemver = v => String(v || '').replace(/^v/i, '').split('.').map(n => Number.parseInt(n, 10) || 0);
    const isNewer = (latest, current) => {
      const a = parseSemver(latest), b = parseSemver(current);
      for (let i = 0; i < 3; i++) {
        if ((a[i] || 0) > (b[i] || 0)) return true;
        if ((a[i] || 0) < (b[i] || 0)) return false;
      }
      return false;
    };
    const req = https.get(
      'https://api.github.com/repos/jhlxlml/llamadeck/releases/latest',
      { headers: { 'User-Agent': `LlamaDeck/${currentVersion}`, Accept: 'application/vnd.github+json' }, timeout: 8000 },
      res => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { raw += chunk; });
        res.on('end', () => {
          if (res.statusCode === 404) {
            resolve({
              currentVersion,
              latestVersion: currentVersion,
              hasUpdate: false,
              noReleaseYet: true,
              url: 'https://github.com/jhlxlml/llamadeck/releases',
              publishedAt: '',
              notes: '',
            });
            return;
          }
          if (res.statusCode !== 200) {
            reject(Error(`GitHub API 返回状态 ${res.statusCode}`));
            return;
          }
          try {
            const data = JSON.parse(raw);
            const tag = String(data.tag_name || '');
            const latestVersion = tag.replace(/^v/i, '') || currentVersion;
            const zipAsset = (Array.isArray(data.assets) ? data.assets : []).find(
              a => typeof a?.name === 'string' && /win-x64-portable\.zip$/i.test(a.name) && typeof a.browser_download_url === 'string',
            );
            resolve({
              currentVersion,
              latestVersion,
              tag: tag || `v${latestVersion}`,
              hasUpdate: isNewer(latestVersion, currentVersion),
              noReleaseYet: false,
              url: String(data.html_url || 'https://github.com/jhlxlml/llamadeck/releases'),
              publishedAt: String(data.published_at || ''),
              notes: String(data.body || '').slice(0, 1200),
              ...(zipAsset ? { assetName: zipAsset.name, assetUrl: zipAsset.browser_download_url, assetSizeMB: Math.round((Number(zipAsset.size) || 0) / 1048576) } : {}),
            });
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    req.on('timeout', () => { req.destroy(); reject(Error('连接 GitHub Releases 超时')); });
    req.on('error', reject);
  }));
  ipcMain.handle('app:download-update', async (_event, input) => {
    const url = String(input?.url || '');
    const name = path.basename(String(input?.name || 'LlamaDeck-update.zip')).replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!url.startsWith('https://github.com/jhlxlml/llamadeck/releases/download/') || !name.toLowerCase().endsWith('.zip')) {
      throw Error('仅允许从 LlamaDeck 官方 GitHub Releases 下载更新压缩包');
    }
    const updatesDir = path.join(ensure(), 'updates');
    fs.mkdirSync(updatesDir, { recursive: true });
    const dest = path.join(updatesDir, name);
    const part = `${dest}.part`;
    await new Promise((resolve, reject) => {
      const fetchFile = (targetUrl, depth = 0) => {
        if (depth > 6) { reject(Error('重定向次数过多')); return; }
        https.get(targetUrl, { headers: { 'User-Agent': `LlamaDeck/${app.getVersion()}` }, timeout: 30000 }, res => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            fetchFile(new URL(res.headers.location, targetUrl).toString(), depth + 1);
            return;
          }
          if (res.statusCode !== 200) {
            res.resume();
            reject(Error(`下载失败：HTTP ${res.statusCode}`));
            return;
          }
          const total = Number(res.headers['content-length']) || 0;
          let received = 0;
          let lastEmit = 0;
          const out = fs.createWriteStream(part);
          res.on('data', chunk => {
            received += chunk.length;
            const now = Date.now();
            if (now - lastEmit >= 200) {
              lastEmit = now;
              const percent = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0;
              if (win && !win.isDestroyed()) win.webContents.send('app:update-progress', { percent, received, total });
            }
          });
          out.on('finish', () => {
            try {
              fs.renameSync(part, dest);
              if (win && !win.isDestroyed()) win.webContents.send('app:update-progress', { percent: 100, received, total });
              resolve();
            } catch (e) { reject(e); }
          });
          out.on('error', reject);
          res.on('error', reject);
          res.pipe(out);
        }).on('error', reject);
      };
      fetchFile(url, 0);
    });
    shell.showItemInFolder(dest);
    return { path: dest };
  });
  ipcMain.handle('logs:open', async () => { const directory = path.join(ensure(), 'logs'); fs.mkdirSync(directory, { recursive: true }); return shell.openPath(directory); });
  ipcMain.handle('logs:clear', () => logBuffer.clear());
  ipcMain.handle('server:start', (_event, input) => {
    watchdog.recordStart(input);
    return pool.start(input);
  });
  ipcMain.handle('server:stop', (_event, id) => {
    watchdog.recordManualStop();
    for (const req of activeChatReqs.values()) { try { req.destroy(); } catch {} }
    activeChatReqs.clear();
    return pool.stop(id);
  });
  ipcMain.handle('instances:list', () => pool.snapshot());
  ipcMain.handle('instances:select', (_event, id) => pool.select(id));
  ipcMain.handle('instances:stop-all', () => {
    for (const req of activeChatReqs.values()) { try { req.destroy(); } catch {} }
    activeChatReqs.clear();
    return pool.stopAll();
  });
  ipcMain.handle('server:chat-abort', () => {
    for (const req of activeChatReqs.values()) { try { req.destroy(); } catch {} }
    activeChatReqs.clear();
    return true;
  });
  ipcMain.handle('server:chat-start', (_event, input) => {
    const targetState = input?.instanceId ? pool.snapshot().instances[String(input.instanceId)] : server;
    if (!targetState || targetState.status !== 'ready' || !targetState.endpoint) throw Error('服务尚未就绪，请先启动模型服务。');
    const requestId = String(input?.id || crypto.randomUUID());
    const messages = Array.isArray(input?.messages) ? input.messages : [];
    const endpoint = new URL(targetState.endpoint);
    const body = JSON.stringify({
      model: String(input?.model || 'local-model'),
      messages,
      stream: true,
      ...(typeof input?.temperature === 'number' && Number.isFinite(input.temperature) ? { temperature: input.temperature } : {}),
      ...(typeof input?.maxTokens === 'number' && input.maxTokens > 0 ? { max_tokens: input.maxTokens } : {}),
      ...(input?.responseFormat && typeof input.responseFormat === 'object' ? { response_format: input.responseFormat } : {}),
      ...(Array.isArray(input?.tools) && input.tools.length > 0 ? { tools: input.tools } : {}),
    });
    const sendChatEvent = payload => { if (win && !win.isDestroyed()) win.webContents.send('server:chat-event', payload); };
    const startedAt = Date.now();
    let firstTokenAt = 0;
    let completionChunks = 0;
    let buffer = '';
    const apiKey = targetState.preset?.apiKey || lastLaunchApiKey;
    const headers = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const req = http.request(
      { hostname: '127.0.0.1', port: Number(endpoint.port) || 80, path: '/v1/chat/completions', method: 'POST', headers },
      res => {
        if (res.statusCode && res.statusCode >= 400) {
          let errText = '';
          res.on('data', chunk => { errText += chunk.toString('utf8'); });
          res.on('end', () => { activeChatReqs.delete(requestId); sendChatEvent({ id: requestId, type: 'error', message: `HTTP ${res.statusCode}: ${errText.slice(0, 400)}` }); });
          return;
        }
        res.setEncoding('utf8');
        res.on('data', chunk => {
          buffer += chunk;
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() || '';
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim();
            if (!data || data === '[DONE]') continue;
            try {
              const parsed = JSON.parse(data);
              const delta = parsed?.choices?.[0]?.delta;
              const content = typeof delta?.content === 'string' ? delta.content : '';
              const reasoning = typeof delta?.reasoning_content === 'string' ? delta.reasoning_content : '';
              const toolCalls = Array.isArray(delta?.tool_calls) ? delta.tool_calls : undefined;
              if (content || reasoning || toolCalls) {
                if (!firstTokenAt) firstTokenAt = Date.now();
                completionChunks += 1;
                sendChatEvent({ id: requestId, type: 'delta', content, reasoning, ...(toolCalls ? { toolCalls } : {}) });
              }
            } catch {}
          }
        });
        res.on('end', () => {
          activeChatReqs.delete(requestId);
          const elapsedMs = Math.max(1, Date.now() - startedAt);
          const ttftMs = firstTokenAt ? firstTokenAt - startedAt : elapsedMs;
          const genMs = firstTokenAt ? Math.max(1, Date.now() - firstTokenAt) : elapsedMs;
          const tps = completionChunks ? Number((completionChunks / (genMs / 1000)).toFixed(1)) : 0;
          sendChatEvent({ id: requestId, type: 'done', ttftMs, elapsedMs, completionTokens: completionChunks, tps });
        });
      },
    );
    req.on('error', error => {
      activeChatReqs.delete(requestId);
      sendChatEvent({ id: requestId, type: 'error', message: error.message });
    });
    activeChatReqs.set(requestId, req);
    req.write(body);
    req.end();
    return { id: requestId };
  });
  ipcMain.handle('diagnostics:run', async () => {
    const diagnostics = []; try { ensure(); diagnostics.push({ name: 'Portable data directory', level: 'ok', detail: root() }); } catch (error) { diagnostics.push({ name: 'Portable data directory', level: 'error', detail: String(error), advice: 'Move the application to a writable folder.' }); }
    try { const gpu = (await execute('nvidia-smi', ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader'], 3000)).trim(); diagnostics.push({ name: 'NVIDIA CUDA GPU', level: 'ok', detail: gpu }); } catch { diagnostics.push({ name: 'NVIDIA CUDA GPU', level: 'warning', detail: 'nvidia-smi is not available.', advice: 'CPU builds remain usable; install/update an NVIDIA driver for CUDA builds.' }); }
    const free = await isPortFree(8080); diagnostics.push({ name: 'Default port 8080', level: free ? 'ok' : 'warning', detail: free ? 'Available' : 'Already in use' }); return diagnostics;
  });
}
if (!smokeTest && !app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(async () => {
  ensure();
  if (smokeTest && process.argv.includes('--engine')) {
    const engine = await engineRecord(process.argv[process.argv.indexOf('--engine') + 1]);
    if (!engine.valid) throw Error(engine.message);
    write('settings.json', { engines: [engine] });
    write('presets.json', [{ id: 'smoke', name: 'Smoke', engineId: engine.id }]);
  }
  registerIpc(); createWindow();
}).catch(error => { dialog.showErrorBox('应用启动失败', error.message); app.exit(1); });
app.on('second-instance', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
const quitGuard = createQuitGuard({
  isDirty: () => !smokeTest && hasUnsavedChanges,
  confirm: async () => {
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      const requestId = crypto.randomUUID();
      return new Promise(resolve => {
        const handler = (event, payload) => {
          if (event.sender !== win?.webContents || payload?.requestId !== requestId) return;
          ipcMain.removeListener('app:confirm-quit-reply', handler);
          resolve(Boolean(payload?.confirmed));
        };
        ipcMain.on('app:confirm-quit-reply', handler);
        win.webContents.send('app:confirm-quit', { requestId });
      });
    }
    return (await dialog.showMessageBox(win, { type: 'question', title: '未保存修改', message: '配置或参数汇总有未保存、未应用的修改。', detail: '退出会丢弃这些修改；正在运行的服务会在确认后停止。', buttons: ['返回编辑', '退出并放弃修改'], defaultId: 0, cancelId: 0, noLink: true })).response === 1;
  },
  stop: () => pool.stopAll(), flush: () => logBuffer.flush(), quit: () => app.quit(),
  onError: error => dialog.showErrorBox('退出失败', error.message),
});
app.on('before-quit', event => {
  if (quitGuard.approved) return;
  event.preventDefault();
  void quitGuard.request();
});
app.on('will-quit', () => {
  watchdog.dispose();
  if (tray) {
    try { tray.destroy(); } catch {}
    tray = null;
  }
});
app.on('window-all-closed', () => app.quit());
