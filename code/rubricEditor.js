function createRubricEditor(changed) {
  const exam = $("exam"), subject = $("subject"), answer = $("answer"), criteria = $("rubric");
  const notice = $("ruleNotice");
  let scope, context, dirty = false, locked = false;
  function say(message, warn = false) {
    notice.textContent = message;
    notice.dataset.warn = String(warn);
  }
  function identity() {
    const name = exam.value.trim();
    return {
      examId: context?.examId || (name ? "manual:" + name : ""),
      examName: name, subject: subject.value.trim(), question: context?.question || "",
      maxScore: context?.maxScore, step: context?.step
    };
  }
  function value() {
    return rubricStore.text({answer: answer.value.trim(), criteria: criteria.value.trim()});
  }
  function controls() {
    const id = identity();
    const ready = Boolean(id.examId && id.subject && id.question && id.maxScore && id.step);
    exam.disabled = subject.disabled = answer.disabled = criteria.disabled = $("copyRule").disabled = locked;
    subject.readOnly = Boolean(context?.subject);
    $("saveRule").disabled = locked || !ready;
    $("loadRule").disabled = locked || !ready;
    $("ruleLength").textContent = value().length + " / 8000";
  }
  function clear() {
    answer.value = criteria.value = "";
    dirty = false;
  }
  function choices() {
    const rows = rubricStore.list();
    const names = [...new Set(rows.filter(r => r.examId.startsWith("manual:")).map(r => r.examName))];
    $("knownExams").replaceChildren(...names.map(name => new Option(name, name)));
    const id = identity();
    const candidates = rows.filter(r => r.subject === id.subject && r.question === id.question &&
      r.examId !== id.examId && rubricStore.compatible(id, r));
    $("copyLabel").hidden = !candidates.length;
    $("copyRule").replaceChildren(new Option("选择来源考试，不自动使用", ""),
      ...candidates.map(r => new Option(r.examName + " · " + r.examId.slice(-8), r.examId)));
    return rows;
  }
  function load() {
    clear();
    const id = identity();
    try {
      if (!id.examId || !id.subject || !id.question) {
        say("未识别完整考试信息。请补充考试或学科，再加载本题。", true);
      } else {
        const saved = rubricStore.get(id);
        if (!saved) say("本题暂无记录。填写后点击保存，下次自动加载。");
        else if (!rubricStore.compatible(saved, id)) {
          say("原记录满分 " + saved.maxScore + "、步长 " + saved.step + "，与当前不符。请在细则库复核。", true);
        } else {
          exam.value = saved.examName;
          answer.value = saved.answer;
          criteria.value = saved.criteria;
          say("已加载本题标准答案和细则，请核对后确认。");
        }
      }
    } catch { say("本机细则读取失败，未加载任何内容。", true); }
    controls();
  }
  function sync(s) {
    const next = s?.supported && !s.review && s.question ? s : null;
    const token = next && JSON.stringify([next.routeVersion, next.examId, next.subject, next.question,
      next.maxScore, next.step, next.examId && next.subject ? null : next.codeno]);
    if (token === scope) return;
    scope = token;
    context = next;
    $("manageRules").dataset.task = "";
    $("rubricBook").hidden = !next;
    clear();
    exam.value = next?.examName || "";
    subject.value = next?.subject || "";
    if (!next) { controls(); return; }
    $("ruleTopic").textContent = (next.subject || "待确认") + " · 第 " + next.question + " 题";
    $("examMark").textContent = next.examId && !next.examId.startsWith("name:")
      ? "已识别考试标识 · " + next.examId.slice(-8) : next.examId ? "按考试名称匹配" : "需手动选择考试";
    if (next.examId && next.subject && next.maxScore && next.step) {
      $("manageRules").dataset.task = JSON.stringify(identity());
    }
    try {
      const rows = choices();
      const known = rows.find(r => r.examId === next.examId);
      if (known) exam.value = known.examName;
    } catch { /* load() reports storage failures. */ }
    load();
    $("rubricBook").open = !value();
  }
  $("copyRule").onchange = () => {
    const examId = $("copyRule").value;
    $("copyRule").value = "";
    if (!examId || locked) return;
    const id = identity();
    const row = rubricStore.get({...id, examId});
    if (!row || !rubricStore.compatible(row, id)) return say("来源已变更，请重新核对。", true);
    if (!confirm("复制「" + row.examName + "」的答案和细则并替换当前草稿？保存前请确认属于本次考试。")) return;
    if (!exam.value.trim()) exam.value = row.examName;
    answer.value = row.answer;
    criteria.value = row.criteria;
    criteria.oninput();
    say("已复制为草稿。核对考试名称和内容后保存本题，后续可自动加载。", true);
  };
  exam.oninput = subject.oninput = event => {
    if (event.target !== exam || !context?.examId) {
      clear();
      choices();
    }
    dirty = true;
    say(context?.examId ? "名称仅用于标注当前考试，保存后生效。" : "请确认考试与学科，再点击加载本题。", true);
    controls();
    changed();
  };
  answer.oninput = criteria.oninput = () => {
    dirty = true;
    controls();
    say(value().length > 8000 ? "内容超出 8000 字，请缩短。" : "已修改，尚未保存。", true);
    changed();
  };
  $("loadRule").onclick = () => {
    if (locked || (dirty && !confirm("放弃未保存的修改，重新加载本题？"))) return;
    load();
    changed();
  };
  $("saveRule").onclick = () => {
    if (locked) return;
    const row = {...identity(), answer: answer.value.trim(), criteria: criteria.value.trim()};
    try {
      const old = rubricStore.get(row);
      if (old && !confirm("覆盖「" + old.examName + " · " + old.subject + " · " + old.question + "」的记录？")) return;
      rubricStore.save(row);
      dirty = false;
      say("已保存到本机 · " + row.examName + " · " + row.subject + " · " + row.question);
    } catch (error) { say("保存失败：" + error.message, true); }
  };
  window.addEventListener("storage", event => {
    if (!context) return;
    choices();
    if (event.key !== null && event.key !== rubricStore.key(identity())) return;
    changed(true);
    if (dirty) say("其他窗口已修改此题。保留当前草稿，请核对后重新加载。", true);
    else load();
    changed();
  });
  function savedVersion() {
    if (!context?.examId || !context.subject || dirty) return null;
    try {
      const id = identity(), saved = rubricStore.get(id);
      return saved && rubricStore.compatible(saved, id) && rubricStore.text(saved) === value() ? saved.updated : null;
    } catch { return null; }
  }
  return {sync, value, savedVersion, lock(active) { locked = active; controls(); }};
}
