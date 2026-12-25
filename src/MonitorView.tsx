import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import type { HardwareSnapshot, ServerState } from './types';
import UiIcon from './UiIcon';
import { useI18n } from './i18n-context';
import { serviceStatus } from './runtime-status';
import { runtimeSpeed } from './runtime-log-store';
import { monitorHistory } from './monitor-history-store';

const formatGB = (mb: number) => `${(mb / 1024).toFixed(1)} GB`;
const formatTemp = (tempC: number | null | undefined, decimals = 1) =>
  tempC !== null && tempC !== undefined && Number.isFinite(tempC) ? `${tempC.toFixed(decimals)}°C` : 'N/A';
const formatClock = (ts?: number) => {
  if (!ts) return '—';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};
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
  timestamps,
  max = 100,
  unit = '%',
  tone = 'accent',
  label,
  current,
  startLabel,
  endLabel,
  headerExtra,
}: {
  values: (number | null)[];
  timestamps: number[];
  max?: number;
  unit?: string;
  tone?: 'accent' | 'cool' | 'warm' | 'hot';
  label: string;
  current: string;
  startLabel: string;
  endLabel: string;
  headerExtra?: React.ReactNode;
}) {
  const gradId = useId();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const numeric = values.filter((v): v is number => v !== null && Number.isFinite(v));
  const clean = values.map((v) => (v === null || !Number.isFinite(v) ? 0 : Math.max(0, Math.min(max, v))));
  const plot = clean.length === 1 ? [clean[0], clean[0]] : clean;
  const plotTs = timestamps.length === 1 ? [timestamps[0], timestamps[0]] : timestamps;
  const width = 300;
  const height = 72;
  const padY = 6;
  const usableH = height - padY * 2;
  const toY = (v: number) => height - padY - (v / max) * usableH;
  const step = plot.length > 1 ? width / (plot.length - 1) : width;
  const points = plot.map((v, i) => `${(i * step).toFixed(1)},${toY(v).toFixed(1)}`);
  const linePath = points.length > 1 ? `M ${points.join(' L ')}` : `M 0,${height - padY} L ${width},${height - padY}`;
  const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;
  const lastVal = plot[plot.length - 1] ?? 0;
  const dotTopPct = ((toY(lastVal) / height) * 100).toFixed(2);
  const peak = numeric.length ? Math.max(...numeric) : null;
  const avg = numeric.length ? numeric.reduce((a, b) => a + b, 0) / numeric.length : null;
  const fmtStat = (v: number) => (unit === '°C' ? `${v.toFixed(1)}°C` : `${Math.round(v)}${unit}`);

  const clampedHover = hoverIdx !== null && plot.length > 0 ? Math.min(plot.length - 1, Math.max(0, hoverIdx)) : null;
  const hoverXPct = clampedHover !== null && plot.length > 1 ? (clampedHover / (plot.length - 1)) * 100 : 100;
  const hoverVal = clampedHover !== null ? plot[clampedHover] : null;
  const hoverYPct = hoverVal !== null ? (toY(hoverVal) / height) * 100 : 0;
  const hoverTime = clampedHover !== null ? formatClock(plotTs[clampedHover]) : '';

  return (
    <div className={`s-card s-spark-card s-spark-${tone}`}>
      <div className="s-spark-head">
        <div className="s-spark-head-left">
          <span>{label}</span>
          {headerExtra}
        </div>
        <strong>{current}</strong>
      </div>
      <div
        className="s-spark-plot"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width <= 0 || plot.length <= 1) return;
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          setHoverIdx(Math.round(ratio * (plot.length - 1)));
        }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <span className="s-spark-y s-spark-y-top">{max}{unit}</span>
        <span className="s-spark-y s-spark-y-mid">{Math.round(max / 2)}{unit}</span>
        <svg className="s-spark-svg" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.24" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          <line className="s-spark-gridline" x1="0" y1={padY} x2={width} y2={padY} vectorEffect="non-scaling-stroke" />
          <line className="s-spark-gridline" x1="0" y1={height / 2} x2={width} y2={height / 2} vectorEffect="non-scaling-stroke" />
          <path className="s-spark-area" d={areaPath} fill={`url(#${gradId})`} />
          <path className="s-spark-line" d={linePath} vectorEffect="non-scaling-stroke" />
        </svg>
        {clampedHover !== null && hoverVal !== null ? (
          <>
            <i className="s-spark-crosshair" style={{ left: `${hoverXPct.toFixed(2)}%` }} aria-hidden="true" />
            <i className="s-spark-hover-dot" style={{ left: `${hoverXPct.toFixed(2)}%`, top: `${hoverYPct.toFixed(2)}%` }} aria-hidden="true" />
            <span className={`s-spark-tooltip ${hoverXPct > 65 ? 'align-right' : ''}`} style={{ left: `${hoverXPct.toFixed(2)}%` }}>
              {hoverTime} · <b>{fmtStat(hoverVal)}</b>
            </span>
          </>
        ) : (
          <i className="s-spark-live-dot" style={{ top: `${dotTopPct}%` }} aria-hidden="true" />
        )}
      </div>
      <div className="s-spark-foot">
        <small>{startLabel}</small>
        <small className="s-spark-stats">
          {peak !== null && avg !== null ? `均值 ${fmtStat(avg)} · 峰值 ${fmtStat(peak)}` : '—'}
        </small>
        <small>{endLabel}</small>
      </div>
    </div>
  );
}

