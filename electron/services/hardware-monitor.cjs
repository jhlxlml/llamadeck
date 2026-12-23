const os = require('os');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

let prevCpuTimes = null;
let cachedCpuTemp = { value: null, powerW: null, source: '', fetchedAt: 0, miss: false };
let cachedFallbackGpus = { value: null, fetchedAt: 0 };
let cachedSnapshot = { value: null, fetchedAt: 0 };
let inflightSnapshot = null;

function execAsync(file, args, timeout = 2000) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, timeout, maxBuffer: 2 * 1024 * 1024 }, (err, stdout) => {
      if (err) reject(err);
      else resolve(String(stdout || ''));
    });
  });
}

function computeCpuPercent() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.irq + cpu.times.idle;
  }
  if (!prevCpuTimes) {
    prevCpuTimes = { idle, total };
    return 0;
  }
  const idleDiff = idle - prevCpuTimes.idle;
  const totalDiff = total - prevCpuTimes.total;
  prevCpuTimes = { idle, total };
  if (totalDiff <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round(((totalDiff - idleDiff) / totalDiff) * 100)));
}

async function readCpuTemperature() {
  const now = Date.now();
  const ttl = cachedCpuTemp.miss ? 60000 : 15000;
  if (cachedCpuTemp.fetchedAt && now - cachedCpuTemp.fetchedAt < ttl) {
    return { tempC: cachedCpuTemp.value, powerW: cachedCpuTemp.powerW, source: cachedCpuTemp.source };
  }
  let tempC = null;
  let powerW = null;
  let source = '';
  if (process.platform === 'win32') {
    try {
      const psScript = [
        '$t = $null; $pw = $null; $src = ""',
        'foreach ($ns in @("root/LibreHardwareMonitor", "root/OpenHardwareMonitor")) {',
        '  if ($null -eq $t) {',
        '    try {',
        '      $sensors = Get-CimInstance -Namespace $ns -ClassName Sensor -ErrorAction Stop',
        '      $cpuT = $sensors | Where-Object { $_.SensorType -eq "Temperature" -and $_.Name -match "CPU Package|Core \\(Tctl/Tdie\\)|Core Max|CPU Core" -and $_.Value -gt 0 -and $_.Value -lt 130 } | Select-Object -First 1',
        '      if ($cpuT) { $t = [math]::Round([double]$cpuT.Value, 1); $src = ($ns -replace "root/", "") }',
        '      $cpuP = $sensors | Where-Object { $_.SensorType -eq "Power" -and $_.Name -match "CPU Package|Package" -and $_.Value -gt 0 } | Select-Object -First 1',
        '      if ($cpuP) { $pw = [math]::Round([double]$cpuP.Value, 1) }',
        '    } catch {}',
        '  }',
        '}',
        'if ($null -eq $t) { try { $z = Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop | Where-Object { $_.CurrentTemperature -gt 2732 -and $_.CurrentTemperature -lt 4232 }; if ($z) { $t = [math]::Round((($z | Measure-Object -Property CurrentTemperature -Maximum).Maximum - 2732) / 10, 1); $src = "ACPI" } } catch {} }',
        'if ($null -eq $t) { try { $z2 = Get-CimInstance -ClassName Win32_PerfFormattedData_Counters_ThermalZoneInformation -ErrorAction Stop | Where-Object { $_.Temperature -gt 273 -and $_.Temperature -lt 423 }; if ($z2) { $t = [math]::Round((($z2 | Measure-Object -Property Temperature -Maximum).Maximum - 273.15), 1); $src = "ThermalZone" } } catch {} }',
        'if ($null -ne $t -or $null -ne $pw) { [Console]::Write("$t|$pw|$src") }',
      ].join('; ');
      const out = (await execAsync('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], 2800)).trim();
      if (out) {
        const [val, pVal, src] = out.split('|');
        const parsed = Number(val);
        if (val && Number.isFinite(parsed) && parsed > 0 && parsed < 130) {
          tempC = parsed;
          source = src || 'WMI';
        }
        const parsedPower = Number(pVal);
        if (pVal && Number.isFinite(parsedPower) && parsedPower > 0 && parsedPower < 1000) {
          powerW = parsedPower;
        }
      }
    } catch {}
  }
  cachedCpuTemp = { value: tempC, powerW, source, fetchedAt: now, miss: tempC === null && powerW === null };
  return { tempC, powerW, source };
}

function parseNumberOrNull(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed || /^\[?n\/a\]?$/i.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

async function readGpus() {
  try {
    const out = (
      await execAsync(
        'nvidia-smi',
        [
          '--query-gpu=index,name,temperature.gpu,utilization.gpu,utilization.memory,memory.used,memory.total,power.draw,power.limit,fan.speed,clocks.current.graphics,driver_version',
          '--format=csv,noheader,nounits',
        ],
        2000,
      )
    ).trim();
    const gpus = out
      .split(/\r?\n/)
      .map((line) => line.split(','))
      .filter((parts) => parts.length >= 12)
      .map((p) => ({
        index: Number(p[0]) || 0,
        name: p[1].trim(),
        vendor: 'NVIDIA',
        tempC: parseNumberOrNull(p[2]),
        utilPercent: parseNumberOrNull(p[3]),
        memUtilPercent: parseNumberOrNull(p[4]),
        memUsedMB: parseNumberOrNull(p[5]) || 0,
        memTotalMB: parseNumberOrNull(p[6]) || 0,
        powerW: parseNumberOrNull(p[7]),
        powerLimitW: parseNumberOrNull(p[8]),
        fanPercent: parseNumberOrNull(p[9]),
        clockMHz: parseNumberOrNull(p[10]),
        driverVersion: p[11].trim(),
      }));
    if (gpus.length) return gpus;
  } catch {}

  const now = Date.now();
  if (cachedFallbackGpus.value && now - cachedFallbackGpus.fetchedAt < 30000) {
    return cachedFallbackGpus.value;
  }
  if (process.platform === 'win32') {
    try {
      const out = (
        await execAsync(
          'powershell',
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            'Get-CimInstance Win32_VideoController | ForEach-Object { "$($_.Name)|$($_.AdapterRAM)|$($_.DriverVersion)" }',
          ],
          2500,
        )
      ).trim();
      const gpus = out
        .split(/\r?\n/)
        .map((line) => line.split('|'))
        .filter((parts) => parts[0]?.trim())
        .map((p, index) => ({
          index,
          name: p[0].trim(),
          vendor: /amd|radeon/i.test(p[0]) ? 'AMD' : /intel/i.test(p[0]) ? 'Intel' : 'GPU',
          tempC: null,
          utilPercent: null,
          memUtilPercent: null,
          memUsedMB: 0,
          memTotalMB: Math.round((Number(p[1]) || 0) / 1048576),
          powerW: null,
          powerLimitW: null,
          fanPercent: null,
          clockMHz: null,
          driverVersion: (p[2] || '').trim(),
        }));
      cachedFallbackGpus = { value: gpus, fetchedAt: now };
      return gpus;
    } catch {}
  }
  return [];
}

function readDisks(pathsToCheck) {
  const seenRoots = new Set();
  const disks = [];
  for (const rawPath of pathsToCheck) {
    if (!rawPath || typeof rawPath !== 'string') continue;
    try {
      const resolved = path.resolve(rawPath);
      const parsed = path.parse(resolved);
      const driveRoot = parsed.root || resolved;
      const key = driveRoot.toLowerCase();
      if (seenRoots.has(key)) continue;
      seenRoots.add(key);
      if (typeof fs.statfsSync === 'function') {
        const stat = fs.statfsSync(driveRoot);
        const totalGB = Number(((stat.blocks * stat.bsize) / 1073741824).toFixed(1));
        const freeGB = Number(((stat.bavail * stat.bsize) / 1073741824).toFixed(1));
        const usedGB = Number(Math.max(0, totalGB - freeGB).toFixed(1));
        disks.push({
          mount: driveRoot.replace(/\\$/, ''),
          totalGB,
          usedGB,
          freeGB,
          usedPercent: totalGB > 0 ? Math.round((usedGB / totalGB) * 100) : 0,
        });
      }
    } catch {}
  }
  return disks;
}

async function readProcessMemoryMB(pid) {
  if (!pid || process.platform !== 'win32') return 0;
  try {
    const text = await execAsync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], 1500);
    const match = text.match(/"([0-9.,]+) K"/i);
    if (match) return Math.round(Number(match[1].replace(/,/g, '')) / 1024);
  } catch {}
  return 0;
}

