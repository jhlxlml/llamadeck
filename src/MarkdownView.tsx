import { memo, useState, type ReactNode } from 'react';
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

const KEYWORDS = new Set([
  'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'continue',
  'import', 'export', 'from', 'default', 'async', 'await', 'try', 'catch', 'finally', 'throw', 'new', 'class',
  'extends', 'implements', 'interface', 'type', 'enum', 'public', 'private', 'protected', 'readonly', 'static',
  'true', 'false', 'null', 'undefined', 'void', 'typeof', 'instanceof', 'in', 'of', 'as', 'def', 'elif', 'pass',
  'lambda', 'with', 'yield', 'None', 'True', 'False', 'and', 'or', 'not', 'is', 'struct', 'fn', 'pub', 'impl',
  'mut', 'match', 'use', 'mod', 'int', 'float', 'double', 'char', 'bool', 'auto', 'namespace', 'template',
  'select', 'SELECT', 'FROM', 'WHERE', 'INSERT', 'UPDATE', 'DELETE', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'ORDER',
  'GROUP', 'BY', 'LIMIT', 'CREATE', 'TABLE', 'AND', 'OR', 'NOT', 'AS', 'IN', 'ON', 'SET', 'VALUES',
]);

function highlightCode(code: string, lang: string): ReactNode[] {
  const l = lang.toLowerCase().trim();
  if (!code || code.length > 48000) return [code];
  const isHtml = l === 'html' || l === 'htm' || l === 'xml' || l === 'svg';
  const pattern = isHtml
    ? /(<!--[\s\S]*?-->|<\/?[a-zA-Z][\w:-]*|\b[a-zA-Z_:][\w:.-]*(?==)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/g
    : /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b|\b[A-Za-z_]\w*\b(?=\s*\()|\b[A-Za-z_]\w*\b)/g;

  const nodes: ReactNode[] = [];
  let last = 0;
  let key = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(code)) !== null) {
    if (match.index > last) nodes.push(code.slice(last, match.index));
    const tok = match[0];
    let cls = '';
    if (tok.startsWith('//') || tok.startsWith('/*') || tok.startsWith('<!--') || (tok.startsWith('#') && !isHtml && l !== 'css')) {
      cls = 's-tok-comment';
    } else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('`')) {
      cls = 's-tok-string';
    } else if (isHtml && tok.startsWith('<')) {
      cls = 's-tok-keyword';
    } else if (isHtml) {
      cls = 's-tok-attr';
    } else if (/^\d/.test(tok)) {
      cls = 's-tok-number';
    } else if (KEYWORDS.has(tok)) {
      cls = 's-tok-keyword';
    } else if (code[match.index + tok.length] === '(') {
      cls = 's-tok-fn';
    }
    nodes.push(cls ? <span key={key++} className={cls}>{tok}</span> : tok);
    last = match.index + tok.length;
  }
  if (last < code.length) nodes.push(code.slice(last));
  return nodes;
}

const LATEX_SYMBOLS: Record<string, string> = {
  '\\alpha': 'α', '\\beta': 'β', '\\gamma': 'γ', '\\delta': 'δ', '\\epsilon': 'ε', '\\varepsilon': 'ε',
  '\\zeta': 'ζ', '\\eta': 'η', '\\theta': 'θ', '\\lambda': 'λ', '\\mu': 'μ', '\\nu': 'ν', '\\xi': 'ξ',
  '\\pi': 'π', '\\rho': 'ρ', '\\sigma': 'σ', '\\tau': 'τ', '\\phi': 'φ', '\\varphi': 'φ', '\\chi': 'χ',
  '\\psi': 'ψ', '\\omega': 'ω', '\\Gamma': 'Γ', '\\Delta': 'Δ', '\\Theta': 'Θ', '\\Lambda': 'Λ',
  '\\Pi': 'Π', '\\Sigma': 'Σ', '\\Phi': 'Φ', '\\Psi': 'Ψ', '\\Omega': 'Ω',
  '\\times': '×', '\\div': '÷', '\\pm': '±', '\\mp': '∓', '\\cdot': '·', '\\cdots': '⋯', '\\ldots': '…',
  '\\le': '≤', '\\leq': '≤', '\\ge': '≥', '\\geq': '≥', '\\neq': '≠', '\\ne': '≠', '\\approx': '≈',
  '\\equiv': '≡', '\\sim': '∼', '\\propto': '∝', '\\infty': '∞', '\\partial': '∂', '\\nabla': '∇',
  '\\sum': '∑', '\\prod': '∏', '\\int': '∫', '\\to': '→', '\\rightarrow': '→', '\\leftarrow': '←',
  '\\Rightarrow': '⇒', '\\Leftarrow': '⇐', '\\Leftrightarrow': '⇔', '\\iff': '⇔',
  '\\in': '∈', '\\notin': '∉', '\\subset': '⊂', '\\subseteq': '⊆', '\\cup': '∪', '\\cap': '∩',
  '\\forall': '∀', '\\exists': '∃', '\\neg': '¬', '\\land': '∧', '\\lor': '∨', '\\degree': '°',
  '\\quad': '  ', '\\qquad': '    ', '\\,': ' ', '\\;': ' ', '\\:': ' ', '\\!': '', '\\left': '', '\\right': '',
};

