const $ = id => document.getElementById(id);
const source = $("source");
const photo = $("photo");
let port;
let revision;
let optionsKey = "";

function addDetail(label, value) {
  const dt = document.createElement("dt");
  const dd = document.createElement("dd");
  dt.textContent = label;
  dd.textContent = value || "未识别";
  $("details").append(dt, dd);
}

let tab;
let captureToken = 0;

let current;
let provider;
let pending;
const inBatch = new URLSearchParams(location.search).has("batch");
const singleRules = inBatch ? null : createRubricEditor(resetGrade);
function openLibrary() {
  const url = new URL(chrome.runtime.getURL("library.html"));
  // Pass only the recognized task, never an answer image, draft, or sheet number.
  const task = $("manageRules").dataset.task;
  if (task) url.hash = encodeURIComponent(task);
  return chrome.windows.create({url: url.href, type: "popup", width: 920, height: 740});
}
$("manageRules").onclick = openLibrary;

function updateGrade() {
  $("grade").disabled = Boolean(pending) || !provider || photo.hidden || $("grading").hidden ||
    !$("approved").checked || !singleRules.value() || singleRules.value().length > 8000 ||
    !(Number(current?.maxScore) > 0 && Number(current?.step) > 0);
}

function resetGrade() {
  pending?.abort();
  pending = null;
  $("approved").checked = false;
  $("result").textContent = "";
  updateGrade();
}


$("check").onclick = async () => {
  provider = null;
  resetGrade();
  $("check").disabled = true;
  $("provider").textContent = "正在连接本机服务…";
  try {
    const info = await local("info", {}, AbortSignal.timeout(4000));
    if (!info.session || !info.host || !info.model) {
      $("provider").textContent = info.error || "本机配置无效。";
      return;
    }
    provider = info;
    $("provider").textContent = `${info.host} · ${info.model}（未验证密钥）`;
  } catch {
    $("provider").textContent = "未连接本机评分。请检查安装或点击右上角重试。";
  } finally {
    $("approved").checked = false;
    $("check").disabled = false;
    updateGrade();
  }
};

photo.onload = () => {
  if (photo.hidden) return;
  $("grading").hidden = false;
  resetGrade();
  if (!provider && !$("check").disabled) $("check").click();
  if (!(Number(current.maxScore) > 0 && Number(current.step) > 0)) {
    $("result").textContent = "未识别满分或步长，请人工复核。";
  }
};
$("approved").onchange = updateGrade;
$("grade").onclick = async () => {
  updateGrade();
  if ($("grade").disabled) return;
  const job = new AbortController();
  pending = job;
  const { question, codeno, maxScore, step } = current;
  const payload = { question, maxScore, step, image: photo.src, rules: singleRules.value(), session: provider.session };
  const request = { type: "measure", id: Number(source.value), revision };
  const stillCurrent = async () => {
    const [active] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
    if (active?.id !== tab.id) return false;
    const check = await chrome.tabs.sendMessage(tab.id, request, { frameId: 0 });
    return check?.question === question && check.codeno === codeno && check.maxScore === maxScore && check.step === step &&
      check.examId === current.examId && check.subject === current.subject;
  };
  $("approved").checked = false;
  updateGrade();
  $("result").textContent = "正在核对答卷并请求评分，请保持弹窗打开…";
  const timeout = setTimeout(() => job.abort(), 285000);
  let entry;
  try {
    if (!await stillCurrent()) {
      if (pending === job) $("result").textContent = "无法确认当前答卷，未发送。请重新预览。";
      return;
    }
    if (pending !== job || job.signal.aborted) return;
    const key = JSON.stringify([current.examId,current.subject,question,codeno]);
    const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(key));
    if (pending !== job || job.signal.aborted) return;
    payload.task = Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
    entry = reviewQueue.begin(payload.task,current,$("exam").value);
    const result = await local("grade", payload, job.signal, async () =>
      pending === job && await stillCurrent() && pending === job && !job.signal.aborted);
    const valid = await stillCurrent();
    if (pending !== job) return;
    if (!valid) {
      $("result").textContent = "答卷已变化，结果已丢弃。";
      return;
    }
    const score = result.score === null ? "需人工复核" : `建议 ${result.score} / ${maxScore} 分（请复核）`;
    if (result.error || result.score === null) entry.hold(result.error || "模型无法确定分数，请人工复核。");
    else entry.finish();
    entry = null;
    $("result").textContent = result.error || `${score}\n识别：${result.answer}\n依据：${result.reason}`;
  } catch (error) {
    if (pending === job) $("result").textContent = error.message+" 请检查本机服务及答卷，勿重复发送。";
  } finally {
    entry?.hold("连接中断、已取消或答卷变化，请核对服务商记录。");
    clearTimeout(timeout);
    if (pending === job) {
      pending = null;
      $("approved").checked = false;
      updateGrade();
    }
  }
};

function clearPhoto() {
  captureToken++;
  $("grading").hidden = true;
  resetGrade();
  $("capture").hidden = true;
  $("capture").disabled = false;
  photo.hidden = true;
  photo.removeAttribute("src");
  $("hint").textContent = "";
  $("preview").disabled = !source.value;
}

