const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

function registerChatIpc({ ipcMain, ensure, pool, getServer, getLastApiKey, localServerGet, getWin }) {
  const activeChatReqs = new Map();

  const abortAllChats = () => {
    for (const req of activeChatReqs.values()) {
      try { req.destroy(); } catch {}
    }
    activeChatReqs.clear();
  };

  const benchFile = () => path.join(ensure(), 'benchmarks.json');
  const readBenchmarks = () => {
    try {
      const file = benchFile();
      if (!fs.existsSync(file)) return [];
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  ipcMain.handle('server:models', async () => {
    try {
      const data = await localServerGet('/v1/models', 2500);
      return Array.isArray(data?.data) ? data.data.map((item) => String(item.id || '')).filter(Boolean) : [];
    } catch {
      return [];
    }
  });

  ipcMain.handle('server:slots', async () => {
    try {
      const data = await localServerGet('/slots', 2000);
      if (!Array.isArray(data)) return [];
      return data.map((slot) => ({
        id: Number(slot.id ?? 0),
        isProcessing: Boolean(slot.is_processing),
        nCtx: Number(slot.n_ctx || 0),
        nPast: Number(slot.next_token?.[0]?.n_decoded || slot.n_past || 0),
      }));
    } catch {
      return [];
    }
  });

  ipcMain.handle('benchmarks:list', readBenchmarks);
  ipcMain.handle('benchmarks:save', (_event, entry) => {
    const next = [entry, ...readBenchmarks()].slice(0, 30);
    fs.writeFileSync(benchFile(), JSON.stringify(next, null, 2));
    return next;
  });
  ipcMain.handle('benchmarks:delete', (_event, id) => {
    const next = readBenchmarks().filter(item => item && item.id !== id);
    fs.writeFileSync(benchFile(), JSON.stringify(next, null, 2));
    return next;
  });
  ipcMain.handle('benchmarks:clear', () => {
    try { fs.rmSync(benchFile(), { force: true }); } catch {}
    return [];
  });

  ipcMain.handle('server:chat-abort', () => {
    abortAllChats();
    return true;
  });

  const localServerPost = (pathname, payload, instanceId) => new Promise((resolve, reject) => {
    const targetState = instanceId ? pool.snapshot().instances[String(instanceId)] : getServer();
    if (!targetState || targetState.status !== 'ready' || !targetState.endpoint) {
      reject(Error('服务尚未就绪，请先启动模型服务。'));
      return;
    }
    const endpoint = new URL(targetState.endpoint);
    const body = JSON.stringify(payload);
    const apiKey = targetState.preset?.apiKey || getLastApiKey();
    const startedAt = Date.now();
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(endpoint.port) || 80,
        path: pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        timeout: 30000,
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          if (res.statusCode !== 200) {
            reject(Error(`HTTP ${res.statusCode}: ${raw.slice(0, 260)}`));
            return;
          }
          try {
            resolve({ data: JSON.parse(raw), elapsedMs: Date.now() - startedAt });
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on('timeout', () => { req.destroy(); reject(Error('请求超时')); });
    req.on('error', reject);
    req.write(body);
    req.end();
  });

  ipcMain.handle('server:embeddings', async (_event, input) => {
    const texts = Array.isArray(input?.input) ? input.input.map(String) : [String(input?.input || '')];
    const { data, elapsedMs } = await localServerPost(
      '/v1/embeddings',
      { model: String(input?.model || 'local-model'), input: texts },
      input?.instanceId,
    );
    const vectors = Array.isArray(data?.data) ? data.data.map((d) => (Array.isArray(d?.embedding) ? d.embedding : [])) : [];
    return { vectors, dim: vectors[0]?.length || 0, elapsedMs };
  });

  ipcMain.handle('server:rerank', async (_event, input) => {
    const query = String(input?.query || '');
    const documents = Array.isArray(input?.documents) ? input.documents.map(String) : [];
    const { data, elapsedMs } = await localServerPost(
      '/v1/rerank',
      { model: String(input?.model || 'local-model'), query, documents },
      input?.instanceId,
    );
    const results = Array.isArray(data?.results)
      ? data.results.map((r) => ({ index: Number(r.index ?? 0), score: Number(r.relevance_score ?? r.score ?? 0) }))
      : [];
    return { results, elapsedMs };
  });

  ipcMain.handle('server:chat-start', (_event, input) => {
    const targetState = input?.instanceId ? pool.snapshot().instances[String(input.instanceId)] : getServer();
    if (!targetState || targetState.status !== 'ready' || !targetState.endpoint) {
      throw Error('服务尚未就绪，请先启动模型服务。');
    }
    const requestId = String(input?.id || crypto.randomUUID());
    const messages = Array.isArray(input?.messages) ? input.messages : [];
    const endpoint = new URL(targetState.endpoint);
    const body = JSON.stringify({
      model: String(input?.model || 'local-model'),
      messages,
      stream: true,
      ...(typeof input?.temperature === 'number' && Number.isFinite(input.temperature) ? { temperature: input.temperature } : {}),
      ...(typeof input?.topP === 'number' && Number.isFinite(input.topP) ? { top_p: input.topP } : {}),
      ...(typeof input?.maxTokens === 'number' && input.maxTokens > 0 ? { max_tokens: input.maxTokens } : {}),
      ...(input?.responseFormat && typeof input.responseFormat === 'object' ? { response_format: input.responseFormat } : {}),
      ...(Array.isArray(input?.tools) && input.tools.length > 0 ? { tools: input.tools } : {}),
      ...(typeof input?.enableThinking === 'boolean' ? { chat_template_kwargs: { enable_thinking: input.enableThinking } } : {}),
    });
    const sendChatEvent = (payload) => {
      const win = getWin();
      if (win && !win.isDestroyed()) win.webContents.send('server:chat-event', payload);
    };
    const startedAt = Date.now();
    let firstTokenAt = 0;
    let completionChunks = 0;
    let buffer = '';
    const apiKey = targetState.preset?.apiKey || getLastApiKey();
    const headers = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const req = http.request(
      { hostname: '127.0.0.1', port: Number(endpoint.port) || 80, path: '/v1/chat/completions', method: 'POST', headers },
      (res) => {
        if (res.statusCode && res.statusCode >= 400) {
          let errText = '';
          res.on('data', (chunk) => { errText += chunk.toString('utf8'); });
          res.on('end', () => {
            activeChatReqs.delete(requestId);
            sendChatEvent({ id: requestId, type: 'error', message: `HTTP ${res.statusCode}: ${errText.slice(0, 400)}` });
          });
          return;
        }
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buffer += chunk;
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() || '';
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim();
            if (!data || data === '[DONE]') continue;
            try {
              const delta = JSON.parse(data)?.choices?.[0]?.delta;
              const content = typeof delta?.content === 'string' ? delta.content : '';
              const reasoning = typeof delta?.reasoning_content === 'string' ? delta.reasoning_content : '';
              const toolCalls = Array.isArray(delta?.tool_calls) ? delta.tool_calls : undefined;
              if (content || reasoning || toolCalls) {
                if (!firstTokenAt) firstTokenAt = Date.now();
                completionChunks += 1;
                sendChatEvent({ id: requestId, type: 'delta', content, reasoning, ...(toolCalls ? { toolCalls } : {}) });
              }
            } catch {}
          }
        });
        res.on('end', () => {
          activeChatReqs.delete(requestId);
          const elapsedMs = Math.max(1, Date.now() - startedAt);
          const ttftMs = firstTokenAt ? firstTokenAt - startedAt : elapsedMs;
          const genMs = firstTokenAt ? Math.max(1, Date.now() - firstTokenAt) : elapsedMs;
          const tps = completionChunks ? Number((completionChunks / (genMs / 1000)).toFixed(1)) : 0;
          sendChatEvent({ id: requestId, type: 'done', ttftMs, elapsedMs, completionTokens: completionChunks, tps });
        });
      },
    );
    req.on('error', (error) => {
      activeChatReqs.delete(requestId);
      sendChatEvent({ id: requestId, type: 'error', message: error.message });
    });
    activeChatReqs.set(requestId, req);
    req.write(body);
    req.end();
    return { id: requestId };
  });

  return { abortAllChats };
}

module.exports = { registerChatIpc };
