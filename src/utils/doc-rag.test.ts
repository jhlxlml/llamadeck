import { describe, expect, it } from 'vitest';
import { chunkText, estimateTokens, retrieveRelevantChunks } from './doc-rag';

describe('local document RAG utility', () => {
  it('estimates tokens for CJK and English text', () => {
    expect(estimateTokens('hello world')).toBeGreaterThan(0);
    expect(estimateTokens('本地大模型显存分层')).toBeGreaterThan(3);
  });

  it('injects full document when within token budget', () => {
    const res = retrieveRelevantChunks('Short doc about llama.cpp DFlash.', 'What is DFlash?', 1000);
    expect(res.truncated).toBe(false);
    expect(res.usedChunks).toBe(1);
    expect(res.contextText).toContain('DFlash');
  });

  it('retrieves most relevant chunks for long documents exceeding budget', () => {
    const filler = Array.from({ length: 12 }, (_, i) => `Section ${i}: unrelated filler paragraph about weather and gardening.`.repeat(14)).join('\n\n');
    const target = 'Target section: DFlash speculative decoding uses --spec-type draft-dflash and --spec-draft-n-max 15 for 2x speedup.';
    const longDoc = `${filler}\n\n${target}\n\n${filler}`;
    expect(chunkText(longDoc).length).toBeGreaterThan(5);

    const res = retrieveRelevantChunks(longDoc, 'How to configure DFlash speculative decoding?', 600);
    expect(res.truncated).toBe(true);
    expect(res.usedChunks).toBeLessThan(res.totalChunks);
    expect(res.contextText).toContain('draft-dflash');
  });
});
