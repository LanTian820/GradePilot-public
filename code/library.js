const el = id => document.getElementById(id);
const fields = ["subject", "question", "maxScore", "step", "answer", "criteria"];
let current = null, dirty = false;
let active = null;
try {
  const task = JSON.parse(decodeURIComponent(location.hash.slice(1)));
  if (task?.examId && task.subject && task.question) active = task;
} catch { /* Opened outside a recognized task. */ }
function feedback(text) { el("feedback").textContent = text; }
function label(r) {
  return r.examName + (r.examId.startsWith("manual:") ? "（手动）" : " · " + r.examId.slice(-8));
}
function render() {
  const rows = rubricStore.list();
  const query = el("search").value.trim().toLowerCase().split(/\s+/);
  const matches = rows.filter(r => query.every(word =>
    [label(r), r.subject, r.question].join(" ").toLowerCase().includes(word)));
  el("total").textContent = rows.length ? "显示 " + matches.length + " / " + rows.length + " 道题" : "暂无细则，可在阅卷窗口保存本题。";
  el("list").replaceChildren();
  for (const row of matches) {
    const button = document.createElement("button");
    button.textContent = row.subject + " · 第 " + row.question + " 题 · " + row.maxScore + " 分";
    const sub = document.createElement("small");
    sub.textContent = label(row);
    button.append(sub);
    button.setAttribute("aria-current", String(!!current && rubricStore.key(current) === rubricStore.key(row)));
    button.onclick = () => openRow(row);
    el("list").append(button);
  }
}
function openRow(row) {
  if (dirty && !confirm("放弃当前未保存的修改？")) return;
  current = row;
  dirty = false;
  feedback("");
  el("title").textContent = row ? "编辑题目" : "新增题目";
  el("group").replaceChildren(new Option("新建手动考试", ""));
  const known = new Map();
  for (const r of rubricStore.list()) if (!known.has(r.examId)) known.set(r.examId, r);
  if (active && !known.has(active.examId)) known.set(active.examId, {...active, examName:active.examName || "当前考试"});
  for (const r of known.values()) el("group").add(new Option(label(r), r.examId));
  el("group").disabled = Boolean(row);
  const preset = row || active;
  el("group").value = preset?.examId || "";
  el("name").value = preset?.examName || (known.get(preset?.examId)?.updated ? known.get(preset.examId).examName : "");
  el("name").readOnly = Boolean(row || known.get(preset?.examId)?.updated);
  for (const f of fields) el(f).value = preset?.[f] || (f === "step" ? "1" : "");
  el("subject").readOnly = el("question").readOnly = Boolean(row);
  el("delete").disabled = !row;
  render();
}
el("group").onchange = () => {
  const row = rubricStore.list().find(r => r.examId === el("group").value) ||
    (active?.examId === el("group").value ? active : null);
  el("name").value = row?.examName || "";
  el("name").readOnly = Boolean(row?.updated);
  if (row) el("subject").value = row.subject;
};
el("new").onclick = () => openRow(null);
el("search").oninput = render;
el("form").oninput = () => { dirty = true; feedback("尚未保存"); };
el("form").onsubmit = event => {
  event.preventDefault();
  const examName = el("name").value.trim();
  const row = {examName, examId: el("group").value || "manual:" + examName};
  for (const f of fields) row[f] = el(f).value.trim();
  row.question = row.question.replace(/．/g, ".");
  try {
    const saved = rubricStore.get(row);
    if (current && current.updated !== saved?.updated) return feedback("该记录已在其他窗口修改，请重新打开。");
    if (!current && saved) return feedback("本题已存在，请从列表打开后编辑。");
    rubricStore.save(row);
    dirty = false;
    openRow(rubricStore.get(row));
    feedback("已保存到本机。");
  } catch (error) { feedback(error.message); }
};
el("delete").onclick = () => {
  if (!current || !confirm("确认删除「" + label(current) + " · " + current.subject + " · " + current.question + "」？")) return;
  if (rubricStore.get(current)?.updated !== current.updated) return feedback("内容已变更，请重新打开。");
  rubricStore.remove(current);
  dirty = false;
  openRow(null);
  feedback("已删除本题。");
};
window.addEventListener("storage", () => {
  if (dirty) { render(); feedback("细则库已有变更，当前草稿未覆盖。"); }
  else openRow(current && rubricStore.get(current));
});
openRow(active ? rubricStore.get(active) : null);
