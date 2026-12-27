(() => {
  const params = new URLSearchParams(location.search);
  if (!params.has("batch")) return;
  const tabId = Number(params.get("batch"));
  const windowId = Number(params.get("window"));
  $("single").hidden = true;
  $("launch").hidden = true;
  $("batch").hidden = false;
  $("title").textContent = "阅卷工作台";
  document.body.classList.add("continuous");

  const attempted = new Set();
  const probeTasks = new Set();
  const probeImages = new Set();
  let page, preview, batch, job, lastSent, lastKey;
  let stableSince = 0;
  let nextCapture = 0;
  let blockedSince = 0;
  let count = 0;
  let verifiedCount = 0;
  let receipt = null;
  let journal = null;
  let pausedReason = "";
  const ruleKey = s => JSON.stringify([s.routeVersion, s.examId, s.subject, s.question, s.maxScore, s.step]);
  const editor = createRubricEditor(external => {
    if (external && (job || batch)) return pause("细则库中的本题已变更，已暂停，请重新预览并核对。");
    $("consent").checked = false;
    $("advice").textContent = "";
    controls();
  });
  const taskKey = s => JSON.stringify([s.examId, s.subject, s.question, s.codeno]);
  const frameKey = s => JSON.stringify([s.revision, taskKey(s), ruleKey(s), s.target]);
  const valid = s => s?.running && s.supported && s.visible && !s.review && s.question && s.codeno &&
    Number(s.maxScore) > 0 && Number(s.step) > 0 && s.target?.kind === "图片" &&
    Number.isSafeInteger(s.target.proof) && s.target.proof > 0;
  const picker = $("region");
  let menuKey;

  function selectRegion(s, previous) {
    const images = s.candidates.filter(c => c.kind === "图片" && c.proof > 0);
    const key = JSON.stringify(images);
    const selected = images.find(c => String(c.id) === picker.value);
    const found = batch ? answerLocator.match(images, batch.anchor) : {
      item: selected || (key !== menuKey || !previous ? answerLocator.suggest(images) : null)
    };
    if (key !== menuKey) {
      menuKey = key;
      picker.replaceChildren(new Option(images.length ? "请选择已核验图片" : "等待接口与页面匹配", ""));
      images.forEach((c, i) => picker.add(new Option(
        `${i + 1}. ${c.hint ? "疑似答题图 · " : ""}${c.width} × ${c.height} · 左 ${c.x} 上 ${c.y}`, String(c.id))));
    }
    picker.value = String(found.item?.id ?? "");
    return { ...s, target: found.item, ambiguous: found.ambiguous };
  }

  function status(message, kind = "ok") {
    $("status").textContent = message;
    $("status").dataset.kind = kind;
  }

  function controls() {
    const automatic = $("mode").value === "auto";
    $("mode").disabled = $("limit").disabled = Boolean(job || batch);
    $("autoSettings").hidden = !automatic;
    $("once").hidden = automatic;
    $("run").textContent = automatic ? "确认并开始自动提交" : "连续建议";
    $("run").classList?.toggle("danger", automatic);
    $("halt").hidden = !batch && !job;
    picker.disabled = !page?.visible || !page.running || Boolean(job || batch);
    $("sample").disabled = !valid(page) || Boolean(job || batch);
    $("probe").disabled = $("sample").disabled;
    $("probe").textContent = preview?.probe ? "确认区域，开始本机换卷联调" : "本机联调预览（不评分、不上传）";
    $("halt").disabled = !batch && !job;
    editor.lock(Boolean(batch || job));
    $("consent").disabled = !preview || preview.probe || Boolean(batch || job);
    $("run").disabled = $("consent").disabled || !$("consent").checked || !editor.value() || editor.value().length > 8000;
    $("once").disabled = $("run").disabled;
  }

  function clearSheet() {
    preview = null;
    $("sheet").hidden = true;
    $("sheet").removeAttribute("src");
    $("advice").textContent = "";
    $("diagnostics").textContent = "";
    $("consent").checked = false;
  }

  function pause(message, keep = false) {
    if (receipt) {
      clearTimeout(receipt.timer);
      receipt = null;
      message = "提交结果待确认，请查看网站记录，勿重复提交。";
    }
    if (journal) {
      journal.hold(message);
      journal = null;
      message += " 已列入人工复核。";
    }
    pausedReason = message;
    batch = null;
    job?.abort();
    job = null;
    blockedSince = 0;
    if (!keep) clearSheet();
    preview = null;
    $("consent").checked = false;
    status(message, "warning");
    controls();
  }

  function ensureRules() {
    if (!batch?.automatic || !batch.version || editor.savedVersion() !== batch.version ||
        editor.value() !== batch.rules) throw new Error("细则未保存或版本已改变，请重新核对。");
  }

  async function formAction(action, s, controller, ticket, score) {
    const [active] = await chrome.tabs.query({active:true, windowId});
    if (active?.id !== tabId || job !== controller || controller.signal.aborted ||
        !valid(page) || frameKey(page) !== frameKey(s)) throw new Error("答卷变化或已暂停。");
    ensureRules();
    const {revision, examId, subject, question, codeno, maxScore, step, progress, routeVersion} = s;
    const r = await chrome.tabs.sendMessage(tabId, {
      type:"measure", batch:true, formAction:action, revision, id:s.target.id, target:s.target,
      anchor:batch.anchor, ticket, score,
      expected:{revision, examId, subject, question, codeno, maxScore, step, progress, routeVersion}
    }, {frameId:0});
    if (job !== controller || controller.signal.aborted || !r || r.error) throw new Error(r?.error || "页面未确认操作。");
    return r;
  }

  async function submit(s, controller, sheet, ticket, score) {
    journal.update("已评分，尚未填分",score);
    for (let i = 5; i > 0; i--) {
      if (job !== controller || controller.signal.aborted) return;
      status(`建议 ${score} 分 · ${i} 秒后自动填分并提交，可立即暂停`, "warning");
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    if (job !== controller) return;
    const final = await capture(s, controller);
    if (final.url !== sheet.url || final.frame !== sheet.frame || final.layout !== sheet.layout)
      throw new Error("提交前答题图改变，未填分。");
    if (job !== controller) return;
    journal.update("可能已填分，请检查得分框");
    const written = await formAction("fill", s, controller, ticket, score);
    if (!written.filled) throw new Error("未确认填分结果，请人工核实。");
    await new Promise(resolve => setTimeout(resolve, 250));
    if (job !== controller) return;
    const after = await capture(s, controller);
    if (after.url !== sheet.url || after.frame !== sheet.frame || after.layout !== sheet.layout)
      throw new Error("填分后图片变化，请核对网站上的分数。");
    if (job !== controller) return;
    journal.update("提交结果待确认，勿重复提交");
    receipt = {source:s, clicked:false, timer:setTimeout(() => pause("未确认提交。", true), 15000)};
    const sent = await formAction("commit", s, controller, ticket, score);
    if (!sent.clicked || !receipt) throw new Error("未收到提交响应。");
    receipt.clicked = true;
    status("已点击提交，等待网站进度与新卷同时更新…", "warning");
  }

  function observeReceipt(s) {
    const old = receipt.source;
    if (!receipt.clicked || !valid(s)) return;
    if (ruleKey(s) !== batch.rule) return pause("提交后任务变化。");
    if (s.codeno === old.codeno || s.target.id === old.target.id || s.target.proof === old.target.proof) return;
    const [n, total] = String(old.progress).split("/");
    const [next, newTotal] = String(s.progress).split("/");
    if (Number(next) !== Number(n) + 1 || total !== newTotal) return;
    clearTimeout(receipt.timer);
    receipt = null;
    journal.finish();
    journal = null;
    batch.done++;
    $("tally").textContent = `本批已确认提交 ${batch.done} / ${batch.limit} 份`;
    if (batch.done >= batch.limit) return pause("已达到本批上限，已停止。");
    stableSince = performance.now();
    status("网站进度已增加，等待新答卷稳定…");
  }

  async function measure(s, controller) {
    const [active] = await chrome.tabs.query({ active: true, windowId });
    if (active?.id !== tabId || job !== controller) throw new Error("原阅卷标签页不在前台。");
    const r = await chrome.tabs.sendMessage(tabId, {
      type: "measure", id: s.target.id, revision: s.revision, batch: true,
      anchor: batch?.anchor || s.target, target: s.target
    }, { frameId: 0 });
    if (r?.error) throw new Error(r.error);
    if (!r) throw new Error("未取得图片位置，请刷新阅卷页并重新打开连续窗口。");
    if (r.proof !== s.target.proof) throw new Error("接口与页面校验已失效。");
    if (job !== controller || controller.signal.aborted || !valid(page) || frameKey(page) !== frameKey(s) ||
        r.codeno !== s.codeno || ruleKey(r) !== ruleKey(s)) throw new Error("答卷或分值已变化，请重新核对。");
    if (r.left !== r.x || r.top !== r.y || Math.abs(r.right - r.left - r.w) > 0.01 ||
        Math.abs(r.bottom - r.top - r.h) > 0.01) throw new Error("图片被裁切，请调整页面缩放。");
    return r;
  }

  const layout = (s, r) => JSON.stringify([s.target.region, s.target.width, s.target.height,
    ...[r.x, r.y, r.w, r.h, r.width, r.height].map(Math.round), r.dpr]);

  async function capture(s, controller) {
    const delay = nextCapture - performance.now();
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
    const before = await measure(s, controller);
    const image = new Image();
    nextCapture = performance.now() + 600;
    image.src = await chrome.tabs.captureVisibleTab(windowId, { format: "png" });
    await image.decode();
    const after = await measure(s, controller);
    if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error("截图期间页面移动，请重新核对。");
    const url = crop(image, after);
    if (!url.startsWith("data:image/png;base64,")) throw new Error("无法生成预览。");
    return { url, layout: layout(s, after), frame: frameKey(s) };
  }

  async function digestText(text) {
    const bytes = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
  }

  function show(sheet) {
    $("sheet").src = sheet.url;
    $("sheet").hidden = false;
  }

  async function processSheet(sample, probe = false) {
    if (job || !valid(page)) return;
    const s = page;
    const controller = new AbortController();
    job = controller;
    controls();
    const timeout = setTimeout(() => {
      if (job === controller) pause("本次处理超时，请核对原卷及服务商记录。");
    }, 285000);
    try {
      if (sample) {
        clearSheet();
        $("destination").textContent = "";
        status("正在检查本机配置和答题区域…");
        const info = probe ? null : await local("info", {}, AbortSignal.timeout(4000));
        if (job !== controller) return;
        if (!probe && (!info.session || !info.host || !info.model)) throw new Error(info.error || "请检查本机配置。");
        if (!probe && !info.batchGuard) throw new Error("请关闭助手窗口并重新运行 Install.cmd。");
        $("destination").textContent = probe ? "本机联调 · 无网络请求，不生成分数" : `发送目标：${info.host} · ${info.model}`;
        const sheet = await capture(s, controller);
        if (job !== controller) return;
        preview = { ...sheet, session: info?.session, autoGuard:info?.autoGuard, probe };
        show(sheet);
        status(probe ? "请核对预览，再确认区域开始本机联调。" : "仅本地预览。请核对答题图、模型与本题细则。");
        return;
      }
      if (!batch || batch.rule !== ruleKey(s)) throw new Error("没有匹配的已确认细则。");
      const testing = batch.probe === true;
      const automatic = batch.automatic === true;
      const tasks = testing ? probeTasks : attempted;
      if (tasks.has(taskKey(s))) throw new Error(testing ? "本机联调已拦截重复答卷。" : "本窗口已请求过该答卷，不重复发送。请人工复核。");
      status("正在核对答卷和已定位的答题区域…");
      const task = await digestText(taskKey(s));
      const first = preview || await capture(s, controller);
      if (job !== controller) return;
      const sheet = await capture(s, controller);
      if (job !== controller) return;
      if (first.frame !== sheet.frame || first.url !== sheet.url || first.layout !== sheet.layout)
        throw new Error("两次截图不一致，请等答卷稳定后重新核对。");
      if (lastSent?.testing === testing && (lastSent.url === sheet.url || lastSent.id === s.target.id)) throw new Error("图片未更新或与上一份相同，请人工核对。");
      const ticket = automatic ? (await formAction("prepare", s, controller)).ticket : null;
      if (automatic && !ticket) throw new Error("无法确认网站填分控件，未发送。");
      show(sheet);
      preview = null;
      const { question, maxScore, step } = s;
      const payload = { task, question, maxScore, step, rules: batch.rules, image: sheet.url, session: batch.session };
      if (automatic) payload.automatic = true;
      const check = await measure(s, controller);
      if (job !== controller || sheet.layout !== layout(s, check)) throw new Error("答题区域已变化。");
      if (automatic) ensureRules();
      tasks.add(taskKey(s));
      lastSent = { id: s.target.id, url: sheet.url, key: taskKey(s), frame: sheet.frame, testing };
      if (testing) {
        const hash = await digestText(sheet.url);
        if (job !== controller) return;
        if (probeImages.has(hash)) throw new Error("本机联调已拦截重复图片。");
        probeImages.add(hash);
        const verified = await capture(s, controller);
        if (job !== controller) return;
        if (verified.url !== sheet.url || verified.frame !== sheet.frame || verified.layout !== sheet.layout)
          throw new Error("本机联调发现答题图变化，已丢弃旧结果。");
        const c = s.target;
        $("diagnostics").textContent = `联调通过 ${++verifiedCount} 份 · 原图 ${c.width}×${c.height} · 区域 ${c.x},${c.y} ${c.w}×${c.h} · 接口密号和图片地址均一致`;
        status("本机联调中 · 三次截图一致，等待换卷。未发送评分。");
        return;
      }
      journal = reviewQueue.begin(task,s,$("exam").value);
      status("正在连接评分服务，发送前将重新核对答卷…");
      const result = await local("batch-grade", payload, controller.signal, async attempt => {
        if (job !== controller || controller.signal.aborted) return false;
        const now = await capture(s, controller);
        if (job !== controller || now.url !== sheet.url || now.layout !== sheet.layout || now.frame !== sheet.frame) return false;
        if (automatic) ensureRules();
        status(attempt>1 ? "已重新连接并核对答卷，模型评分中…" : "答卷已核对，模型评分中…");
        return true;
      });
      if (job !== controller) return;
      if (result.error) throw new Error(result.error);
      const current = await capture(s, controller);
      if (job !== controller) return;
      if (current.url !== sheet.url || current.frame !== sheet.frame || current.layout !== sheet.layout)
        throw new Error("返回时答题图已变化，已丢弃旧结果。");
      const label = `题号 ${question} · 密号 ${s.codeno}`;
      if (result.score === null) {
        $("advice").textContent = `${label}\n需人工复核：${result.reason}`;
        pause("模型无法可靠评分，已暂停。", true);
        return;
      }
      const units = result.score / Number(step);
      if (!Number.isFinite(result.score) || result.score < 0 || result.score > Number(maxScore) ||
          Math.abs(units - Math.round(units)) > 1e-7 || !result.answer || !result.reason) throw new Error("返回结果无效，请人工复核。");
      $("advice").textContent = `${label} · 建议 ${result.score} / ${maxScore} 分\n识别：${result.answer}\n依据：${result.reason}`;
      if (automatic) {
        journal.update("已评分，等待复核",result.score);
        if (result.eligible !== true) {
          const reason = result.holdReason || "采分点、清晰度或可信度未通过";
          return pause(reason + "，未填分。请人工复核。", true);
        }
        await submit(s, controller, sheet, ticket, result.score);
        return;
      }
      journal.finish();
      journal = null;
      if (batch.once) {
        pause("本份评分已完成，未开启连续评分。请核对建议。", true);
        return;
      }
      count++;
      status(`已评分 ${count} 份 · 请在原网站复核并手动提交，等待换卷。`);
    } catch (error) {
      if (job === controller) pause(`已暂停：${error.name === "AbortError" || error.name === "TimeoutError" ? "请求超时" : error.message} 请检查服务与页面。`);
    } finally {
      clearTimeout(timeout);
      if (job === controller) job = null;
      controls();
    }
  }

  function update(s) {
    const previous = page;
    page = s;
    $("details").replaceChildren();
    if (!s?.supported || s.review || !s.running || !s.visible) {
      editor.sync(null);
      lastKey = null;
      if (!pausedReason || job || batch) pause("阅卷页不可见或监视已停止。请返回普通阅卷页重新核对。");
      else { clearSheet(); controls(); }
      return;
    }
    page = s = selectRegion(s, previous);
    // During a handoff the new code may arrive before its image. Keep the locked
    // draft until we know which task the new sheet belongs to.
    if (!batch || valid(s) || s.examId || !batch.examId) editor.sync(s);
    addDetail("题号", s.question);
    addDetail("答卷密号", s.codeno);
    addDetail("满分 / 步长", `${s.maxScore || '—'} / ${s.step || '—'}`);
    addDetail("进度", s.progress);
    addDetail("接口校验", s.apiStatus || "等待答卷加载");
    if (receipt) {
      if (frameKey(receipt.source) !== frameKey(s)) clearSheet();
      observeReceipt(s);
      return;
    }
    const key = frameKey(s);
    if (lastKey !== key) {
      lastKey = key;
      stableSince = performance.now();
      clearSheet();
      if (job) return pause("处理时答卷发生变化，已暂停并丢弃旧结果。");
      if (!batch && !pausedReason) status("预览答题图，核对标准答案和细则。");
    }
    controls();
    if (batch && !batch.probe && !batch.examId && lastSent && lastSent.key !== taskKey(s))
      return pause("未识别考试标识，换卷后请重新核对细则。");
    if (batch && ruleKey(s) !== batch.rule && (valid(s) || s.examId || !batch.examId))
      return pause("考试、学科、题号或分值已变，请重新核对细则并启动。");
    if (!valid(s)) {
      if (!batch) {
        blockedSince = 0;
        if (pausedReason) return;
        status(s.question && s.codeno && Number(s.maxScore) > 0 && Number(s.step) > 0
          ? (s.apiStatus || "等候接口和图片加载，暂不允许发送。") : "等待唯一的题号、密号及分值…", "warning");
        return;
      }
      if (!blockedSince) blockedSince = Date.now();
      const reason = s.ambiguous ? "有多个相似区域" : s.candidates.some(c => c.proof)
        ? "未匹配到已确认的答题区域" : s.apiStatus || "等待接口与答题图片匹配";
      if (Date.now() - blockedSince > 6000) pause(`${reason}，已暂停，请重新选择并核对。`);
      else status(`${reason}，等待页面加载完成…`, "warning");
      return;
    }
    if (!batch || job) {
      blockedSince = 0;
      return;
    }
    if (lastSent?.frame === key) return;
    if (lastSent && (lastSent.key === taskKey(s) || lastSent.id === s.target.id)) {
      if (!blockedSince) blockedSince = Date.now();
      if (Date.now() - blockedSince > 6000) return pause("密号与图片未同步更新，请人工核对。");
      status("等待密号和答题图都更新…", "warning");
      return;
    }
    blockedSince = 0;
    if (performance.now() - stableSince < 1200) return status("检测到新答卷，等待图片稳定…");
    processSheet(false);
  }

  picker.onchange = () => {
    if (page && !batch && !job) update(page);
  };
  $("sample").onclick = () => { pausedReason = ""; return processSheet(true); };
  $("mode").onchange = $("limit").oninput = () => {
    $("consent").checked = false;
    controls();
  };
  window.addEventListener("keydown", e => {
    if (e.key === "Escape" && (job || batch)) pause("已手动暂停，请核对当前卷。");
  });
  $("probe").onclick = () => {
    pausedReason = "";
    if (!preview?.probe) return processSheet(true, true);
    if (job || batch || !valid(page) || preview.frame !== frameKey(page)) return;
    batch = { rule: ruleKey(page), examId: page.examId, anchor: page.target, probe: true };
    return processSheet(false);
  };
  $("consent").onchange = controls;
  $("halt").onclick = () => pause("已暂停。已发出的模型请求可能仍会计费。");
  function startGrading(once) {
    controls();
    if ($("run").disabled || !valid(page) || preview.frame !== frameKey(page)) return;
    const rules = editor.value();
    const automatic = !once && $("mode").value === "auto";
    const version = editor.savedVersion();
    const limit = Number($("limit").value);
    if (automatic) {
      if (!preview.autoGuard || !version || !page.subject || !/^(exam|esub):.+/.test(page.examId))
        return status("自动提交需要接口考试或科目编号、唯一学科、已保存的答案和细则及新版评分服务。", "warning");
      if (!Number.isInteger(limit) || limit < 1 || limit > 100)
        return status("本批份数应为 1 至 100 的整数。", "warning");
      if (!confirm(`将正式提交成绩\n${$("exam").value} · ${page.subject} · ${page.question} 题 · 满分 ${page.maxScore}\n最多 ${limit} 份，每份倒计时 5 秒。请确认网站自动提交已关闭，且有权自动提交。继续吗？`)) return;
    }
    pausedReason = "";
    $("tally").textContent = "";
    batch = { rule: ruleKey(page), examId: page.examId, rules, session: preview.session, anchor: page.target,
      once, automatic, version, limit, done:0 };
    return processSheet(false);
  }
  $("once").onclick = () => startGrading(true);
  $("run").onclick = () => startGrading(false);

  navigator.locks.request(`grading-${tabId}`, { ifAvailable: true }, lock => {
    if (!lock) return pause("此标签页已有连续阅卷窗口，请使用原窗口。");
    return new Promise(resolve => {
      const channel = chrome.tabs.connect(tabId, { name: "grading-panel", frameId: 0 });
      channel.onMessage.addListener(update);
      channel.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        page = null;
        editor.sync(null);
        pause("阅卷页连接已断开，请关闭本窗口并重新打开。");
        resolve();
      });
      channel.postMessage({ type: "start", batch: true });
      window.addEventListener("pagehide", () => { pause("已停止"); channel.disconnect(); resolve(); }, { once: true });
    });
  }).catch(() => pause("无法绑定阅卷页，请刷新并重新打开。"));
})();
