function createQuitGuard({ isDirty, confirm, stop, flush, quit, onError }) {
  let approved = false, pending = null;
  const guard = {
    get approved() { return approved; },
    request() {
      if (approved) return Promise.resolve(true);
      if (pending) return pending;
      pending = (async () => {
        try {
          if (isDirty() && !(await confirm())) return false;
          await stop(); await flush();
          approved = true; quit(); return true;
        } catch (error) { onError(error); return false; }
        finally { pending = null; }
      })();
      return pending;
    },
  };
  return guard;
}
module.exports = { createQuitGuard };
