export type DocumentChunk = {
  index: number;
  text: string;
  score: number;
};

export type RagRetrievalResult = {
  contextText: string;
  usedChunks: number;
  totalChunks: number;
  estimatedTokens: number;
  truncated: boolean;
};

export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3000 && code <= 0x30ff) || (code >= 0xff00 && code <= 0xffef)) {
      cjk++;
    } else {
      other++;
    }
  }
  return Math.max(1, Math.ceil(cjk * 0.72 + other / 3.8));
}

export function chunkText(text: string, maxChars = 1200, overlap = 150): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  if (normalized.length <= maxChars) return [normalized];

  const paragraphs = normalized.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = '';

  const pushCurrent = () => {
    const trimmed = current.trim();
    if (trimmed) chunks.push(trimmed);
  };

  for (const para of paragraphs) {
    if (para.length > maxChars) {
      if (current.trim()) {
        pushCurrent();
        current = '';
      }
      let pos = 0;
      while (pos < para.length) {
        const end = Math.min(para.length, pos + maxChars);
        chunks.push(para.slice(pos, end).trim());
        if (end >= para.length) break;
        pos = Math.max(pos + 1, end - overlap);
      }
      continue;
    }
    if ((current + '\n\n' + para).length > maxChars && current.trim()) {
      pushCurrent();
      const tail = overlap > 0 ? current.slice(-overlap) : '';
      current = tail ? `${tail}\n\n${para}` : para;
    } else {
      current = current ? `${current}\n\n${para}` : para;
    }
  }
  pushCurrent();
  return chunks;
}

function tokenizeQuery(text: string): string[] {
  const lower = text.toLowerCase();
  const tokens = new Set<string>();
  for (const m of lower.matchAll(/[a-z0-9_]{2,}/g)) {
    tokens.add(m[0]);
  }
  const cjkRuns = lower.match(/[\u4e00-\u9fff]{2,}/g) || [];
  for (const run of cjkRuns) {
    for (let i = 0; i < run.length - 1; i++) {
      tokens.add(run.slice(i, i + 2));
    }
  }
  return [...tokens];
}

export function retrieveRelevantChunks(
  docText: string,
  query: string,
  maxBudgetTokens = 2400,
): RagRetrievalResult {
  const normalized = docText.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return { contextText: '', usedChunks: 0, totalChunks: 0, estimatedTokens: 0, truncated: false };
  }
  const fullTokens = estimateTokens(normalized);
  const chunks = chunkText(normalized);
  if (fullTokens <= maxBudgetTokens) {
    return {
      contextText: normalized,
      usedChunks: chunks.length,
      totalChunks: chunks.length,
      estimatedTokens: fullTokens,
      truncated: false,
    };
  }

  const queryTokens = tokenizeQuery(query);
  const scored: DocumentChunk[] = chunks.map((text, index) => {
    const lower = text.toLowerCase();
    let score = 0;
    for (const tok of queryTokens) {
      let idx = 0;
      let hits = 0;
      while ((idx = lower.indexOf(tok, idx)) !== -1 && hits < 5) {
        hits++;
        idx += tok.length;
      }
      if (hits > 0) score += 1 + Math.log1p(hits);
    }
    // Slight prior for opening summary chunk when query is generic
    if (index === 0) score += 0.35;
    return { index, text, score };
  });

  scored.sort((a, b) => b.score - a.score || a.index - b.index);

  const selected: DocumentChunk[] = [];
  let usedTokens = 0;
  for (const item of scored) {
    const tok = estimateTokens(item.text);
    if (selected.length > 0 && usedTokens + tok > maxBudgetTokens) continue;
    selected.push(item);
    usedTokens += tok;
    if (usedTokens >= maxBudgetTokens * 0.92) break;
  }

  selected.sort((a, b) => a.index - b.index);
  const contextText = selected.map((c) => `[片段 #${c.index + 1}/${chunks.length}]\n${c.text}`).join('\n\n---\n\n');
  return {
    contextText,
    usedChunks: selected.length,
    totalChunks: chunks.length,
    estimatedTokens: estimateTokens(contextText),
    truncated: selected.length < chunks.length,
  };
}