function formatLatexText(expr: string): string {
  let s = expr.trim();
  s = s.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\{([^{}]*)\}/g, '$1');
  s = s.replace(/\\sqrt\{([^{}]*)\}/g, '√($1)');
  s = s.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)');
  for (const [cmd, sym] of Object.entries(LATEX_SYMBOLS)) {
    if (s.includes(cmd)) {
      const escaped = cmd.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      s = s.replace(new RegExp(`${escaped}(?![a-zA-Z])`, 'g'), sym);
    }
  }
  return s.replace(/[{}]/g, '').replace(/\s{3,}/g, '  ').trim();
}

function renderMathNodes(expr: string, keyPrefix: string): ReactNode {
  const formatted = formatLatexText(expr);
  const parts: ReactNode[] = [];
  const regex = /(\^\{[^}]+\}|\^[A-Za-z0-9+-]|_\{[^}]+\}|_[A-Za-z0-9+-])/g;
  let last = 0;
  let k = 0;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(formatted)) !== null) {
    if (m.index > last) parts.push(formatted.slice(last, m.index));
    const tok = m[0];
    const inner = tok.slice(1).replace(/^\{|\}$/g, '');
    parts.push(tok.startsWith('^') ? <sup key={`${keyPrefix}-${k++}`}>{inner}</sup> : <sub key={`${keyPrefix}-${k++}`}>{inner}</sub>);
    last = m.index + tok.length;
  }
  if (last < formatted.length) parts.push(formatted.slice(last));
  return parts;
}

function renderInline(line: string) {
  const parts: ReactNode[] = [];
  const regex = /(`[^`]+`|\$\$[^$]+\$\$|\\\([^)]+\\\)|\$(?!\s)[^$\n]+?(?<!\s)\$|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = regex.exec(line)) !== null) {
    if (match.index > last) parts.push(line.slice(last, match.index));
    const token = match[0];
    if (token.startsWith('`')) {
      parts.push(<code key={key++} className="s-md-inline">{token.slice(1, -1)}</code>);
    } else if (token.startsWith('$$')) {
      parts.push(<span key={key++} className="s-math-inline">{renderMathNodes(token.slice(2, -2), `mi-${key}`)}</span>);
    } else if (token.startsWith('\\(')) {
      parts.push(<span key={key++} className="s-math-inline">{renderMathNodes(token.slice(2, -2), `mi-${key}`)}</span>);
    } else if (token.startsWith('$')) {
      parts.push(<span key={key++} className="s-math-inline">{renderMathNodes(token.slice(1, -1), `mi-${key}`)}</span>);
    } else if (token.startsWith('**')) {
      parts.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*')) {
      parts.push(<em key={key++}>{token.slice(1, -1)}</em>);
    }
    last = match.index + token.length;
  }
  if (last < line.length) parts.push(line.slice(last));
  return parts;
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line);
}

