// Opening the assistant starts a private worker. No listening port or background daemon.
const local = (() => {
  let port, seq = 0;
  const waiting = new Map();
  const badge = document.getElementById("service");
  function state(text, ready) {
    if (!badge) return;
    badge.textContent = text;
    badge.dataset.ready = String(ready);
    document.getElementById("serviceHelp").hidden = ready || text === "正在连接";
  }
  function connect() {
    if (port) return port;
    const p = chrome.runtime.connectNative("com.local.grading_assistant");
    port = p;
    p.onMessage.addListener(async ({id, result, ready, attempt}) => {
      if (p !== port) return;
      if (ready) {
        const task = waiting.get(id);
        let allow = false;
        try { allow = await task?.authorize?.(attempt) === true; } catch { /* never send on uncertainty */ }
        try { p.postMessage({id, ready, allow:allow && !!task && waiting.get(id) === task}); }
        catch { task?.fail(new Error("本机连接中断，未确认发送。")); }
        return;
      }
      waiting.get(id)?.finish(result);
    });
    p.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (p !== port) return;
      port = null;
      state("未连接 · 重试", false);
      for (const job of Array.from(waiting.values())) job.fail(new Error("本机评分未连接。首次使用请运行 Install.cmd，检查扩展 ID 后重试。"));
    });
    return p;
  }
  function request(action, data, signal, authorize) {
    return new Promise((resolve, reject) => {
      const p = connect(), id = ++seq;
      function cleanup() {
        waiting.delete(id);
        signal?.removeEventListener("abort", abort);
      }
      function abort() { cleanup(); reject(signal.reason || new DOMException("已取消", "AbortError")); }
      if (signal?.aborted) return abort();
      signal?.addEventListener("abort", abort, {once:true});
      waiting.set(id, {
        authorize,
        finish(result) {
          cleanup();
          if (action === "info") state(result.error ? "配置异常 · 重试" : "本机已连接", !result.error);
          resolve(result);
        },
        fail(error) { cleanup(); reject(error); }
      });
      try { p.postMessage({id, action, data:authorize ? {...data,guardReady:true} : data}); }
      catch (error) { cleanup(); reject(error); }
    });
  }
  async function check() {
    state("正在连接", false);
    try {
      const info = await request("info", {}, AbortSignal.timeout(8000));
      badge.title = info.error || (info.host + " · " + info.model);
      if (info.error) { port?.disconnect(); port = null; }
    } catch (err) { state("未连接 · 重试", false); badge.title = err.message; }
  }
  if (badge) {
    badge.onclick = check;
    check();
  }
  return request;
})();
