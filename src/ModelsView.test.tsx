import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ModelsView from './ModelsView';
import type { Model } from './types';

const model: Model = { name: 'Example.gguf', path: 'D:\\Models\\Example.gguf', size: 1024, kind: 'model', favorite: false };
const render = (value: Model) => renderToStaticMarkup(<ModelsView models={[value]} query="" directories={['D:\\Models']} onQuery={() => {}} onAddDirectory={() => {}} onScan={() => {}} onRemoveDirectory={() => {}} onUse={() => {}} onToggleFavorite={() => {}} onCheck={async () => ({ valid: true, message: 'OK' })} />);

describe('model library action controls', () => {
  it('uses separate icon controls with accessible favorite state', () => {
    const html = render(model);
    expect(html).toContain('role="group" aria-label="Example.gguf 操作"');
    expect(html).toContain('aria-label="收藏模型 Example.gguf" aria-pressed="false"');
    for (const action of ['s-model-favorite', 's-model-detail', 's-model-use']) {
      expect(html).toMatch(new RegExp(`class="s-model-action ${action}[^"]*"[^>]*><svg`));
    }
    expect(html).toContain('<span>详情</span>');
    expect(html).toContain('<span>设为主模型</span>');
  });

  it('keeps selected favorites and resource-specific action labels', () => {
    const html = render({ ...model, kind: 'mmproj', favorite: true });
    expect(html).toContain('s-model-favorite is-favorite');
    expect(html).toContain('aria-label="取消收藏 Example.gguf" aria-pressed="true"');
    expect(html).toContain('<span>设为视觉投影</span>');
    expect(render({ ...model, kind: 'draft' })).toContain('<span>设为 Draft</span>');
    expect(render({ ...model, kind: 'lora' })).toContain('<span>设为 LoRA</span>');
  });
});
