const assert = require("assert").strict;
const fs = require("fs"), vm = require("vm");
const source = name => fs.readFileSync(require.resolve("../code/" + name + ".js"), "utf8");
const rows = new Map();
const localStorage = {
  get length() {return rows.size;}, key:i=>[...rows.keys()][i],
  getItem:k=>rows.get(k) ?? null, setItem:(k,v)=>rows.set(k,v), removeItem:k=>rows.delete(k)
};
const task = {supported:true, examId:"esub:math001", subject:"数学", question:"28.2",
  maxScore:"6", step:"1", routeVersion:0, codeno:"012345", candidates:[{url:"do-not-save"}]};
function view() {
  const els = {};
  const $ = id => els[id] || (els[id] = {dataset:{}, value:"", replaceChildren(...items){this.items=items;}});
  const events = {};
  const env = { $, localStorage, confirm:()=>true, Option:class {}, window:{addEventListener(n,cb){events[n]=cb;}} };
  const {store,editor} = vm.runInNewContext(source("rubricStore")+"\n"+source("rubricEditor")+
    "\n;({store:rubricStore,editor:createRubricEditor(()=>{})})",env);
  return {$,editor,store,events};
}
const first = view();
first.editor.sync(task);
first.$("exam").value="月考";
first.$("answer").value="A";
first.$("rubric").value="选对得 6 分";
first.$("saveRule").onclick();
assert.equal(rows.size,1);
assert(!JSON.stringify([...rows]).includes("012345"));
assert(!JSON.stringify([...rows]).includes("do-not-save"));
const {editor,store,$,events} = view();
editor.sync({...task,codeno:"023456"});
assert.equal($("answer").value,"A");
assert.equal($("exam").value,"月考");
assert.match(editor.value(), /选对得 6 分/);
assert(!JSON.parse($("manageRules").dataset.task).codeno);
$("answer").value="未保存";
$("answer").oninput();
editor.sync({...task,codeno:"034567"});
assert.equal($("answer").value,"未保存");
for(const change of [{examId:"esub:math002"},{question:"28.1"},{question:"28.20"},
    {subject:"物理"},{step:"0.5"},{maxScore:"7"},{review:true},{examId:""}]) {
  editor.sync({...task,...change});
  assert.equal(editor.value(),"",JSON.stringify(change));
  editor.sync(task);
  assert.equal($("answer").value,"A");
}
const saved=store.get(task);
store.save({...saved,answer:"B"});
events.storage({key:store.key(task)});
assert.equal($("answer").value,"B");
editor.lock(true);
assert($("answer").disabled && $("saveRule").disabled);
editor.lock(false);
store.remove(task);
events.storage({key:store.key(task)});
assert.equal(editor.value(),"");
assert.equal(rows.size,0);
assert.throws(()=>store.save({...saved,criteria:""}));
assert.throws(()=>store.save({...saved,answer:"A".repeat(8000)}));
store.save({...saved,examId:"manual:周考",examName:"周考"});
editor.sync({...task,examId:""});
assert.equal(editor.value(),"");
$("exam").value="周考";
$("loadRule").onclick();
assert.equal($("answer").value,"A");
console.log("Rubric save, reload, isolation, conflict and deletion checks passed");
