import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import type { HardwareSnapshot, ServerState } from './types';
import UiIcon from './UiIcon';
import { useI18n } from './i18n-context';
import { serviceStatus } from './runtime-status';
import { runtimeSpeed } from './runtime-log-store';

type Sample = {
  cpuPercent: number;
  cpuTempC: number | null;
  memPercent: number;
  gpuTempC: number | null;
  gpuUtil: number | null;
};

const formatGB = (mb: number) => `${(mb / 1024).toFixed(1)} GB`;
const formatUptime = (sec: number) => {
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  return days > 0 ? `${days}d ${hours}h ${mins}m` : `${hours}h ${mins}m`;
};

function thermalTone(tempC: number | null): 'cool' | 'warm' | 'hot' | 'none' {
  if (tempC === null) return 'none';
  if (tempC >= 78) return 'hot';
  if (tempC >= 60) return 'warm';
  return 'cool';
}

function RingGauge({
  percent,
  valueText,
  subText,
  tone = 'accent',
  size = 96,
}: {
  percent: number;
  valueText: string;
  subText?: string;
  tone?: 'accent' | 'cool' | 'warm' | 'hot';
  size?: number;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const stroke = 7.5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const arc = c * 0.75; // 270-degree studio dial
  const dashOffset = arc - (arc * clamped) / 100;

  return (
    <div className={`s-ring s-ring-${tone}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          className="s-ring-track"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          strokeDasharray={`${arc} ${c}`}
          transform={`rotate(135 ${size / 2} ${size / 2})`}
        />
        <circle
          className="s-ring-fill"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          strokeDasharray={`${arc} ${c}`}
          strokeDashoffset={dashOffset}
          transform={`rotate(135 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="s-ring-center">
        <strong>{valueText}</strong>
        {subText && <small>{subText}</small>}
      </div>
    </div>
  );
}

function Sparkline({
  values,
  max = 100,
  unit = '%',
  tone = 'accent',
  label,
  current,
}: {
  values: (number | null)[];
  max?: number;
  unit?: string;
  tone?: 'accent' | 'cool' | 'warm' | 'hot';
  label: string;
  current: string;
}) {
  const gradId = useId();
  const clean = values.map((v) => (v === null ? 0 : Math.max(0, Math.min(max, v))));
  const width = 260;
  const height = 64;
  const step = clean.length > 1 ? width / (clean.length - 1) : width;
  const points = clean.map((v, i) => `${(i * step).toFixed(1)},${(height - 4 - (v / max) * (height - 10)).toFixed(1)}`);
  const linePath = points.length > 1 ? `M ${points.join(' L ')}` : `M 0,${height - 4} L ${width},${height - 4}`;
  const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;
  const lastPoint = points[points.length - 1]?.split(',') || ['0', String(height - 4)];

  return (
    <div className={`s-card s-spark-card s-spark-${tone}`}>
      <div className="s-spark-head">
        <span>{label}</span>
        <strong>{current}</strong>
      </div>
      <svg className="s-spark-svg" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <path className="s-spark-area" d={areaPath} fill={`url(#${gradId})`} />
        <path className="s-spark-line" d={linePath} />
        <circle className="s-spark-dot" cx={lastPoint[0]} cy={lastPoint[1]} r="3.2" />
      </svg>
      <div className="s-spark-foot">
        <small>0{unit}</small>
        <small>{max}{unit}</small>
      </div>
    </div>
  );
}

export default function MonitorView({ state }: { state: ServerState }) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<HardwareSnapshot | null>(null);
  const [history, setHistory] = useState<Sample[]>([]);
  const [intervalMs, setIntervalMs] = useState<number>(2000);
  const [loading, setLoading] = useState(false);
  const liveSpeed = useSyncExternalStore(runtimeSpeed.subscribe, runtimeSpeed.getSnapshot);
  const status = serviceStatus(state);

  const poll = async () => {
    if (typeof window.llama?.systemMonitor !== 'function') return;
    setLoading(true);
    try {
      const next = await window.llama.systemMonitor();
      setSnapshot(next);
      setHistory((prev) => [
        ...prev.slice(-29),
        {
          cpuPercent: next.cpu.usagePercent,
          cpuTempC: next.cpu.tempC,
          memPercent: next.memory.usedPercent,
          gpuTempC: next.gpus[0]?.tempC ?? null,
          gpuUtil: next.gpus[0]?.utilPercent ?? null,
        },
      ]);
    } catch {}
    finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void poll();
    if (intervalMs <= 0) return;
    const timer = window.setInterval(() => void poll(), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);

  const cpuTone = thermalTone(snapshot?.cpu.tempC ?? null);
  const cpuTempLabel =
    cpuTone === 'hot'
      ? t.monitor.thermalHot
      : cpuTone === 'warm'
        ? t.monitor.thermalWarm
        : cpuTone === 'cool'
          ? t.monitor.thermalCool
          : '';

  return (
    <div className="s-monitor">
      <div className="s-monitor-toolbar">
        <div className="s-monitor-live">
          <span className={`s-live-dot ${intervalMs > 0 ? 'active' : ''}`} />
          <span>{intervalMs > 0 ? `${t.monitor.refreshRate} ${intervalMs / 1000}s` : t.monitor.paused}</span>
        </div>
        <div className="s-monitor-controls">
          <div className="s-mode-switch" role="group" aria-label={t.monitor.refreshRate}>
            {[
              [2000, '2s'],
              [5000, '5s'],
              [0, t.monitor.paused],
            ].map(([ms, label]) => (
              <button
                key={String(ms)}
                type="button"
                className={intervalMs === ms ? 'active' : ''}
                onClick={() => setIntervalMs(Number(ms))}
              >
                {label}
              </button>
            ))}
          </div>
          <button type="button" className="s-icon-btn-sm" title={t.monitor.refreshNow} aria-label={t.monitor.refreshNow} disabled={loading} onClick={() => void poll()}>
            <UiIcon name="refresh" size={14} />
          </button>
        </div>
      </div>

      {/* Hero Hardware & Thermal Gauges */}
      <section className="s-monitor-hero">
        <div className="s-card s-hw-card">
          <div className="s-hw-head">
            <h2 className="s-section-title"><UiIcon name="cpu" size={16} />{t.monitor.cpuTitle}</h2>
            <span className={`s-thermal-pill ${cpuTone}`}>
              <UiIcon name="thermometer" size={13} />
              {snapshot?.cpu.tempC !== null && snapshot?.cpu.tempC !== undefined
                ? `${snapshot.cpu.tempC.toFixed(1)}°C · ${cpuTempLabel}`
                : t.monitor.tempUnavailable}
            </span>
          </div>
          <div className="s-hw-body">
            <RingGauge
              percent={snapshot?.cpu.usagePercent ?? 0}
              valueText={`${snapshot?.cpu.usagePercent ?? 0}%`}
              subText="LOAD"
              tone={snapshot && snapshot.cpu.usagePercent >= 85 ? 'hot' : snapshot && snapshot.cpu.usagePercent >= 60 ? 'warm' : 'accent'}
            />
            <div className="s-hw-specs">
              <strong title={snapshot?.cpu.model}>{snapshot?.cpu.model || t.common.loading}</strong>
              <div className="s-hw-kv">
                <span>{snapshot?.cpu.cores || 0} Threads</span>
                <span>{snapshot?.cpu.speedMHz ? `${(snapshot.cpu.speedMHz / 1000).toFixed(2)} GHz` : '—'}</span>
                {snapshot?.cpu.powerW !== null && snapshot?.cpu.powerW !== undefined && (
                  <span>{t.monitor.power}: {snapshot.cpu.powerW}W</span>
                )}
                {snapshot?.cpu.tempSource && <span>Sensor: {snapshot.cpu.tempSource}</span>}
              </div>
            </div>
          </div>
        </div>

        <div className="s-card s-hw-card">
          <div className="s-hw-head">
            <h2 className="s-section-title"><UiIcon name="activity" size={16} />{t.monitor.memTitle}</h2>
            {Boolean(snapshot?.memory.processMB) && (
              <span className="s-tag accent">
                {t.monitor.processRam} {formatGB(snapshot!.memory.processMB)}
              </span>
            )}
          </div>
          <div className="s-hw-body">
            <RingGauge
              percent={snapshot?.memory.usedPercent ?? 0}
              valueText={`${snapshot?.memory.usedPercent ?? 0}%`}
              subText="RAM"
              tone={snapshot && snapshot.memory.usedPercent >= 88 ? 'hot' : snapshot && snapshot.memory.usedPercent >= 70 ? 'warm' : 'cool'}
            />
            <div className="s-hw-specs">
              <strong>
                {snapshot ? `${formatGB(snapshot.memory.usedMB)} / ${formatGB(snapshot.memory.totalMB)}` : t.common.loading}
              </strong>
              <div className="s-hw-kv">
                <span>{t.monitor.freeSpace}: {snapshot ? formatGB(snapshot.memory.freeMB) : '—'}</span>
              </div>
              <div className="s-progress-track">
                <div className="s-progress-fill" style={{ width: `${snapshot?.memory.usedPercent ?? 0}%` }} />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Multi-GPU Thermal & Power Cards */}
      <section className="s-gpu-grid">
        {snapshot?.gpus?.length ? (
          snapshot.gpus.map((gpu) => {
            const gTone = thermalTone(gpu.tempC);
            const vramPct = gpu.memTotalMB > 0 ? Math.round((gpu.memUsedMB / gpu.memTotalMB) * 100) : 0;
            const gLabel =
              gTone === 'hot' ? t.monitor.thermalHot : gTone === 'warm' ? t.monitor.thermalWarm : gTone === 'cool' ? t.monitor.thermalCool : '';
            return (
              <div key={`${gpu.name}-${gpu.index}`} className="s-card s-gpu-card">
                <div className="s-hw-head">
                  <h2 className="s-section-title">
                    <UiIcon name="zap" size={16} />
                    GPU {gpu.index} · {gpu.name}
                  </h2>
                  <span className={`s-thermal-pill ${gTone}`}>
                    <UiIcon name="thermometer" size={13} />
                    {gpu.tempC !== null ? `${gpu.tempC}°C · ${gLabel}` : 'N/A'}
                  </span>
                </div>
                <div className="s-gpu-main">
                  <div className="s-gpu-rings">
                    <RingGauge
                      size={96}
                      percent={gpu.tempC !== null ? Math.min(100, Math.round((gpu.tempC / 95) * 100)) : 0}
                      valueText={gpu.tempC !== null ? `${gpu.tempC}°` : '—'}
                      subText="TEMP"
                      tone={gTone === 'none' ? 'accent' : gTone}
                    />
                    <RingGauge
                      size={96}
                      percent={gpu.utilPercent ?? 0}
                      valueText={gpu.utilPercent !== null ? `${gpu.utilPercent}%` : '—'}
                      subText="CORE"
                      tone="accent"
                    />
                  </div>
                  <div className="s-gpu-details">
                    <div className="s-metric-head">
                      <span>{t.monitor.vram}</span>
                      <strong>
                        {gpu.memTotalMB > 0 ? `${formatGB(gpu.memUsedMB)} / ${formatGB(gpu.memTotalMB)} (${vramPct}%)` : '—'}
                      </strong>
                    </div>
                    <div className="s-progress-track">
                      <div className="s-progress-fill secondary" style={{ width: `${vramPct}%` }} />
                    </div>
                    <div className="s-gpu-chips">
                      {gpu.powerW !== null && (
                        <span className="s-tag">
                          {t.monitor.power}: {gpu.powerW.toFixed(0)}W{gpu.powerLimitW ? ` / ${gpu.powerLimitW.toFixed(0)}W` : ''}
                        </span>
                      )}
                      {gpu.fanPercent !== null && <span className="s-tag">{t.monitor.fan}: {gpu.fanPercent}%</span>}
                      {gpu.clockMHz !== null && <span className="s-tag">{t.monitor.clock}: {gpu.clockMHz} MHz</span>}
                      {gpu.driverVersion && <span className="s-tag">{t.monitor.driver}: {gpu.driverVersion}</span>}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        ) : (
          <div className="s-card s-hw-card">
            <div className="s-hw-head">
              <h2 className="s-section-title"><UiIcon name="zap" size={16} />{t.monitor.gpuTitle}</h2>
            </div>
            <p className="s-directory-empty">{t.monitor.noGpu}</p>
          </div>
        )}
      </section>

      {/* Live 60s Trend Sparklines */}
      {history.length > 1 && (
        <section className="s-spark-grid" aria-label={t.monitor.trendsTitle}>
          <Sparkline
            label={t.monitor.cpuTitle}
            values={history.map((s) => s.cpuPercent)}
            current={`${snapshot?.cpu.usagePercent ?? 0}%`}
            tone="accent"
          />
          <Sparkline
            label={t.monitor.gpuTemp}
            values={history.map((s) => s.gpuTempC)}
            max={100}
            unit="°C"
            current={snapshot?.gpus[0]?.tempC !== null && snapshot?.gpus[0]?.tempC !== undefined ? `${snapshot.gpus[0].tempC}°C` : 'N/A'}
            tone={thermalTone(snapshot?.gpus[0]?.tempC ?? null) === 'none' ? 'cool' : (thermalTone(snapshot?.gpus[0]?.tempC ?? null) as 'cool' | 'warm' | 'hot')}
          />
          <Sparkline
            label={t.monitor.memTitle}
            values={history.map((s) => s.memPercent)}
            current={`${snapshot?.memory.usedPercent ?? 0}%`}
            tone="cool"
          />
        </section>
      )}

      {/* Storage & Host / Service Overview */}
      <section className="s-monitor-bottom">
        <div className="s-card">
          <h2 className="s-section-title"><UiIcon name="hard-drive" size={16} />{t.monitor.storageTitle}</h2>
          <div className="s-disk-list">
            {(snapshot?.disks || []).map((disk) => (
              <div key={disk.mount} className="s-disk-item">
                <div className="s-metric-head">
                  <strong>{disk.mount}</strong>
                  <span>
                    {disk.freeGB} GB {t.monitor.freeSpace} / {disk.totalGB} GB ({disk.usedPercent}%)
                  </span>
                </div>
                <div className="s-progress-track">
                  <div
                    className={`s-progress-fill ${disk.usedPercent >= 90 ? 'danger' : ''}`}
                    style={{ width: `${disk.usedPercent}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="s-card">
          <h2 className="s-section-title"><UiIcon name="gauge" size={16} />{t.monitor.systemTitle}</h2>
          <dl className="s-sys-dl">
            <dt>{t.monitor.serviceStatus}</dt>
            <dd>
              <span className={`s-tag ${status.className === 'ready' ? 'accent' : ''}`}>{status.label}</span>
              {state.pid ? ` · PID ${state.pid}` : ''}
              {state.endpoint ? ` · ${state.endpoint}` : ''}
            </dd>
            <dt>{t.monitor.inferenceSpeed}</dt>
            <dd>
              {liveSpeed.evalTps ? `${liveSpeed.evalTps.toFixed(1)} tok/s` : '—'}
              {liveSpeed.promptTps ? ` (Prompt ${liveSpeed.promptTps.toFixed(1)} tok/s)` : ''}
            </dd>
            <dt>{t.monitor.hostname}</dt>
            <dd>{snapshot?.system.hostname || '—'}</dd>
            <dt>{t.monitor.os}</dt>
            <dd>{snapshot ? `${snapshot.system.platform} (${snapshot.system.arch})` : '—'}</dd>
            <dt>{t.monitor.uptime}</dt>
            <dd>{snapshot ? formatUptime(snapshot.system.uptimeSec) : '—'}</dd>
            <dt>{t.monitor.dataRoot}</dt>
            <dd className="s-mono-ellipsis" title={snapshot?.system.dataRoot}>{snapshot?.system.dataRoot || '—'}</dd>
          </dl>
        </div>
      </section>
    </div>
  );
}
