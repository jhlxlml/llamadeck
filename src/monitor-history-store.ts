import type { HardwareSnapshot } from './types';

export type MonitorSample = {
  at: number;
  cpuPercent: number;
  cpuTempC: number | null;
  memPercent: number;
  gpuTempC: number | null;
  gpuUtil: number | null;
  gpuVramPercent: number | null;
};

const MAX_SAMPLES = 180;
let samples: MonitorSample[] = [];
let latestSnapshot: HardwareSnapshot | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

export const monitorHistory = {
  push(snapshot: HardwareSnapshot) {
    if (!snapshot) return;
    latestSnapshot = snapshot;
    const at = Number(snapshot.timestamp) || Date.now();
    const last = samples[samples.length - 1];
    if (last && Math.abs(at - last.at) < 500) {
      notify();
      return;
    }
    const g0 = snapshot.gpus[0];
    const next: MonitorSample = {
      at,
      cpuPercent: snapshot.cpu.usagePercent,
      cpuTempC: snapshot.cpu.tempC,
      memPercent: snapshot.memory.usedPercent,
      gpuTempC: g0?.tempC ?? null,
      gpuUtil: g0?.utilPercent ?? null,
      gpuVramPercent: g0 && g0.memTotalMB > 0 ? Math.round((g0.memUsedMB / g0.memTotalMB) * 100) : null,
    };
    samples = samples.length >= MAX_SAMPLES ? [...samples.slice(samples.length - MAX_SAMPLES + 1), next] : [...samples, next];
    notify();
  },
  getSnapshot() {
    return samples;
  },
  getLatestHardware() {
    return latestSnapshot;
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
