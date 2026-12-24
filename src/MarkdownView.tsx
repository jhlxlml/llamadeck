import { memo, useState } from 'react';
import UiIcon from './UiIcon';
import { toastStore } from './toast-store';

type Block =
  | { type: 'code'; lang: string; content: string }
  | { type: 'text'; content: string };

function splitBlocks(source: string): Block[] {
  const blocks: Block[] = [];
  const regex = /```([a-zA-Z0-9_+-]*)\r?\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(source)) !== null) {
    if (match.index > lastIndex) {
      blocks.push({ type: 'text', content: source.slice(lastIndex, match.index) });
    }
    blocks.push({ type: 'code', lang: match[1] || 'code', content: match[2].replace(/\r?\n$/, '') });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < source.length) {
    blocks.push({ type: 'text', content: source.slice(lastIndex) });
  }
  return blocks;
}

function renderInline(line: string) {
  const parts: React.ReactNode[] = [];
  const regex = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = regex.exec(line)) !== null) {
    if (match.index > last) parts.push(line.slice(last, match.index));
    const token = match[0];
    if (token.startsWith('`')) {
      parts.push(<code key={key++} className="s-md-inline">{token.slice(1, -1)}</code>);
    } else if (token.startsWith('**')) {
      parts.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    }
    last = match.index + token.length;
  }
  if (last < line.length) parts.push(line.slice(last));
  return parts;
}

function renderTextBlock(content: string, blockKey: number) {
  const lines = content.split(/\r?\n/);
  const nodes: React.ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyPrefix: string) => {
    if (!listItems.length) return;
    nodes.push(
      <ul key={keyPrefix} className="s-md-list">
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInline(item)}</li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((line, idx) => {
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flushList(`ul-${blockKey}-${idx}`);
      const level = heading[1].length;
      nodes.push(
        <div key={`h-${blockKey}-${idx}`} className={`s-md-h s-md-h${level}`}>
          {renderInline(heading[2])}
        </div>,
      );
      return;
    }
    const bullet = line.match(/^\s*[-*•]\s+(.+)$/);
    if (bullet) {
      listItems.push(bullet[1]);
      return;
    }
    flushList(`ul-${blockKey}-${idx}`);
    if (!line.trim()) {
      nodes.push(<div key={`br-${blockKey}-${idx}`} className="s-md-gap" />);
    } else {
      nodes.push(
        <p key={`p-${blockKey}-${idx}`} className="s-md-p">
          {renderInline(line)}
        </p>,
      );
    }
  });
  flushList(`ul-${blockKey}-end`);
  return nodes;
}

function detectPreviewKind(lang: string, content: string): 'html' | 'svg' | null {
  const l = lang.toLowerCase().trim();
  const trimmed = content.trim();
  if (l === 'svg' || /^<svg[\s>]/i.test(trimmed)) return 'svg';
  if (l === 'html' || l === 'htm' || /^<!doctype\s+html|^<html[\s>]/i.test(trimmed)) return 'html';
  return null;
}

function buildPreviewDoc(kind: 'html' | 'svg', content: string): string {
  if (kind === 'svg') {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;width:100%;height:100%;display:grid;place-items:center;background:#ffffff;overflow:hidden}svg{max-width:96%;max-height:96%;height:auto}</style></head><body>${content}</body></html>`;
  }
  return content;
}

export default memo(function MarkdownView({ text }: { text: string }) {
  const blocks = splitBlocks(text);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [previewMap, setPreviewMap] = useState<Record<number, boolean>>({});
  const copyCode = async (code: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedIndex(idx);
      window.setTimeout(() => setCopiedIndex((cur) => (cur === idx ? null : cur)), 1500);
      toastStore.push('代码块已复制。', 'success');
    } catch {
      toastStore.push('复制失败，请检查系统剪贴板权限。', 'error');
    }
  };

  return (
    <div className="s-md">
      {blocks.map((block, index) => {
        if (block.type !== 'code') return <div key={index}>{renderTextBlock(block.content, index)}</div>;
        const previewKind = detectPreviewKind(block.lang, block.content);
        const previewOpen = Boolean(previewMap[index]);
        return (
          <div key={index} className="s-md-code">
            <div className="s-md-code-head">
              <span>{block.lang}</span>
              <div className="s-md-code-actions">
                {previewKind && (
                  <button
                    type="button"
                    className={previewOpen ? 'active' : ''}
                    onClick={() => setPreviewMap((prev) => ({ ...prev, [index]: !prev[index] }))}
                  >
                    <UiIcon name={previewOpen ? 'eye-off' : 'play'} size={12} />
                    {previewOpen ? '收起预览' : previewKind === 'svg' ? '渲染 SVG' : '运行预览'}
                  </button>
                )}
                <button type="button" className={copiedIndex === index ? 'is-copied' : ''} onClick={() => void copyCode(block.content, index)}>
                  <UiIcon name={copiedIndex === index ? 'check' : 'copy'} size={12} />
                  {copiedIndex === index ? '已复制' : '复制'}
                </button>
              </div>
            </div>
            {previewKind && previewOpen && (
              <div className="s-md-preview">
                <iframe
                  title={`${previewKind.toUpperCase()} 实时预览`}
                  sandbox={previewKind === 'html' ? 'allow-scripts' : ''}
                  srcDoc={buildPreviewDoc(previewKind, block.content)}
                />
              </div>
            )}
            <pre>
              <code>{block.content}</code>
            </pre>
          </div>
        );
      })}
    </div>
  );
});
