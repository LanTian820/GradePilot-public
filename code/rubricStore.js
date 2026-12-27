// Extension-origin localStorage, shared by the popup and extension windows only.
const rubricStore = (() => {
  const prefix = "grading.rubric.v1:";
  const key = r => prefix + JSON.stringify([r.examId, r.subject, r.question]);
  const text = r => [r.answer && "标准答案：\n" + r.answer, r.criteria && "评分细则：\n" + r.criteria].filter(Boolean).join("\n");
  const compatible = (a, b) => Number(a.maxScore) === Number(b.maxScore) && Number(a.step) === Number(b.step);
  const valid = r => r && ["examId","examName","subject","question","answer","criteria"].every(k => typeof r[k] === "string") &&
    r.examId && r.examName.trim() && r.subject.trim() && /^\d{1,3}(?:\.\d+)*$/.test(r.question) &&
    Number(r.maxScore) > 0 && Number(r.step) > 0 && Number(r.step) <= Number(r.maxScore) &&
    r.answer.trim() && r.criteria.trim() && text(r).length <= 8000;
  function read(k) {
    const raw = localStorage.getItem(k);
    if (raw === null) return null;
    const r = JSON.parse(raw);
    if (!valid(r) || key(r) !== k) throw new Error("细则记录无效，请检查本机存储。");
    return r;
  }
  function list() {
    const rows = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(prefix)) rows.push(read(k));
    }
    return rows.sort((a, b) => b.updated - a.updated);
  }
  function save(r) {
    if (!valid(r)) throw new Error("请补全考试、学科、题号、分值、标准答案和细则，合计不超过 8000 字。");
    localStorage.setItem(key(r), JSON.stringify({...r, updated: Date.now()}));
  }
  function importRows(rows) {
    const keys = rows.map(key);
    if (!rows.length || rows.some(r => !valid(r)) || new Set(keys).size !== rows.length)
      throw new Error("题号重复、内容为空或超过 8000 字，未导入。");
    if (keys.some(k => localStorage.getItem(k) !== null))
      throw new Error("库中已存在相同题号，请重新核对。未覆盖任何记录。");
    const written = [];
    try {
      for (const row of rows) {
        const value = JSON.stringify({...row, updated:Date.now()});
        localStorage.setItem(key(row), value);
        written.push([key(row),value]);
      }
    } catch {
      for (const [k,v] of written) if (localStorage.getItem(k) === v) localStorage.removeItem(k);
      throw new Error("本机存储写入失败，已撤回本次新增。");
    }
  }
  return {key, text, compatible, list, save, importRows, get: r => read(key(r)), remove: r => localStorage.removeItem(key(r))};
})();
