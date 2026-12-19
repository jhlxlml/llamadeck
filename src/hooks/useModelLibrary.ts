import { useMemo, useRef, useState } from 'react';
import type { Asset, Model } from '../types';

export function useModelLibrary(onNotice: (message: string) => void) {
  const [models, setModels] = useState<Model[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const scanToken = useRef(0);

  const primaryModels = useMemo(() => models.filter((model) => (model.kind || 'model') === 'model'), [models]);
  const draftModels = useMemo(() => models.filter((model) => model.kind === 'draft'), [models]);

  const scan = async (directories: string[], favorites: string[], recentModels: string[] = []) => {
    const token = ++scanToken.current;
    setModelsLoading(true);
    try {
      let nextModels: Model[];
      let nextAssets: Asset[];
      let warnings: string[] = [];
      if (typeof window.llama.scanLibrary === 'function') {
        const result = await window.llama.scanLibrary({ directories, favorites, recentModels });
        nextModels = result.models;
        nextAssets = result.assets;
        warnings = result.warnings || [];
      } else {
        [nextModels, nextAssets] = await Promise.all([
          window.llama.scanModels({ directories, favorites, recentModels }),
          window.llama.scanAssets(directories),
        ]);
      }
      if (token !== scanToken.current) return;
      setModels(nextModels);
      setAssets(nextAssets);
      if (warnings.length) {
        onNotice(`扫描完成，但有 ${warnings.length} 处目录/文件无法读取：${warnings[0]}`);
      }
    } catch (error) {
      if (token === scanToken.current) onNotice(`扫描失败：${String(error)}`);
    } finally {
      if (token === scanToken.current) setModelsLoading(false);
    }
  };

  const clearModelScan = () => {
    scanToken.current += 1;
    setModelsLoading(false);
    setModels([]);
    setAssets([]);
  };

  const invalidateScan = () => {
    scanToken.current += 1;
  };

  return {
    models,
    setModels,
    assets,
    modelsLoading,
    primaryModels,
    draftModels,
    scan,
    clearModelScan,
    invalidateScan,
  };
}
