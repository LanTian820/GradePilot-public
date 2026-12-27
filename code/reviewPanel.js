(() => {
  const filter=$("reviewSearch"), list=$("reviewRows");
  function renderQueue() {
    list.replaceChildren();
    try {
      const rows=reviewQueue.list();
      $("reviewCount").textContent=String(rows.length);
      const found=rows.filter(r=>[r.exam,r.subject,r.question,r.code].join(" ").includes(filter.value.trim()));
      if(!found.length) list.textContent=rows.length?"无匹配记录":"暂无待复核记录";
      for(const r of found) {
        const card=document.createElement("article");
        const heading=document.createElement("strong");
        heading.textContent=[r.exam,r.subject,r.question+" 题","密号 "+r.code].filter(Boolean).join(" · ");
        const detail=document.createElement("div");
        detail.textContent=r.stage+(Number.isFinite(r.score)?" · 模型建议 "+r.score+" 分":"");
        const reason=document.createElement("div");
        reason.textContent=r.reason||"处理中或意外中断。请先核实服务商及网站记录。";
        const time=document.createElement("small");
        time.textContent=new Date(r.time).toLocaleString();
        const button=document.createElement("button");
        button.textContent="已人工处理";
        button.disabled=r.active&&Date.now()-r.time<360000;
        if(button.disabled)reason.textContent+=" 如已中断，满 6 分钟后重新展开。";
        button.onclick=()=>{
          if(confirm("已核实密号 "+r.code+" 的分数和提交记录？仅移除此条，不会重评、提交或解除本机去重。")){
            if(!reviewQueue.resolve(r))renderQueue();
          }
        };
        card.append(heading,detail,reason,time,button);
        list.append(card);
      }
    } catch { list.textContent="无法读取本机复核记录。"; }
  }
  filter.oninput=renderQueue;
  $("reviews").ontoggle=renderQueue;
  reviewQueue.watch(renderQueue);
  window.addEventListener("storage",e=>{if(!e.key||e.key.startsWith("grading.review."))renderQueue();});
})();
