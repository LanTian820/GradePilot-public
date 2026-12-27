// All actions are confined to the visible grading form. Never synthesize Enter
// or call a submission endpoint. Unknown page layouts require manual review.
const scoreForm = (() => {
  let changes = 0, prepared;
  const used = new Set();
  for (const type of ["pointerdown", "keydown", "input", "change", "wheel", "visibilitychange"]) {
    document.addEventListener(type, e => { if (e.isTrusted) changes++; }, true);
  }
  const compact = value => String(value || "").replace(/\s/g, "");
  function visible(el) {
    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && style.visibility === "visible" && style.opacity !== "0";
  }
  function reachable(el) {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit && (hit === el || el.contains(hit));
  }
  function requireOff() {
    const nodes = Array.from(document.querySelectorAll('input[type="checkbox"],[role="switch"],[role="checkbox"]'));
    const matches = nodes.filter(n => {
      const label = n.closest("label") || n.parentElement;
      return (visible(n) || (label && visible(label))) && [n.getAttribute("aria-label"), n.title,
        label?.innerText, ...Array.from(n.labels || [], l => l.innerText)].some(t => compact(t) === "自动提交");
    });
    if (matches.length !== 1 || matches.some(n => n.matches('input[type="checkbox"]')
      ? n.checked || n.indeterminate : n.getAttribute("aria-checked") !== "false")) {
      throw new Error("请关闭网站的“自动提交”。无法确认开关已关闭时只允许手动提交。");
    }
  }
  function inspect(s) {
    if (!s.examId || !s.subject || !s.codeno || !s.question || !s.running || s.review || document.hidden ||
        !s.supported || !/^\d+(\/\d+)?$/.test(s.progress || "")) throw new Error("考试、题号或进度未确认。");
    if (Array.from(document.querySelectorAll('dialog[open],[role="dialog"],[aria-modal="true"]')).some(visible))
      throw new Error("请先处理网页弹窗。");
    requireOff();
    const inputs = Array.from(document.querySelectorAll("input")).filter(el =>
      ["number", "text", "tel"].includes(el.type) && visible(el) &&
      [el.getAttribute("aria-label"), el.placeholder, el.title, ...Array.from(el.labels || [], l => l.innerText)]
        .some(t => {
          const m = compact(t).match(/^满分[:：]?(\d+(?:\.\d+)?)分?$/);
          return m && Number(m[1]) === Number(s.maxScore);
        }));
    const buttons = Array.from(document.querySelectorAll('button,[role="button"],input[type="submit"]'))
      .filter(b => visible(b) && /^提交得分(?:[(（]enter[)）])?$/i.test(compact(b.innerText || b.value || b.getAttribute("aria-label"))));
    const input = inputs[0], button = buttons[0];
    if (inputs.length !== 1 || buttons.length !== 1 || !reachable(input) || !reachable(button) ||
        input.disabled || input.readOnly || input === document.activeElement || input.validity?.badInput) {
      throw new Error("未找到唯一、可操作的得分框和提交按钮，或得分框正在编辑。");
    }
    return {input, button};
  }
  function act(action, s, request) {
    const key = JSON.stringify([s.examId, s.subject, s.question, s.codeno]);
    const {input, button} = inspect(s);
    if (action === "prepare") {
      if (input.value !== "" || used.has(key)) throw new Error("已有分数或已尝试提交，不能覆盖或重试。");
      prepared = {key, input, button, changes, progress:s.progress, proof:request.target.proof, revision:s.revision,
        id:crypto.randomUUID(), time:Date.now()};
      return {ticket:prepared.id};
    }
    const p = prepared;
    if (!p || p.key !== key || p.id !== request.ticket || p.input !== input || p.button !== button ||
        p.changes !== changes || p.progress !== s.progress || p.proof !== request.target.proof ||
        p.revision !== s.revision || Date.now() - p.time > 310000)
      throw new Error("检测到手动操作、换卷或页面变化，已停止自动操作。");
    const score = request.score, units = score / Number(s.step);
    if (!(Number(s.step) > 0) || !Number.isFinite(score) || score < 0 || score > Number(s.maxScore) || !Number.isFinite(units) ||
        Math.abs(units - Math.round(units)) > 1e-7) throw new Error("分数不符合满分或步长。");
    if (action === "fill") {
      if (used.has(key) || input.value !== "") throw new Error("已有输入，未覆盖。");
      used.add(key);
      p.score = score;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, String(score));
      input.dispatchEvent(new Event("input", {bubbles:true}));
      if (input.value !== String(score) || !input.isConnected) throw new Error("写入后读数不一致，请人工核对。");
      return {filled:true};
    }
    if (action !== "commit" || p.score !== score || input.value !== String(score) || !input.validity.valid ||
        button.disabled || button.matches(":disabled") || button.getAttribute("aria-disabled") === "true")
      throw new Error("分数回读或按钮状态不符，请人工核对。");
    prepared = null;
    button.click();
    return {clicked:true};
  }
  return {act};
})();
