const { EventEmitter } = require('events');

class InstancePool extends EventEmitter {
  constructor(createController) {
    super();
    this.createController = createController;
    this.controllers = new Map();
    this.states = new Map();
    this.apiKeys = new Map();
    this.activeId = '';
  }

  getController(id) {
    if (!this.controllers.has(id)) {
      const controller = this.createController(id);
      controller.on('state', (next) => {
        this.states.set(id, next);
        if (next.status === 'stopped') {
          this.apiKeys.delete(id);
        }
        this.emit('instance-state', { id, state: next });
        if (this.activeId === id) {
          this.emit('state', next);
        }
        this.emit('pool', this.snapshot());
      });
      controller.on('log', (chunk) => {
        const prefix = this.runningCount() > 1 ? `[${id.slice(0, 8)}] ` : '';
        this.emit('log', { id, chunk, formatted: prefix ? `${prefix}${chunk}` : chunk });
      });
      this.controllers.set(id, controller);
      this.states.set(id, { status: 'stopped' });
    }
    return this.controllers.get(id);
  }

  runningCount() {
    let count = 0;
    for (const st of this.states.values()) {
      if (st.status === 'ready' || st.status === 'starting' || st.pid) count += 1;
    }
    return count;
  }

  activeState() {
    if (this.activeId && this.states.has(this.activeId)) {
      return this.states.get(this.activeId);
    }
    return { status: 'stopped' };
  }

  activeApiKey() {
    return this.apiKeys.get(this.activeId) || '';
  }

  select(id) {
    if (id && this.states.has(id)) {
      this.activeId = id;
      this.emit('state', this.activeState());
      this.emit('pool', this.snapshot());
    }
    return this.snapshot();
  }

  snapshot() {
    const instances = {};
    for (const [id, st] of this.states.entries()) {
      if (st.status !== 'stopped' || id === this.activeId) {
        instances[id] = st;
      }
    }
    return { activeId: this.activeId, instances, runningCount: this.runningCount() };
  }

  async start(input) {
    const id = String(input?.preset?.id || 'default');
    const port = Number(input?.preset?.port || 8080);
    for (const [otherId, st] of this.states.entries()) {
      if (otherId !== id && (st.status === 'ready' || st.status === 'starting') && st.preset?.port === port) {
        throw Error(`端口 ${port} 已被另一个运行中的实例（${st.preset?.name || otherId}）占用，请更换端口。`);
      }
    }
    this.activeId = id;
    this.apiKeys.set(id, String(input?.preset?.apiKey || ''));
    const controller = this.getController(id);
    return controller.start(input);
  }

  async stop(id) {
    const targetId = id || this.activeId;
    if (!targetId || !this.controllers.has(targetId)) {
      return { status: 'stopped' };
    }
    const result = await this.controllers.get(targetId).stop();
    if (this.activeId === targetId) {
      const nextRunning = [...this.states.entries()].find(([, st]) => st.status === 'ready' || st.status === 'starting');
      if (nextRunning) {
        this.activeId = nextRunning[0];
        this.emit('state', nextRunning[1]);
      }
    }
    this.emit('pool', this.snapshot());
    return result;
  }

  async stopAll() {
    const pending = [];
    for (const controller of this.controllers.values()) {
      pending.push(controller.stop());
    }
    await Promise.all(pending);
    this.emit('pool', this.snapshot());
  }
}

module.exports = { InstancePool };
