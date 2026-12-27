const assert=require("assert").strict;
const fs=require("fs"),vm=require("vm");
const {prepare,parse}=require("../code/pdfRules");
const draft=prepare([{text:"期末考试\n物理参考答案\n非选择题共1小题，共3分\n第8题（3分）\n（1）甲（0.5分）乙（0.5分）（1分，合理即可）\n（2）丙（2分，答不全给1分）"}]);
const out=parse(draft.source,.5);
assert.deepEqual(out.errors,[]);
assert.deepEqual(out.rows.map(r=>r.maxScore),["1","2","3"]);
assert.equal(out.rows[2].question,"8");
assert(out.rows[0].criteria.includes("合理即可"));
assert(parse(draft.source,1).errors.length);
for(const [a,b] of [["给1","给3"],["共3分","共4分"],["(2)","(1)"],["(1分，合理","(2分，合理"],["(2分，答","(1分，答"]]){
  assert(parse(draft.source.replace(a,b),.5).errors.length,a);
}
assert(parse("单选 2题 每题3分 共6分 A",1).errors.length);
assert(parse("1题(2分)\n甲(2分)\n1题(2分)\n乙(2分)",1).errors.length);
assert.equal(parse("1题(2分)\nhello world(2分)",1).rows[0].answer,"hello world");
const rows=new Map();
const localStorage={
  getItem:k=>rows.has(k)?rows.get(k):null,removeItem:k=>rows.delete(k),
  setItem(k,v){if(rows.size===1)throw Error("quota");rows.set(k,v);}
};
const store=vm.runInNewContext(fs.readFileSync(require.resolve("../code/rubricStore.js"),"utf8")+"\nrubricStore",{localStorage});
const items=out.rows.map(r=>({...r,examName:"期末",examId:"manual:期末",subject:"物理"}));
assert.throws(()=>store.importRows(items),/撤回/);
assert.equal(rows.size,0);
store.save(items[1]);
assert.throws(()=>store.importRows(items),/未覆盖/);
assert.equal(rows.size,1);
console.log("PDF rule parsing, subtotal, step, duplicate and rollback checks passed");
