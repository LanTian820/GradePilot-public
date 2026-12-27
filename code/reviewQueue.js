// Journal before dispatch. Only locally useful metadata, never pixels, rules or model text.
const reviewQueue = (() => {
  const prefix="grading.review.v1:";
  let refresh=()=>{};
  function list() {
    const rows=[];
    for(let i=0;i<localStorage.length;i++){
      const key=localStorage.key(i);
      if(key?.startsWith(prefix)) rows.push(JSON.parse(localStorage.getItem(key)));
    }
    return rows.sort((a,b)=>b.time-a.time);
  }
  function write(row) {
    localStorage.setItem(prefix+row.task,JSON.stringify(row));
    refresh();
  }
  function begin(task,s,exam) {
    const key=prefix+task;
    if(localStorage.getItem(key)!==null) throw new Error("本卷有未完成的复核记录，已阻止重复评分。");
    const row={task,time:Date.now(),exam:(exam||s.examName||s.examId||"未识别考试").slice(0,120),
      subject:s.subject,question:s.question,code:s.codeno,stage:"评分结果待核对",active:true};
    try {write(row);} catch {throw new Error("无法保存复核记录，未发送评分。请检查本机存储。");}
    return {
      update(stage,score) {row.stage=stage;if(Number.isFinite(score))row.score=score;write(row);},
      hold(reason) {
        row.active=false;
        row.reason=String(reason).slice(0,220);
        try {write(row);} catch { /* original journal still blocks a duplicate */ }
      },
      finish() {localStorage.removeItem(key);refresh();}
    };
  }
  function resolve(row) {
    const key=prefix+row.task;
    if (row.active&&Date.now()-row.time<360000) return false;
    if(localStorage.getItem(key)!==JSON.stringify(row))return false;
    localStorage.removeItem(key);
    refresh();
    return true;
  }
  return {begin,list,resolve,watch(fn){refresh=fn;fn();}};
})();