function render(state) {
  singleRules.sync(state);
  const supported = state?.supported && !state.review;
  const running = supported && state.running;
  $("start").disabled = !supported || running;
  $("pause").disabled = !running;
  $("viewer").hidden = !running;
  $("details").replaceChildren();
  const status = $("status");
  if (!supported) {
    optionsKey = "";
    source.replaceChildren();
    clearPhoto();
    status.dataset.kind = state?.review ? "warning" : "error";
    status.textContent = !state ? "无法连接，请打开五岳普通阅卷页并刷新后重试。"
      : state.review ? "检测到回评模式，监视已停止。" : "当前页面不是受支持的阅卷评分页。";
    return;
  }
  status.dataset.kind = "ok";
  status.textContent = running ? "已连接 · 正在监视答卷" : "已识别阅卷页 · 打开工作台开始";
  addDetail("题号", state.question);
  addDetail("答卷密号", state.codeno);
  addDetail("满分", state.maxScore && `${state.maxScore} 分`);
  addDetail("评分步长", state.step && `${state.step} 分`);
  addDetail("评卷进度", state.progress);
  addDetail("图片 / 画布", `${state.imageCount} / ${state.canvasCount}`);

  const key = JSON.stringify([state.revision, state.candidates.map(c => [c.id, c.binding]), state.maxScore, state.step]);
  if (key !== optionsKey) {
    const selected = revision === state.revision && state.candidates.find(c => String(c.id) === source.value);
    current = state;
    revision = state.revision;
    optionsKey = key;
    source.replaceChildren(new Option("请选择图片或画布", ""));
    state.candidates.forEach(({ id, kind, width, height }, i) => {
      source.add(new Option(`${i + 1}. ${kind} · ${width} × ${height}`, String(id)));
    });
    source.value = String(selected?.id ?? answerLocator.suggest(state.candidates)?.id ?? "");
    source.disabled = !state.candidates.length;
    clearPhoto();
  }
  if (!running) return;
  if (!state.question || !state.codeno) {
    $("hint").textContent = "题号或密号缺失或不唯一，暂不能预览。";
  } else if (!state.candidates.length) {
    $("hint").textContent = "未找到可预览的图片或画布，请确认答题区已加载。";
  } else if (state.error) {
    clearPhoto();
    $("hint").textContent = state.error;
    $("capture").hidden = !state.crossOrigin || !source.value;
  } else if (state.preview && String(state.preview.id) === source.value) {
    photo.src = state.preview.url;
    photo.hidden = false;
    $("hint").textContent = `第 ${state.question} 题 · 密号 ${state.codeno} · 静态快照，请对照原卷核实。`;
  }
}

$("start").disabled = $("pause").disabled = true;
$("start").onclick = () => port.postMessage({ type: "start" });
$("pause").onclick = () => port.postMessage({ type: "pause" });
source.onchange = clearPhoto;
$("preview").onclick = () => {
  clearPhoto();
  port.postMessage({ type: "preview", id: Number(source.value), revision });
};

function crop(image, rect) {
  const sx = image.naturalWidth / rect.width;
  const sy = image.naturalHeight / rect.height;
  const x = Math.ceil(rect.left * sx);
  const y = Math.ceil(rect.top * sy);
  const width = Math.floor(rect.right * sx) - x;
  const height = Math.floor(rect.bottom * sy) - y;
  if (width <= 0 || height <= 0) throw new Error("empty crop");
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1600 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d").drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}

$("capture").onclick = async () => {
  if ($("capture").hidden || !source.value) return;
  const token = ++captureToken;
  const request = { type: "measure", id: Number(source.value), revision };
  const measure = async () => {
    const [active] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
    if (active?.id !== tab.id || token !== captureToken) return null;
    return chrome.tabs.sendMessage(tab.id, request, { frameId: 0 });
  };
  $("capture").disabled = true;
  $("grading").hidden = true;
  resetGrade();
  photo.hidden = true;
  photo.removeAttribute("src");
  $("hint").textContent = "正在核对当前答卷…";
  try {
    const before = await measure();
    if (token !== captureToken) return;
    if (!before) {
      $("hint").textContent = "无法定位当前图片，请确认答卷未切换、图片在可见区内，再重新选择。";
      return;
    }
    const image = new Image();
    image.src = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    await image.decode();
    const after = await measure();
    if (token !== captureToken) return;
    if (!after || JSON.stringify(before) !== JSON.stringify(after)) {
      $("hint").textContent = "答卷、标签页或图片位置已变化，已丢弃截图。";
      return;
    }
    photo.src = crop(image, after);
    photo.hidden = false;
    $("hint").textContent = `第 ${after.question} 题 · 可见区快照，可能不完整，请对照原卷。`;
  } catch {
    if (token === captureToken) $("hint").textContent = "截取失败，请重新打开扩展，确认当前标签页允许截图后重试。";
  } finally {
    if (token === captureToken) $("capture").disabled = false;
  }
};

async function connect() {
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    port = chrome.tabs.connect(tab.id, { name: "grading-panel", frameId: 0 });
    port.onMessage.addListener(state => {
      $("openBatch").disabled = !state.supported || state.review;
      render(state);
    });
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      $("openBatch").disabled = true;
      render(null);
    });
  } catch {
    render(null);
  }
}

$("openBatch").onclick = async () => {
  const url = chrome.runtime.getURL(`popup.html?batch=${tab.id}&window=${tab.windowId}`);
  try {
    const existing = (await chrome.tabs.query({})).find(item => item.url === url);
    if (existing) await chrome.windows.update(existing.windowId, { focused: true });
    else await chrome.windows.create({ url, type: "popup", width: 490, height: 830 });
  } catch {
    $("status").textContent = "无法打开连续阅卷窗口，请刷新阅卷页重试。";
  }
};
if (!inBatch) connect();