async function collectHardwareSnapshot({ dataRoot, modelDirectories = [], serverPid } = {}) {
  const now = Date.now();
  if (cachedSnapshot.value && now - cachedSnapshot.fetchedAt < 2500) {
    return cachedSnapshot.value;
  }
  if (inflightSnapshot) return inflightSnapshot;

  inflightSnapshot = (async () => {
    const cpus = os.cpus();
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = Math.max(0, totalMem - freeMem);

    const [cpuTemp, gpus, processMemoryMB] = await Promise.all([
      readCpuTemperature(),
      readGpus(),
      readProcessMemoryMB(serverPid),
    ]);

    const disks = readDisks([dataRoot, ...modelDirectories]);

    const snap = {
      timestamp: Date.now(),
      cpu: {
        model: (cpus[0]?.model || 'Unknown CPU').trim(),
        cores: cpus.length,
        speedMHz: cpus[0]?.speed || 0,
        usagePercent: computeCpuPercent(),
        tempC: cpuTemp.tempC,
        powerW: cpuTemp.powerW,
        tempSource: cpuTemp.source,
      },
      memory: {
        totalMB: Math.round(totalMem / 1048576),
        usedMB: Math.round(usedMem / 1048576),
        freeMB: Math.round(freeMem / 1048576),
        usedPercent: totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : 0,
        processMB: processMemoryMB,
      },
      gpus,
      disks,
      system: {
        hostname: os.hostname(),
        platform: typeof os.version === 'function' ? os.version() : `${os.type()} ${os.release()}`,
        arch: os.arch(),
        uptimeSec: Math.floor(os.uptime()),
        dataRoot: dataRoot || '',
      },
    };
    cachedSnapshot = { value: snap, fetchedAt: Date.now() };
    return snap;
  })();

  try {
    return await inflightSnapshot;
  } finally {
    inflightSnapshot = null;
  }
}

module.exports = { collectHardwareSnapshot };