export default function MonitorView({ state }: { state: ServerState }) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<HardwareSnapshot | null>(() => monitorHistory.getLatestHardware());
  const allHistory = useSyncExternalStore(monitorHistory.subscribe, monitorHistory.getSnapshot);
  const [intervalMs, setIntervalMs] = useState<number>(2000);
  const [windowSec, setWindowSec] = useState<60 | 300>(60);
  const [gpuTrendMetric, setGpuTrendMetric] = useState<'temp' | 'util' | 'vram'>('temp');
  const [loading, setLoading] = useState(false);
  const liveSpeed = useSyncExternalStore(runtimeSpeed.subscribe, runtimeSpeed.getSnapshot);
  const status = serviceStatus(state);

  const poll = async () => {
    if (typeof window.llama?.systemMonitor !== 'function') return;
    setLoading(true);
    try {
      const next = await window.llama.systemMonitor();
      monitorHistory.push(next);
      setSnapshot(next);
    } catch {}
    finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void poll();
    if (intervalMs <= 0) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void poll();
    }, intervalMs);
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
          <div className="s-mode-switch" role="group" aria-label="趋势时间窗口">
            {(
              [
                [60, '1分钟'],
                [300, '5分钟'],
              ] as const
            ).map(([sec, label]) => (
              <button
                key={sec}
                type="button"
                className={windowSec === sec ? 'active' : ''}
                onClick={() => setWindowSec(sec)}
              >
                {label}
              </button>
            ))}
          </div>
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
                    {gpu.tempC !== null ? `${formatTemp(gpu.tempC, 1)} · ${gLabel}` : 'N/A'}
                  </span>
                </div>
                <div className="s-gpu-main">
                  <div className="s-gpu-rings">
                    <RingGauge
                      size={96}
                      percent={gpu.tempC !== null ? Math.min(100, Math.round((gpu.tempC / 95) * 100)) : 0}
                      valueText={gpu.tempC !== null ? `${Math.round(gpu.tempC)}°` : '—'}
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

      {/* Live Trend Sparklines */}
      {allHistory.length > 0 && (() => {
        const latestAt = allHistory[allHistory.length - 1].at;
        const cutoff = latestAt - windowSec * 1000;
        const history = allHistory.filter((s) => s.at >= cutoff);
        const shown = history.length ? history : [allHistory[allHistory.length - 1]];
        const timestamps = shown.map((s) => s.at);
        const startLabel = formatClock(shown[0]?.at);
        const endLabel = formatClock(shown[shown.length - 1]?.at);
        const g0 = snapshot?.gpus[0];
        const gpuVramNow = g0 && g0.memTotalMB > 0 ? Math.round((g0.memUsedMB / g0.memTotalMB) * 100) : null;
        const gpuSeries =
          gpuTrendMetric === 'util'
            ? { label: 'GPU 核心负载', values: shown.map((s) => s.gpuUtil), unit: '%', current: g0?.utilPercent != null ? `${Math.round(g0.utilPercent)}%` : 'N/A', tone: 'accent' as const }
            : gpuTrendMetric === 'vram'
              ? { label: 'GPU 显存占用', values: shown.map((s) => s.gpuVramPercent), unit: '%', current: gpuVramNow !== null ? `${gpuVramNow}%` : 'N/A', tone: (gpuVramNow !== null && gpuVramNow >= 88 ? 'hot' : gpuVramNow !== null && gpuVramNow >= 68 ? 'warm' : 'cool') as 'cool' | 'warm' | 'hot' }
              : { label: t.monitor.gpuTemp, values: shown.map((s) => s.gpuTempC), unit: '°C', current: formatTemp(g0?.tempC, 1), tone: (thermalTone(g0?.tempC ?? null) === 'none' ? 'cool' : thermalTone(g0?.tempC ?? null)) as 'cool' | 'warm' | 'hot' };
        return (
        <section className="s-spark-grid" aria-label={t.monitor.trendsTitle}>
          <Sparkline
            label={t.monitor.cpuTitle}
            values={shown.map((s) => s.cpuPercent)}
            timestamps={timestamps}
            current={`${Math.round(snapshot?.cpu.usagePercent ?? 0)}%`}
            tone="accent"
            startLabel={startLabel}
            endLabel={endLabel}
          />
          <Sparkline
            label={gpuSeries.label}
            values={gpuSeries.values}
            timestamps={timestamps}
            max={100}
            unit={gpuSeries.unit}
            current={gpuSeries.current}
            tone={gpuSeries.tone}
            startLabel={startLabel}
            endLabel={endLabel}
            headerExtra={(
              <div className="s-spark-tabs" role="tablist" aria-label="GPU 趋势维度">
                {(['temp', 'util', 'vram'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={gpuTrendMetric === k}
                    className={gpuTrendMetric === k ? 'active' : ''}
                    onClick={() => setGpuTrendMetric(k)}
                  >
                    {k === 'temp' ? '温度' : k === 'util' ? '负载' : '显存'}
                  </button>
                ))}
              </div>
            )}
          />
          <Sparkline
            label={t.monitor.memTitle}
            values={shown.map((s) => s.memPercent)}
            timestamps={timestamps}
            current={`${Math.round(snapshot?.memory.usedPercent ?? 0)}%`}
            tone="cool"
            startLabel={startLabel}
            endLabel={endLabel}
          />
        </section>
        );
      })()}

      {/* Storage & Host / Service Overview */}
      <section className="s-monitor-bottom">
        <div className="s-card">
          <h2 className="s-section-title"><UiIcon name="hard-drive" size={16} />{t.monitor.storageTitle}</h2>
          <div className="s-disk-list">
            {(snapshot?.disks || []).length ? (
              (snapshot?.disks || []).map((disk) => (
                <div key={disk.mount} className="s-disk-item">
                  <div className="s-metric-head">
                    <strong>{disk.mount}</strong>
                    <span>
                      {Number(disk.freeGB).toFixed(1)} GB {t.monitor.freeSpace} / {Number(disk.totalGB).toFixed(0)} GB ({Math.round(disk.usedPercent)}%)
                    </span>
                  </div>
                  <div className="s-progress-track">
                    <div
                      className={`s-progress-fill ${disk.usedPercent >= 90 ? 'danger' : ''}`}
                      style={{ width: `${disk.usedPercent}%` }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <p className="s-directory-empty">{t.common.loading}</p>
            )}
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
