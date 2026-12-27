(() => {
  const panels = new Set();
  const sources = new WeakMap();
  let nextId = 0;
  let timer = null;
  let lastTask = null;
  let revision = 0;
  let route = location.href;
  let routeVersion = 0;
  const batchPanels = new Set();

  function visibleText() {
    return (document.body?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 30000);
  }

  function uniqueField(text, pattern) {
    const values = new Set(Array.from(text.matchAll(pattern), match => match[1]));
    return values.size === 1 ? [...values][0] : null;
  }

  function readPage() {
    const text = visibleText();
    const supported = ["www.wylkyj.com", "wylkyj.com"].includes(location.hostname) &&
      location.pathname.startsWith("/yuejuan/") && /评卷|给分板|提交得分/.test(text);
    const review = /正在回评|回评中|取消回评/.test(text);
    const normalized = text.replace(/．/g, ".").replace(/｜/g, "|");
    const header = /(?:^|[\s|])([\u4e00-\u9fffA-Za-z]{1,16})\s*\|\s*(\d{1,3}(?:\.\d+)*)(?![\d.])/g;
    const headers = [...normalized.matchAll(header)];
    const questions = new Set(headers.map(m => m[2]));
    for (const m of normalized.matchAll(/题号\s*[:：]?\s*(\d{1,3}(?:\.\d+)*)(?![\d.])/g)) questions.add(m[1]);
    const question = questions.size === 1 ? [...questions][0] : questions.size ? null
      : uniqueField(normalized, /(?:^|\s)(\d{1,3}(?:\.\d+)*)\s*题/g);
    const codeno = uniqueField(text, /密号\s*[:：]?\s*(\d{5,})/g);
    const meta = sheetBindings.exam(codeno);
    const examName = meta.examName || uniqueField(text, /考试名称\s*[:：]\s*([^\s|]{1,100})/g) || "";
    const examId = meta.examId || (examName ? "name:" + examName : "");
    const names = new Set(headers.map(m => m[1]));
    for (const match of text.matchAll(/(?:学科|科目)\s*[:：]\s*([^\s|]{1,16})/g)) names.add(match[1]);
    if (meta.subjectName) names.add(meta.subjectName);
    const subject = names.size === 1 ? [...names][0] : "";
    const maxScore = uniqueField(normalized, /满分\s*[:：]?\s*(\d+(?:\.\d+)?)\s*分/g);
    const step = uniqueField(normalized, /步长\s*[:：]?\s*(\d+(?:\.\d+)?)\s*分/g);
    if (location.href !== route) {
      route = location.href;
      routeVersion++;
    }
    const task = JSON.stringify([routeVersion, supported, review, examId, subject, question, codeno, maxScore, step]);
    if (task !== lastTask) {
      lastTask = task;
      revision++;
    }
    if (!supported || review) stop();
    return {
      supported, review, examId, examName, subject, question, codeno, revision, running: timer !== null,
      maxScore, step, routeVersion, visible: !document.hidden,
      progress: uniqueField(text, /正在评卷\s*[:：]?\s*(\d+(?:\s*\/\s*\d+)?)/g)?.replace(/\s/g, ""),
      imageCount: document.images.length,
      canvasCount: document.querySelectorAll("canvas").length
    };
  }

  function candidates(codeno) {
    const entries = [];
    for (const node of document.querySelectorAll("img, canvas")) {
      const image = node.tagName === "IMG";
      const width = image ? node.naturalWidth : node.width;
      const height = image ? node.naturalHeight : node.height;
      if ((image && !node.complete) || width < 80 || height < 24) continue;
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      if (!rect.width || !rect.height || style.visibility !== "visible" || style.opacity === "0") continue;
      const src = image ? node.currentSrc || node.src : "";
      const previous = sources.get(node);
      if (!previous || previous.src !== src || previous.width !== width || previous.height !== height) {
        sources.set(node, { id: ++nextId, src, width, height });
      }
      entries.push({ node, id: sources.get(node).id, kind: image ? "图片" : "画布", width, height,
        ...describeRegion(node, rect, src, codeno) });
    }
    return entries;
  }

  function preview({ node, width, height }) {
    const scale = Math.min(1, 1280 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(node, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", 0.9);
    if (!url.startsWith("data:image/jpeg;base64,")) throw new Error("预览生成失败");
    return url;
  }

  // Keep URLs and DOM labels on the page. Only local numeric identities leave it.
  const regions = new Map();
  const parents = new WeakMap();
  let parentId = 0;
  function describeRegion(node, rect, src, codeno) {
    const path = [];
    let marked = false;
    let hint = false;
    const codes = new Set();
    for (let el = node; el && el !== document.body && path.length < 5; el = el.parentElement) {
      for (const name of ["data-codeno", "data-code-no"]) {
        const value = el.getAttribute(name);
        if (value !== null) codes.add(value.trim());
      }
      const labels = [el.id || "", ...Array.from(el.classList || []).sort(),
        el.getAttribute("role") || "", el.getAttribute("data-testid") || ""];
      if (path.length < 2 && labels.some(Boolean)) marked = true;
      if (path.length < 3 && /答题|答卷|作答|answer|response|student[-_]?paper/i.test(labels.join(" "))) hint = true;
      path.push([el.tagName, labels]);
    }
    let origin = "";
    if (src) {
      try {
        const url = new URL(src, location.href);
        origin = url.protocol + url.origin;
      } catch { origin = "unknown"; }
    }
    const key = JSON.stringify([origin, path]);
    if (!regions.has(key)) regions.set(key, regions.size + 1);
    const parent = node.parentElement || node;
    if (!parents.has(parent)) parents.set(parent, ++parentId);
    const binding = !codes.size ? "unknown" : codes.size === 1 && codes.has(codeno) ? "match" : "conflict";
    return { region: regions.get(key), parent: parents.get(parent), marked, hint, binding,
      x: Math.round(rect.left), y: Math.round(rect.top), w: Math.round(rect.width), h: Math.round(rect.height) };
  }

  function snapshot(request) {
    const state = readPage();
    const entries = state.running && state.question && state.codeno ? candidates(state.codeno) : [];
    if (entries.length) state.apiStatus = sheetBindings.check(state, entries);
    state.candidates = entries.map(({ node, ...item }) => item);
    if (!request) return state;
    const selected = entries.find(item => item.id === request.id);
    if (state.revision !== request.revision || !selected) {
      state.error = "答卷或图片已变化，请重新选择。";
      return state;
    }
    if (selected.binding === "conflict") {
      state.error = "所选图片标注的密号与当前答卷不符，请核对。";
      return state;
    }
    try {
      state.preview = { id: selected.id, url: preview(selected) };
    } catch (error) {
      state.crossOrigin = error.name === "SecurityError";
      state.error = state.crossOrigin ? "原图受跨域限制。可手动截取当前标签页可见区域，在本地裁剪所选图片，不保存或上传。" : "无法读取该图片，请等页面加载完成后重试。";
    }
    return state;
  }

  function clearOverlay(element) {
    const style = getComputedStyle(element);
    if (style.opacity === "0") return true;
    if (!/^(DIV|SPAN|SECTION)$/.test(element.tagName) || element.textContent.trim()) return false;
    return /^(transparent|rgba\(0, 0, 0, 0\))$/.test(style.backgroundColor) &&
      style.backgroundImage === "none" && style.boxShadow === "none" &&
      style.filter === "none" && style.backdropFilter === "none" &&
      ["::before", "::after"].every(p => ["none", "normal"].includes(getComputedStyle(element, p).content));
  }

  function checkRegion(node, rect) {
    if (rect.width < 100 || rect.height < 32) return "所选图片显示过小，请核对候选图片。";
    if (rect.left < 0 || rect.top < 0 || rect.right > document.documentElement.clientWidth ||
        rect.bottom > document.documentElement.clientHeight) return "答题图超出可见区，请缩小或移动答题图。";
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      const box = parent.getBoundingClientRect();
      if ((style.overflowX !== "visible" && (rect.left < box.left - 1 || rect.right > box.right + 1)) ||
          (style.overflowY !== "visible" && (rect.top < box.top - 1 || rect.bottom > box.bottom + 1))) {
        return "答题图被页面容器裁切，请缩小答题图。";
      }
    }
    const ignoresPointer = getComputedStyle(node).pointerEvents === "none";
    const points = [0.02, 0.25, 0.5, 0.75, 0.98];
    const transparent = new Map();
    for (const x of points) for (const y of points) {
      const stack = document.elementsFromPoint(rect.left + x * rect.width, rect.top + y * rect.height);
      let found = false;
      for (const layer of stack) {
        if (layer === node || (ignoresPointer && layer === node.parentElement)) {
          found = true;
          break;
        }
        if (!transparent.has(layer)) transparent.set(layer, clearOverlay(layer));
        if (!transparent.get(layer)) return `答题图上方有 ${layer.tagName} 图层，请关闭批注或浮层后重试。`;
      }
      if (!found) return "无法确认答题图可见，请用单份模式核对。";
    }
    return null;
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.type !== "measure" || sender.id !== chrome.runtime.id) return;
    const fail = reason => reply(message.batch ? { error: reason } : null);
    const state = readPage();
    if (document.hidden) return fail("请恢复原阅卷窗口并保持阅卷标签页可见。");
    if (!state.running || !state.question || !state.codeno || state.revision !== message.revision) {
      return fail("答卷或监视状态已变化，请重新核对。");
    }
    const entries = candidates(state.codeno);
    const item = entries.find(entry => entry.id === message.id);
    if (!item) return fail("图片已重新加载，请等加载完成后重试。");
    if (item.binding === "conflict") return fail("所选图片标注的密号与当前答卷不符，请核对。");
    if (window.visualViewport && window.visualViewport.scale !== 1) return fail("请恢复页面手势缩放后重试。");
    const rect = item.node.getBoundingClientRect();
    if (message.batch) {
      const reasonApi = sheetBindings.check(state, entries);
      if (!item.proof || item.proof !== message.target?.proof) {
        return fail(item.proof ? "接口记录已更新，请重新核对。" : "接口校验未通过：" + reasonApi);
      }
      const found = answerLocator.match(entries, message.anchor);
      if (found.ambiguous) return fail("存在多个相似答题区域，无法唯一定位，请人工核对。");
      if (found.item !== item) return fail("答题区域已变化，请重新选择并预览。");
      if (message.target && ["region", "parent", "binding", "x", "y", "w", "h"].some(
        key => item[key] !== message.target[key])) return fail("截图前答题区域发生变化，请重新核对。");
      const reason = checkRegion(item.node, rect);
      if (reason) return fail(reason);
      if (message.formAction) {
        if (!batchPanels.size || !sender.url?.startsWith(chrome.runtime.getURL("popup.html?batch=")))
          return fail("连续窗口未连接。");
        const expected = message.expected;
        if (!expected || ["revision","examId","subject","question","codeno","maxScore","step","progress","routeVersion"]
          .some(k => expected[k] !== state[k])) return fail("页面或任务发生变化，已阻止自动操作。");
        try { return reply(scoreForm.act(message.formAction, state, message)); }
        catch (error) { return fail(error.message); }
      }
    }
    const left = Math.max(0, rect.left);
    const top = Math.max(0, rect.top);
    const right = Math.min(document.documentElement.clientWidth, rect.right);
    const bottom = Math.min(document.documentElement.clientHeight, rect.bottom);
    if (right <= left || bottom <= top) {
      reply(null);
      return;
    }
    reply({ left, top, right, bottom, width: window.innerWidth, height: window.innerHeight,
      x: rect.left, y: rect.top, w: rect.width, h: rect.height, dpr: window.devicePixelRatio,
      question: state.question, codeno: state.codeno, maxScore: state.maxScore, step: state.step,
      routeVersion: state.routeVersion, examId: state.examId, subject: state.subject, proof: item.proof });
  });

  function stop() {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  function refresh() {
    if (!panels.size) {
      readPage();
      return;
    }
    const state = snapshot();
    for (const panel of panels) panel.postMessage(state);
  }

  // Clear stale advice promptly between the regular polling ticks.
  let pendingRefresh;
  function scheduleRefresh() {
    if (!batchPanels.size || timer === null || pendingRefresh) return;
    pendingRefresh = setTimeout(() => {
      pendingRefresh = null;
      if (batchPanels.size && timer !== null) refresh();
    }, 80);
  }
  const observer = new MutationObserver(scheduleRefresh);
  document.addEventListener("wy-grading-updated", scheduleRefresh);
  document.addEventListener("visibilitychange", () => {
    if (batchPanels.size && timer !== null) refresh();
  });
  document.addEventListener("load", event => {
    if (batchPanels.size && event.target.tagName === "IMG") {
      sources.delete(event.target);
      scheduleRefresh();
    }
  }, true);

  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== "grading-panel") return;
    panels.add(port);
    port.onDisconnect.addListener(() => {
      panels.delete(port);
      batchPanels.delete(port);
      if (!batchPanels.size) observer.disconnect();
    });
    port.onMessage.addListener(message => {
      if (message.type === "preview") {
        port.postMessage(snapshot(message));
        return;
      }
      if (message.type === "start" && message.batch) {
        batchPanels.add(port);
        observer.observe(document.body, { subtree: true, childList: true, characterData: true,
          attributes: true, attributeFilter: ["src", "srcset", "hidden", "class", "id", "role", "data-testid",
            "data-codeno", "data-code-no"] });
      }
      if (message.type === "start" && timer === null) timer = setInterval(refresh, 1500);
      if (message.type === "pause") stop();
      refresh();
    });
    port.postMessage(snapshot());
  });
})();
