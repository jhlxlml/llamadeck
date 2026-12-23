import { useEffect, useMemo, useRef, useState } from 'react';
import { commandDrafts } from '../command-drafts';
import { confirmDialog } from '../confirm-dialog';
import { runtimeLogs } from '../runtime-log-store';
import type { Engine, InstancePoolSnapshot, PreflightCheck, Preset, ServerState } from '../types';

export function useServerSession({
  preset,
  engines,
  activeEngineId,
  normalizePreset,
  onNotice,
}: {
  preset: Preset;
  engines: Engine[];
  activeEngineId?: string;
  normalizePreset: (value: Preset) => Preset;
  onNotice: (message: string) => void;
}) {
  const [state, setState] = useState<ServerState>({ status: 'stopped' });
  const [pool, setPool] = useState<InstancePoolSnapshot>({ activeId: '', instances: {}, runningCount: 0 });
  const [preflight, setPreflight] = useState<PreflightCheck[]>([]);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const startLock = useRef(false);

  useEffect(() => {
    window.llama?.listInstances?.().then(setPool).catch(() => {});
    if (typeof window.llama?.onPool !== 'function') return;
    return window.llama.onPool(setPool);
  }, []);

  const running = state.status === 'ready' || state.status === 'starting' || Boolean(state.pid);
  const localEndpoint = (state.endpoint || `http://${preset.host}:${preset.port}`)
    .replace('0.0.0.0', '127.0.0.1')
    .replace(/\/$/, '');
  const apiEndpoint = `${localEndpoint}/v1`;

  const preflightKey = useMemo(() => {
    const { name: _ignoredName, ...launchFields } = preset;
    return JSON.stringify(launchFields);
  }, [preset]);

  useEffect(() => {
    let active = true;
    if (state.status === 'ready' || state.status === 'starting') {
      setPreflightLoading(false);
      return () => {
        active = false;
      };
    }
    setPreflightLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const engine = engines.find((item) => item.id === activeEngineId) || engines.find((item) => item.valid);
        const checks = await window.llama.validateServer({ preset, engine });
        if (active) setPreflight(checks);
      } catch {
        if (active) {
          setPreflight([{ name: '启动检查', ok: false, detail: '检查服务状态失败', advice: '确认应用仍在正常运行后重试。' }]);
        }
      } finally {
        if (active) setPreflightLoading(false);
      }
    }, 400);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [preflightKey, engines, activeEngineId, state.status]);

  const startPreset = async (target: Preset) => {
    if (startLock.current) return;
    startLock.current = true;
    try {
      const engine = engines.find((item) => item.id === activeEngineId) || engines.find((item) => item.valid);
      onNotice('');
      const next = await window.llama.startServer({ engine, preset: normalizePreset(target) });
      setState(next);
      if (next.status === 'failed') onNotice(next.message || '启动失败');
    } catch (error) {
      onNotice(String(error));
    } finally {
      startLock.current = false;
    }
  };

  const start = async () => {
    if (commandDrafts.pending(preset.id)) {
      onNotice('参数汇总有未应用修改，请先点击“识别并应用”。');
      return;
    }
    await startPreset(preset);
  };

  const stop = async (id?: string) => {
    try {
      await window.llama.stopServer(id);
      return true;
    } catch (error) {
      onNotice(String(error));
      return false;
    }
  };

  const selectInstance = async (id: string) => {
    try {
      const next = await window.llama?.selectInstance?.(id);
      if (next) setPool(next);
    } catch (error) {
      onNotice(String(error));
    }
  };

  const stopAllInstances = async () => {
    try {
      await window.llama?.stopAllInstances?.();
    } catch (error) {
      onNotice(String(error));
    }
  };

  const restart = async () => {
    if (running && !(await stop())) return;
    await start();
  };

  const openWebUI = async () => {
    try {
      await window.llama.openWebUI();
    } catch (error) {
      onNotice(`无法打开 WebUI：${String(error)}`);
    }
  };

  const openLogs = async () => {
    const error = await window.llama.openLogs();
    if (error) onNotice(error);
  };

  const clearDiskLogs = async () => {
    if (
      !(await confirmDialog({
        title: '清理磁盘日志',
        message: '确定清理磁盘中的运行日志吗？当前服务日志也会停止写入旧文件。',
        confirmLabel: '清理日志',
        danger: true,
      }))
    ) {
      return;
    }
    await window.llama.clearLogs();
    runtimeLogs.clear();
    onNotice('磁盘日志已清理。');
  };

  return {
    state,
    setState,
    pool,
    preflight,
    preflightLoading,
    running,
    apiEndpoint,
    start,
    startPreset,
    stop,
    selectInstance,
    stopAllInstances,
    restart,
    openWebUI,
    openLogs,
    clearDiskLogs,
  };
}
