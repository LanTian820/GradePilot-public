(() => {
  const dialog=el("pdfDialog"), review=el("pdfReview"), approved=el("pdfApproved");
  const source=el("pdfSource"), file=el("pdfFile"), group=el("pdfGroup"), name=el("pdfName");
  const check=el("pdfCheck"), save=el("pdfSave"), link=el("pdfLink");
  let controller, snapshot, known, scanned, draftName, expected;
  const status=text=>el("pdfStatus").textContent=text;
  function reset() {
    controller?.abort();
    controller=null;
    if (link.hasAttribute("href")) URL.revokeObjectURL(link.href);
    link.removeAttribute("href");
    link.hidden=review.hidden=true;
    approved.checked=false;
    snapshot=null;
    source.value=el("pdfRaw").textContent="";
    el("pdfResults").replaceChildren();
  }
  el("importPdf").onclick=()=>{
    if (dirty) return feedback("请先保存当前编辑的题目，再导入 PDF。");
    reset();
    file.value="";
    status("仅在本机识别，支持 8 MB 以内、最多 20 页的答案 PDF。");
    dialog.showModal();
  };
  function close() {
    if (!review.hidden&&!confirm("放弃本次未保存的识别稿？")) return;
    reset();
    dialog.close();
  }
  el("closePdf").onclick=close;
  dialog.oncancel=e=>{e.preventDefault();close();};
  file.onclick=e=>{
    if (!review.hidden&&!confirm("选择其他文件将替换当前识别稿，继续吗？")) e.preventDefault();
  };
  function setExam() {
    const selected=known.get(group.value);
    name.value=selected?.examName||draftName;
    name.readOnly=!!selected?.examName;
    el("pdfHint").textContent=(selected?"将关联所选考试，请确认与原件一致。":"手动考试按名称保存，需自动匹配时请选择对应的接口考试。")+
      (scanned?"已对扫描文字做符号校正，请重点检查圈号、上下标、数字、箭头和字母。":"请核对提取后的文字和符号。");
  }
  file.onchange=async()=>{
    const f=file.files[0];
    if (!f) return;
    reset();
    if (f.size>8*1024**2||!f.size) return status("文件为空或超过 8 MB，请拆分后导入。");
    const current=new AbortController();
    controller=current;
    const timer=setTimeout(()=>current.abort(),180000);
    try {
      status("正在本机读取 PDF 并识别题目，请稍候…");
      link.href=URL.createObjectURL(f);
      link.hidden=false;
      const pdf=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result.split(",")[1]);
        reader.onerror=()=>reject(new Error("文件读取失败"));
        reader.readAsDataURL(f);
      });
      if (controller!==current) return;
      const data=await local("import-pdf",{pdf},current.signal);
      if (controller!==current) return;
      if (!data?.pages) throw new Error(data?.error||"请更新本机组件并重开细则库。");
      const draft=pdfRules.prepare(data.pages);
      scanned=data.pages.some(p=>p.scan);
      draftName=draft.name;
      known=new Map(rubricStore.list().map(r=>[r.examId,r]));
      if (active&&!known.has(active.examId)) known.set(active.examId,{...active,examName:active.examName||""});
      group.replaceChildren(new Option("新建手动考试",""));
      for (const r of known.values()) group.add(new Option(label(r),r.examId));
      setExam();
      el("pdfSubject").value=draft.subject;
      el("pdfStep").value="1";
      for (const id of ["pdfChoices","pdfWhole","pdfParts"]) el(id).checked=true;
      source.value=draft.source;
      expected={section:/^非选择/m.test(draft.source),choices:/^单选/m.test(draft.source)};
      el("pdfRaw").textContent=data.pages.map((p,i)=>"第 "+(i+1)+" 页\n"+p.text).join("\n\n");
      review.hidden=false;
      status(data.pages.length+" 页 · "+(scanned?"本机 OCR":"文字提取")+" · 审核前不会写入细则库");
      refresh();
    } catch(e) {
      if (controller===current) status(current.signal.aborted?"识别超时，请拆分文件。":e.message);
    } finally {clearTimeout(timer);}
  };

  function validate() {
    const examName=name.value.trim(), examId=group.value||"manual:"+examName;
    const subject=el("pdfSubject").value.trim(), step=el("pdfStep").value;
    const parsed=pdfRules.parse(source.value,step);
    const {errors,rows,choices,count,total}=parsed;
    if (expected.section&&!parsed.section) errors.push("请保留非选择题汇总行以核对分值");
    if (expected.choices&&!choices) errors.push("请保留单选题汇总行，不导入时取消勾选即可");
    if (!examName||!subject) errors.push("请填写考试名称和学科");
    if (!/^\d{1,5}(\.\d{1,4})?$/.test(step)||Number(step)<=0) errors.push("请填写有效步长，最多四位小数");
    const pending=[],view=[];
    let skipped=0;
    for (const [i,item] of rows.entries()) {
      const scope=i<choices?"pdfChoices":item.question.includes(".")?"pdfParts":"pdfWhole";
      if (!el(scope).checked) continue;
      const row={...item,examId,examName,subject};
      if (active?.examId===examId&&active.subject===subject&&active.question===row.question&&
          !rubricStore.compatible(active,row)) errors.push(row.question+" 题满分或步长与当前阅卷任务不符");
      const existing=rubricStore.get(row);
      if (existing) {
        if (!rubricStore.compatible(existing,row)||rubricStore.text(existing)!==rubricStore.text(row))
          errors.push(row.question+" 题已有不同细则，不会覆盖。请核对考试或取消对应类别");
        else skipped++;
      } else pending.push(row);
      if (rubricStore.text(row).length>8000) errors.push(row.question+" 题超过 8000 字");
      view.push({row,exists:!!existing});
    }
    const selection=choices?rows.slice(0,choices).reduce((n,r)=>n+Number(r.maxScore),0):0;
    const summary="单选 "+choices+" 题 "+(+selection.toFixed(4))+" 分 · 非选择 "+count+" 题 "+total+" 分 · 小问 "+
      rows.filter(r=>r.question.includes(".")).length+" 个"+(skipped?" · 跳过相同 "+skipped+" 条":"");
    return {pending,view,errors,summary,noTotal:count&&!parsed.section};
  }
  function refresh() {
    approved.checked=false;
    save.disabled=approved.disabled=true;
    snapshot=null;
    const results=el("pdfResults");
    results.replaceChildren();
    try {
      const {pending,view,errors,summary,noTotal}=validate();
      for (const {row,exists} of view) {
        const details=document.createElement("details"), title=document.createElement("summary"), pre=document.createElement("pre");
        const symbols=scanned&&/[①-⑳⁺⁻₀-₉→]|(?:^|；)[O0](?:；|$)/.test(row.answer);
        title.textContent=row.question+" 题 · "+row.maxScore+" 分"+(exists?" · 已存在":"")+(symbols?" · 核对符号":"");
        if (symbols) title.style.color="#8a5700";
        pre.textContent=rubricStore.text(row);
        details.append(title,pre);
        results.append(details);
      }
      check.dataset.error=String(!!errors.length);
      check.textContent=[summary,...new Set(errors)].join("\n")+(noTotal?"\n未识别非选择题汇总，请对照原件核对题数和总分。":"");
      save.textContent="保存 "+pending.length+" 条到细则库";
      if (!errors.length&&pending.length) {
        snapshot=JSON.stringify(pending);
        approved.disabled=false;
      }
    } catch(e) { check.textContent=e.message; }
  }
  review.oninput=e=>{
    if (e.target===approved) return;
    if (e.target===group) setExam();
    refresh();
  };
  approved.onchange=()=>{save.disabled=!snapshot||!approved.checked;};
  window.addEventListener("storage",()=>{if(dialog.open&&!review.hidden) refresh();});
  save.onclick=async()=>{
    if (!approved.checked||!snapshot||save.disabled) return;
    save.disabled=true;
    const reviewed=snapshot;
    try {
      const saved=await navigator.locks.request("rubric-import",()=>{
        const {pending,errors}=validate();
        if (!approved.checked||reviewed!==snapshot||errors.length||JSON.stringify(pending)!==reviewed)
          throw new Error("内容已变化，请重新核对。");
        rubricStore.importRows(pending);
        return pending;
      });
      reset();
      dialog.close();
      el("search").value="";
      openRow(rubricStore.get(saved[0]));
      feedback("已审核导入 "+saved.length+" 条，原有记录未覆盖。");
    } catch(e) { refresh();check.textContent=e.message; }
  };
})();