function renderTextBlock(content: string, blockKey: number) {
  const lines = content.split(/\r?\n/);
  const nodes: ReactNode[] = [];
  let ulItems: string[] = [];
  let olItems: string[] = [];
  let quoteLines: string[] = [];

  const flushLists = (keyPrefix: string) => {
    if (ulItems.length) {
      nodes.push(
        <ul key={`${keyPrefix}-ul`} className="s-md-list">
          {ulItems.map((item, idx) => <li key={idx}>{renderInline(item)}</li>)}
        </ul>,
      );
      ulItems = [];
    }
    if (olItems.length) {
      nodes.push(
        <ol key={`${keyPrefix}-ol`} className="s-md-list s-md-olist">
          {olItems.map((item, idx) => <li key={idx}>{renderInline(item)}</li>)}
        </ol>,
      );
      olItems = [];
    }
    if (quoteLines.length) {
      nodes.push(
        <blockquote key={`${keyPrefix}-q`} className="s-md-quote">
          {quoteLines.map((q, idx) => <p key={idx}>{renderInline(q)}</p>)}
        </blockquote>,
      );
      quoteLines = [];
    }
  };

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];

    // Block LaTeX math ($$ ... $$ or \[ ... \])
    const singleMath = line.trim().match(/^(?:\$\$(.+)\$\$|\\\[(.+)\\\])$/);
    if (singleMath) {
      flushLists(`mb-${blockKey}-${idx}`);
      nodes.push(
        <div key={`mb-${blockKey}-${idx}`} className="s-math-block">
          {renderMathNodes(singleMath[1] || singleMath[2], `mb-${blockKey}-${idx}`)}
        </div>,
      );
      continue;
    }
    if (line.trim() === '$$' || line.trim() === '\\[') {
      flushLists(`mbm-${blockKey}-${idx}`);
      const endTok = line.trim() === '$$' ? '$$' : '\\]';
      const mathLines: string[] = [];
      let j = idx + 1;
      while (j < lines.length && lines[j].trim() !== endTok) {
        mathLines.push(lines[j]);
        j += 1;
      }
      if (j < lines.length) {
        idx = j;
        nodes.push(
          <div key={`mbm-${blockKey}-${idx}`} className="s-math-block">
            {renderMathNodes(mathLines.join(' '), `mbm-${blockKey}-${idx}`)}
          </div>,
        );
        continue;
      }
    }

    // Markdown Table detection
    if (line.includes('|') && idx + 1 < lines.length && isTableSeparator(lines[idx + 1])) {
      flushLists(`t-${blockKey}-${idx}`);
      const headers = splitTableRow(line);
      const rows: string[][] = [];
      idx += 2;
      while (idx < lines.length && lines[idx].includes('|') && lines[idx].trim()) {
        rows.push(splitTableRow(lines[idx]));
        idx += 1;
      }
      idx -= 1;
      nodes.push(
        <div key={`tbl-${blockKey}-${idx}`} className="s-md-table-wrap">
          <table className="s-md-table">
            <thead>
              <tr>{headers.map((h, hi) => <th key={hi}>{renderInline(h)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri}>{headers.map((_, ci) => <td key={ci}>{renderInline(row[ci] || '')}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flushLists(`h-${blockKey}-${idx}`);
      const level = heading[1].length;
      nodes.push(
        <div key={`h-${blockKey}-${idx}`} className={`s-md-h s-md-h${level}`}>
          {renderInline(heading[2])}
        </div>,
      );
      continue;
    }

    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      flushLists(`hr-${blockKey}-${idx}`);
      nodes.push(<hr key={`hr-${blockKey}-${idx}`} className="s-md-hr" />);
      continue;
    }

    const quote = line.match(/^\s*>\s?(.*)$/);
    if (quote) {
      if (ulItems.length || olItems.length) flushLists(`q-${blockKey}-${idx}`);
      quoteLines.push(quote[1]);
      continue;
    }

    const bullet = line.match(/^\s*[-*•]\s+(.+)$/);
    if (bullet) {
      if (olItems.length || quoteLines.length) flushLists(`ul-${blockKey}-${idx}`);
      ulItems.push(bullet[1]);
      continue;
    }

    const ordered = line.match(/^\s*\d+\.\s+(.+)$/);
    if (ordered) {
      if (ulItems.length || quoteLines.length) flushLists(`ol-${blockKey}-${idx}`);
      olItems.push(ordered[1]);
      continue;
    }

    flushLists(`p-${blockKey}-${idx}`);
    if (!line.trim()) {
      nodes.push(<div key={`br-${blockKey}-${idx}`} className="s-md-gap" />);
    } else {
      nodes.push(
        <p key={`p-${blockKey}-${idx}`} className="s-md-p">
          {renderInline(line)}
        </p>,
      );
    }
  }
  flushLists(`end-${blockKey}`);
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

export default memo(function MarkdownView({ text, streaming = false }: { text: string; streaming?: boolean }) {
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
              <code>{streaming ? block.content : highlightCode(block.content, block.lang)}</code>
            </pre>
          </div>
        );
      })}
    </div>
  );
});
