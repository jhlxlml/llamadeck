function verifyRenderer(win, app) {
  const violations = [];
  win.webContents.on('console-message', entry => {
    if (/Refused to .*content security policy|violates.*content security policy/i.test(entry.message || '')) violations.push(entry.message);
  });
  const timeout = setTimeout(() => { console.error(`Renderer smoke timed out: ${win.webContents.getURL()}`); app.exit(1); }, 15000);
  win.webContents.once('render-process-gone', (_event, details) => { clearTimeout(timeout); console.error('Renderer exited', details); app.exit(1); });
  win.webContents.once('did-fail-load', (_event, code, message) => { clearTimeout(timeout); console.error(code, message); app.exit(1); });
  win.webContents.once('did-finish-load', async () => {
    try {
      await new Promise(resolve => setTimeout(resolve, 500));
      if (process.argv.includes('--dev-smoke-test') && !win.isVisible()) throw Error('Development window is not visible');
      const passed = await win.webContents.executeJavaScript(`(async () => {
        const wait = () => new Promise(resolve => setTimeout(resolve, 100));
        if (!window.llama || !document.querySelector('.simple-app')) throw Error('Missing preload or React root');
        if (!document.querySelector('meta[http-equiv="Content-Security-Policy"]')) throw Error('Missing CSP');
        for (const label of ['模型', '控制台', '设置', '启动']) {
          const button = [...document.querySelectorAll('.s-sidebar nav button')].find(item => item.textContent === label);
          if (!button) throw Error('Missing page ' + label); button.click(); await wait();
          if (!document.querySelector('.s-main')) throw Error('Missing main area');
        }
        const summary = document.querySelector('.s-command textarea');
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
        setter.call(summary, 'llama-server.exe ^\\n  -m base.gguf ^\\n  -c 8192 ^\\n  --flash-attn on ^\\n  --load-mode auto');
        summary.dispatchEvent(new Event('input', { bubbles: true })); await wait();
        document.querySelector('.s-command-actions .primary').click(); await wait();
        if (!summary.value.includes('--load-mode auto') || !summary.value.includes('--flash-attn on')) throw Error('Command values lost');
        document.querySelector('.s-official-summary').click(); await wait();
        for (let attempt = 0; attempt < 50 && document.querySelector('.s-official-toolbar button').textContent.includes('读取中'); attempt++) await wait();
        const row = [...document.querySelectorAll('.s-param-row')].find(item => item.querySelector('code').textContent === '--flash-attn');
        if (!row) throw Error('Missing official parameter');
        row.querySelector('.s-param-switch input').click(); await wait();
        if (summary.value.includes('--flash-attn')) throw Error('Disabled parameter remains');
        document.querySelector('.s-official-summary').click(); await wait();
        document.querySelector('.s-official-summary').click(); await wait();
        const all = document.querySelector('.s-official-toolbar input[type=checkbox]'); all.click(); await wait();
        const metrics = [...document.querySelectorAll('.s-param-row')].find(item => item.querySelector('code').textContent === '--metrics');
        if (metrics) { metrics.querySelector('.s-param-switch input').click(); await wait(); if (!summary.value.includes('--metrics') || summary.value.includes('--metrics disabled')) throw Error('Invalid boolean parameter'); }
        if (document.querySelector('.s-param-error')) throw Error('Official parameter loading failed');
        // Unmount/remount the launch page without losing official filters or
        // a hand-edited command, including a form edit made on return.
        const search = document.querySelector('.s-official-toolbar input:not([type])');
        const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        inputSetter.call(search, 'flash'); search.dispatchEvent(new Event('input', { bubbles: true })); await wait();
        setter.call(summary, summary.value + '\\n  --seed 123'); summary.dispatchEvent(new Event('input', { bubbles: true })); await wait();
        [...document.querySelectorAll('.s-sidebar nav button')].find(item => item.textContent === '模型').click(); await wait();
        [...document.querySelectorAll('.s-sidebar nav button')].find(item => item.textContent === '启动').click(); await wait();
        if (!document.querySelector('.s-official-body') || document.querySelector('.s-official-toolbar input:not([type])').value !== 'flash') throw Error('Official view state lost');
        const restored = document.querySelector('.s-command textarea');
        if (!restored.value.includes('--seed 123')) throw Error('Command draft lost during navigation');
        const context = document.querySelector('.s-grid input[type=number]'); inputSetter.call(context, '2048'); context.dispatchEvent(new Event('input', { bubbles: true })); await wait();
        if (!restored.value.includes('--seed 123') || ![...document.querySelectorAll('.s-command-error')].some(item => item.textContent.includes('上方配置已变更'))) throw Error('Command draft overwritten by form change: ' + JSON.stringify({ context: context.value, summary: restored.value, notices: [...document.querySelectorAll('.s-command-error')].map(item => item.textContent) }));
        console.info('Renderer navigation, draft and CSP regression checks passed');
        return Boolean(document.querySelector('.s-param-list') && document.querySelector('.simple-app'));
      })()`);
      if (!passed) throw Error('Renderer smoke did not pass');
      if (violations.length) throw Error(violations.join('\n'));
      clearTimeout(timeout); console.log('Renderer smoke test passed'); app.quit();
    } catch (error) { console.error(error); clearTimeout(timeout); app.exit(1); }
  });
}
module.exports = { verifyRenderer };
