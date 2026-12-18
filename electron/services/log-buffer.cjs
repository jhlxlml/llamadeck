const fs = require('fs/promises');
const path = require('path');
function createLogBuffer(directory, publish, onError = console.error) {
  let pending = '', timer, queue = Promise.resolve();
  async function append(text) {
    await fs.mkdir(directory, { recursive: true });
    const file = path.join(directory, 'server.log');
    const stat = await fs.stat(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (stat?.size > 5 * 1024 * 1024) { await fs.rm(path.join(directory, 'server.previous.log'), { force: true }); await fs.rename(file, path.join(directory, 'server.previous.log')); }
    await fs.appendFile(file, text);
  }
  function flush() {
    clearTimeout(timer); timer = undefined;
    if (!pending) return queue;
    const text = pending; pending = ''; publish(text);
    queue = queue.then(() => append(text)).catch(onError); return queue;
  }
  return { push(text) { pending += text; if (pending.length >= 65536) void flush(); else if (!timer) timer = setTimeout(flush, 150); }, flush,
    async clear() { await flush(); queue = queue.then(async () => { for (const name of ['server.log', 'server.previous.log']) await fs.rm(path.join(directory, name), { force: true }); }); await queue; },
  };
}
module.exports = { createLogBuffer };
