const fs=require("fs"),vm=require("vm"),assert=require("assert").strict;
const js=n=>fs.readFileSync(require.resolve("../code/"+n+".js"),"utf8");
const store=new Map();
const localStorage={get length(){return store.size},key:i=>[...store.keys()][i],
 getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
let time=0;
const reopen=()=>vm.runInNewContext(js("reviewQueue")+"\nreviewQueue",{localStorage,Date:{now:()=>time}});
const paper={codeno:"10001",question:"17",subject:"生物",examId:"mock",image:"no_image",rules:"no_rules"};
const queue=reopen();
queue.begin("task",paper);
const restored=reopen();
assert.equal(restored.list().length,1);
assert(!JSON.stringify(restored.list()).includes("no_"));
assert.throws(()=>restored.begin("task",paper),/重复/);
assert(!restored.resolve(restored.list()[0]));
time=370000;
assert(restored.resolve(restored.list()[0]));
const record=restored.begin("more",paper);
record.update("提交结果待确认",0);
record.hold("超时");
const row=reopen().list()[0];
assert.equal(row.score,0);
assert.equal(row.stage,"提交结果待确认");
assert.throws(()=>reopen().begin("more",paper),/重复/);
assert(restored.resolve(row));
assert.equal(store.size,0);
const listener={};
const port={onMessage:{addListener(f){listener.msg=f}},onDisconnect:{addListener(f){listener.end=f}},
 postMessage(m){listener.last=m}};
const local=vm.runInNewContext(js("service")+"\nlocal",{chrome:{runtime:{connectNative:()=>port}},
 document:{getElementById(){return null}},DOMException:Error});
(async()=>{
 let finish;
 const signal={addEventListener(_,f){this.abort=f},removeEventListener(){}};
 const pending=local("batch-grade",{},signal,()=>new Promise(resolve=>finish=resolve)).catch(()=>null);
 assert(listener.last.data.guardReady);
 const check=listener.msg({id:listener.last.id,ready:"gate",attempt:2});
 signal.abort();
 finish(true);
 await check;await pending;
 assert.equal(listener.last.allow,false);
 const again=local("batch-grade",{},null,async()=>false);
 const id=listener.last.id;
 await listener.msg({id,ready:"gate",attempt:1});
 assert.equal(listener.last.allow,false);
 await listener.msg({id,result:{error:"blocked"}});
 assert.equal((await again).error,"blocked");
 console.log("Persistent review queue, interrupted jobs and cancelled send checks passed");
})().catch(e=>{console.error(e);process.exitCode=1});
