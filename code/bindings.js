// Isolated, per-document memory. Image URLs are never included in extension messages.
const sheetBindings = (() => {
  const records = new Map();
  const subjects = new Map();
  const cleanId = value => typeof value === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(value) ? value : "";
  const cleanName = value => typeof value === "string" && value.length <= 120 ? value.trim() : "";
  document.addEventListener("wy-exam-context", event => {
    event.stopImmediatePropagation();
    if (event.target !== document || typeof event.detail !== "string" || event.detail.length > 2048) return;
    let meta;
    try { meta = JSON.parse(event.detail); } catch { return; }
    const id = cleanId(meta?.esubNo);
    if (!id) return;
    subjects.set(id, {...subjects.get(id), ...meta});
    if (subjects.size > 64) subjects.delete(subjects.keys().next().value);
  }, true);
  let route = location.href;
  function prune() {
    if (route !== location.href) {
      route = location.href;
      records.clear();
    }
    const now = Date.now();
    for (const [code, row] of records) if (row.expires <= now) records.delete(code);
  }
  document.addEventListener("wy-grading-response-v1", event => {
    event.stopImmediatePropagation();
    if (event.target !== document || typeof event.detail !== "string" || event.detail.length > 550000) return;
    let data;
    try { data = JSON.parse(event.detail); } catch { return; }
    const { code, order, urls } = data || {};
    if (typeof code !== "string" || !/^\d{5,40}$/.test(code) ||
        !Number.isSafeInteger(order) || order <= 0 || !Array.isArray(urls) || urls.length > 32 ||
        !urls.every(u => typeof u === "string" && u.length <= 16384 && /^https:\/\//i.test(u))) return;
    prune();
    if (records.get(code)?.order >= order) return;
    records.delete(code);
    records.set(code, { urls, order, meta: data.meta || {}, expires: Date.now() + 600000 });
    if (records.size > 32) records.delete(records.keys().next().value);
    document.dispatchEvent(new Event("wy-grading-updated"));
  }, true);
  window.addEventListener("pagehide", () => { records.clear(); subjects.clear(); });

  function exam(code) {
    prune();
    const row = records.get(code);
    if (!row) return {};
    const urls = Array.from(document.images, node => node.currentSrc || node.src).filter(u => row.urls.includes(u));
    if (urls.length !== 1) return {};
    const direct = row.meta;
    // Other responses can describe prefetched tasks: never use the last one by default.
    const ids = [...subjects.keys()].filter(id => id.length >= 8 && urls[0].includes(id));
    const sub = cleanId(direct.esubNo) || (ids.length === 1 ? ids[0] : "");
    const linked = subjects.get(sub);
    const no = cleanId(direct.examNo) || cleanId(direct.examId);
    const examId = no ? "exam:" + no : sub ? "esub:" + sub : "";
    const examName = cleanName(direct.examName) || cleanName(linked?.examName);
    const subjectName = cleanName(direct.subjectName || direct.subName || linked?.subjectName || linked?.subName);
    return { examId, examName, subjectName };
  }

  function check(state, entries) {
    prune();
    const row = records.get(state.codeno);
    if (!row) return "未收到当前密号的接口记录";
    if (row.question && row.question !== state.question) return "题号已变，等待新的接口记录";
    const matches = entries.filter(c => c.kind === "图片" && row.urls.includes(c.node.currentSrc || c.node.src));
    if (!matches.length) return "密号已有记录，图片完整地址尚未匹配";
    if (matches.length !== 1) return "多个页面图片匹配接口记录";
    const item = matches[0];
    const url = item.node.currentSrc || item.node.src;
    if (row.urls.filter(u => u === url).length !== 1 || item.binding === "conflict" ||
        [...records.values()].some(other => other !== row && other.urls.includes(url))) {
      return "密号与图片对应关系冲突";
    }
    row.question = state.question;
    item.proof = row.order;
    return "密号与图片完整地址一致";
  }
  return { check, exam };
})();
