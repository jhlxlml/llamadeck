import type { HardwareSnapshot } from './types';

export type MonitorSample = {
  at: number;
  cpuPercent: number;
  cpuTempC: number | null;
  memPercent: number;
  gpuTempC: number | null;
  gpuUtil: number | null;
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
    const next: MonitorSample = {
      at,
      cpuPercent: snapshot.cpu.usagePercent,
      cpuTempC: snapshot.cpu.tempC,
      memPercent: snapshot.memory.usedPercent,
      gpuTempC: snapshot.gpus[0]?.tempC ?? null,
      gpuUtil: snapshot.gpus[0]?.utilPercent ?? null,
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
