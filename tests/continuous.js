// Run the actual window logic with simulated Chrome events, screenshots and model.
const assert = require("assert").strict;
const vm = require("vm");
const fs = require("fs");
const crypto = require("crypto");
const script = ["locator", "rubricStore", "rubricEditor", "reviewQueue", "continuous"].map(name =>
  fs.readFileSync(require.resolve("../code/" + name + ".js"), "utf8")).join("\n");
const flush = () => new Promise(resolve => setImmediate(resolve));
const result = {score: 4, answer: "answer", reason: "reason"};

function panel(records = new Map()) {
  const elements = {};
  const $ = id => elements[id] || (elements[id] = {
    value: "", dataset: {}, replaceChildren() {}, add() {}, removeAttribute() {}
  });
  const p = { now: 0, pixels: "A", sent: [], calls: [], actions: [], reply: () => result };
  const channel = {
    onMessage: {addListener(fn) { p.update = fn; }},
    onDisconnect: {addListener(fn) { p.disconnect = fn; }},
    postMessage() {}
  };
  const tabs = {
    connect: () => channel, query: async () => [{id: 1}],
    captureVisibleTab: async () => p.pixels,
    sendMessage: async (_, message) => message.formAction ? p.form(message) : ({
      id: message.id, proof: p.readProof ? p.readProof(message) : message.target.proof,
      revision: p.state.revision, question: p.state.question, examId: p.state.examId, subject: p.state.subject,
      codeno: p.state.codeno, step: p.state.step, maxScore: p.state.maxScore,
      routeVersion: p.state.routeVersion, x: 0, y: 0, left: 0, top: 0, right: 300, bottom: 100,
      w: 300, h: 100, width: 800, height: 600, dpr: 1
    })
  };
  vm.runInNewContext(script, {
    $, confirm: () => p.confirm !== false, localStorage: {get length(){return records.size;}, key:i=>[...records.keys()][i],
      getItem:k=>records.get(k) ?? null, setItem:(k,v)=>records.set(k,v),removeItem:k=>records.delete(k)},
    Option: class {}, URLSearchParams, TextEncoder, location: {search: "?batch=1&window=2"},
    crypto: {subtle: {digest: async (_, data) => crypto.createHash("sha256").update(data).digest()}},
    window: {addEventListener(name,cb) {if(name==="storage") p.storage=cb;}}, document: {body: {classList: {add() {}}}},
    chrome: {tabs, runtime: {}}, navigator: {locks: {request: (_, opts, fn) => fn(true)}},
    performance: {now: () => p.now}, Date: {now: () => p.now + 1},
    AbortController: class { constructor() { this.signal = {}; } abort() { this.signal.aborted = true; } },
    AbortSignal: {timeout() {}}, clearTimeout() {},
    setTimeout(fn, ms) {
      if (ms === 15000) p.expire = fn;
      if (ms <= 1000) { if (ms === 1000) p.onDelay?.(); p.now += ms; fn(); }
    },
    Image: class { async decode() {} }, crop: img => "data:image/png;base64," + img.src,
    addDetail() {},
    local: async (path, payload) => {
      p.calls.push(path);
      if (path === "info") return {session: "s", host: "h", model: "m", batchGuard: true, autoGuard:true};
      assert.equal(path, "batch-grade");
      assert.match(payload.task, /^[a-f0-9]{64}$/);
      assert(!("codeno" in payload));
      assert(!("proof" in payload) && !("urls" in payload) && !("target" in payload));
      p.sent.push(payload);
      return p.reply();
    }
  });
  p.$ = $;
  p.reviews = () => [...records.entries()].filter(([k])=>k.startsWith("grading.review.")).map(([,v])=>JSON.parse(v));
  p.form = m => {
    p.actions.push(m.formAction);
    if (p.fail === m.formAction) return {error:"页面输入发生变化"};
    if (m.formAction === "prepare") return {ticket:"test"};
    assert.equal(m.ticket,"test");
    assert.equal(m.score,4);
    return m.formAction === "fill" ? {filled:true} : {clicked:true};
  };
  p.tick = (changes = {}, ms = 1500) => {
    p.now += ms;
    p.state = {...p.state, ...changes};
    p.update(p.state);
  };
  p.images = id => [{id, proof: id, kind: "图片", width: 300, height: 100, parent: 1, region: 7,
    x: 0, y: 0, w: 300, h: 100}];
  p.tick({running: true, supported: true, visible: true, question: "28.2", examId:"exam:123", subject:"生物",
    codeno: "10001", maxScore: "6", step: "1", revision: 1, routeVersion: 0, progress:"10",
    candidates: p.images(1)});
  p.prepare = async () => {
    await $("sample").onclick();
    $("rubric").value = "rules";
    $("consent").checked = true;
    $("consent").onchange();
    assert.equal($("run").disabled, false, $("status").textContent);
  };
  return p;
}

async function scored() {
  const p = panel();
  await p.prepare();
  await p.$("run").onclick();
  assert.match(p.$("advice").textContent, /10001.*4 \/ 6/);
  return p;
}

async function automatic() {
  const p=panel();
  p.$("exam").value="测试";
  p.$("answer").value="答案";
  p.$("rubric").value="各一分";
  p.$("saveRule").onclick();
  await p.$("sample").onclick();
  p.$("mode").value="auto";
  p.$("limit").value="2";
  p.$("mode").onchange();
  p.$("consent").checked=true;
  p.$("consent").onchange();
  p.reply=()=>({...result,eligible:true});
  return p;
}

(async () => {
  const auto=await automatic();
  await auto.$("run").onclick();
  assert.deepEqual(auto.actions,["prepare","fill","commit"]);
  assert.equal(auto.sent[0].automatic,true);
  auto.tick();
  assert.equal(auto.sent.length,1);
  for (const n of [2,3]) {
    auto.pixels=String(n);
    auto.tick({revision:n,codeno:String(10000+n),candidates:auto.images(n),progress:String(9+n)});
    auto.tick();auto.tick();
    await flush();
  }
  assert.equal(auto.sent.length,2);
  assert.equal(auto.actions.filter(x=>x==="commit").length,2);
  assert.match(auto.$("tally").textContent,/2 \/ 2/);
  assert(auto.$("halt").disabled);
  assert.equal(auto.reviews().length,0);
  for(const scenario of ["prepare","fill","commit","timeout","decline","low","cancel","pixels","rules"]) {
    const q=await automatic();
    q.fail=scenario;
    if(scenario==="decline")q.confirm=false;
    if(scenario==="low")q.reply=()=>result;
    if(scenario==="pixels")q.onDelay=()=>{q.pixels="stale";};
    if(scenario==="cancel")q.onDelay=()=>q.$("halt").onclick();
    if(scenario==="rules")q.$("answer").value="new";
    await q.$("run").onclick();
    if(scenario==="timeout"){
      q.tick({codeno:"10002",revision:2,candidates:q.images(2)});
      q.expire();
      assert.match(q.$("status").textContent,/待确认/);
    }
    q.tick();await flush();
    assert.equal(q.actions.filter(x=>x==="commit").length,["commit","timeout"].includes(scenario)?1:0,scenario);
    if (["decline","rules","prepare"].includes(scenario)) assert.equal(q.sent.length,0);
    assert.equal(q.reviews().length,q.sent.length,scenario);
    if (q.sent.length) {
      const [review]=q.reviews();
      assert.equal(review.code,"10001");
      assert.equal(review.active,false);
      if(["timeout","commit"].includes(scenario)) assert.match(review.stage,/待确认/);
    }
  }
  const records = new Map();
  const setup = panel(records);
  setup.$("exam").value="考试 A";
  setup.$("answer").value="叶绿体";
  setup.$("rubric").value="每空 1 分";
  setup.$("saveRule").onclick();
  assert.equal(records.size, 1);
  const loaded = panel(records);
  assert.equal(loaded.$("answer").value, "叶绿体");
  assert.equal(loaded.calls.length, 0);
  await loaded.$("sample").onclick();
  assert(loaded.$("run").disabled);
  loaded.$("consent").checked=true;
  loaded.$("consent").onchange();
  await loaded.$("run").onclick();
  assert.equal(loaded.sent[0].rules,"标准答案：\n叶绿体\n评分细则：\n每空 1 分");
  assert(!JSON.stringify(loaded.sent).includes("考试 A"));
  const key = [...records.keys()][0];
  records.delete(key);
  loaded.storage({key});
  assert(loaded.$("halt").disabled);
  assert.equal(loaded.$("answer").value, "");
  assert.equal(loaded.$("rubric").value, "");
  assert.equal(loaded.$("consent").checked, false);
  const once = panel();
  await once.prepare();
  await once.$("once").onclick();
  assert.match(once.$("advice").textContent, /4 \/ 6/);
  assert(once.$("halt").disabled && once.$("once").disabled);
  once.pixels = "other";
  once.tick({codeno: "10002", revision: 2, candidates: once.images(2)});
  once.tick();
  await flush();
  assert.equal(once.sent.length, 1);
  assert.equal(once.$("advice").textContent, "");
  const unverified = panel();
  unverified.tick({candidates: [{...unverified.images(1)[0], proof: undefined}]});
  assert(unverified.$("sample").disabled && unverified.$("probe").disabled);
  await unverified.$("sample").onclick();
  assert.deepEqual(unverified.calls, []);
  for (const stage of [1, 2, 3, 4, 5]) {
    const p = panel();
    await p.prepare();
    let checks = 0;
    // Before screenshot, after screenshot, final check, before/after result screenshot.
    p.readProof = m => ++checks === stage ? undefined : m.target.proof;
    await p.$("run").onclick();
    assert.equal(p.sent.length, stage <= 3 ? 0 : 1);
    assert.equal(p.$("advice").textContent, "");
    assert.match(p.$("status").textContent, /校验已失效/);
  }
  const renewed = await scored();
  renewed.tick({candidates: [{...renewed.images(2)[0], proof: 21}]});
  renewed.tick({}, 6500);
  assert.equal(renewed.sent.length, 1);
  assert(renewed.$("halt").disabled);
  for (const imageFirst of [true, false]) {
    const p = await scored();
    p.tick();
    const code = {codeno: "10002", revision: 2};
    const img = {candidates: p.images(2)};
    p.tick(imageFirst ? img : code);
    assert.equal(p.$("advice").textContent, "");
    p.tick();
    await flush();
    assert.equal(p.sent.length, 1);
    p.pixels = "B";
    p.tick(imageFirst ? code : img);
    p.tick({}, 50);
    await flush();
    assert.equal(p.sent.length, 1);
    p.tick();
    await flush();
    assert.match(p.$("advice").textContent, /10002.*4 \/ 6/);
    p.tick({codeno: "10001", revision: 3, candidates: p.images(3)});
    p.tick();
    await flush();
    assert.equal(p.sent.length, 2);
    assert.match(p.$("status").textContent, /不重复/);
  }
  for (const action of ["switch", "hide", "disconnect", "pause", "redraw"]) {
    const p = panel();
    await p.prepare();
    let finish;
    p.reply = () => new Promise(resolve => { finish = resolve; });
    const done = p.$("run").onclick();
    await flush();
    if (action === "switch") p.tick({codeno: "10002", revision: 2});
    if (action === "hide") p.tick({visible: false});
    if (action === "disconnect") p.disconnect();
    if (action === "pause") p.$("halt").onclick();
    if (action === "redraw") p.pixels = "B";
    finish(result);
    await done;
    assert.equal(p.$("advice").textContent, "", action);
    assert.equal(p.$("sheet").hidden, true);
  }
  const changed = panel();
  await changed.prepare();
  changed.pixels = "changed";
  await changed.$("run").onclick();
  assert.equal(changed.sent.length, 0);
  for (const change of [{examId:"exam:456"}, {subject:"化学"}, {question: "29"}, {step: null}, {routeVersion: 1}, {}]) {
    const p = await scored();
    p.tick({revision: 2, codeno: "10002", candidates: p.images(2), ...change});
    p.tick();
    await flush();
    assert.equal(p.sent.length, 1);
    assert.equal(p.$("halt").disabled, true);
  }
  const p = panel();
  const logo = {...p.images(11)[0], region: 8};
  p.tick({candidates: [logo, ...p.images(1)]});
  p.$("region").value = "11";
  p.$("region").onchange();
  await p.prepare();
  p.$("region").value = "1";
  p.$("region").onchange();
  assert(p.$("run").disabled && p.$("sheet").hidden);
  await p.prepare();
  await p.$("run").onclick();
  p.tick({candidates: [...p.images(1), logo]});
  assert.match(p.$("advice").textContent, /10001/);
  p.pixels = "B";
  p.tick({revision: 2, codeno: "10002", candidates: [logo, {...logo, id: 12},
    {...p.images(2)[0], x: 10, width: 302}, {...logo, id: 13}]});
  p.tick();
  await flush();
  assert.equal(p.$("region").value, "2");
  assert.equal(p.sent.length, 2);
  for (const mismatch of [{region: 9}, {binding: "conflict"}, {parent: 3}, {x: 200}, {width: 400}, {kind: "画布"}, null]) {
    const q = await scored();
    q.pixels = "B";
    const candidates = mismatch ? [{...q.images(2)[0], ...mismatch}] : [...q.images(2), ...q.images(3)];
    q.tick({revision: 2, codeno: "10002", candidates});
    q.tick();
    q.tick({}, 6500);
    await flush();
    assert.equal(q.sent.length, 1);
    assert(q.$("halt").disabled);
    assert(q.$("sheet").hidden);
  }
  const probe = panel();
  await probe.$("probe").onclick();
  assert(probe.$("run").disabled);
  await probe.$("probe").onclick();
  assert.match(probe.$("diagnostics").textContent, /通过 1 份/);
  probe.pixels = "B";
  probe.tick({revision: 2, codeno: "10002", candidates: probe.images(2)});
  probe.tick();
  await flush();
  assert.match(probe.$("diagnostics").textContent, /通过 2 份/);
  probe.tick({revision: 3, codeno: "10001", candidates: probe.images(3)});
  probe.tick();
  await flush();
  assert.match(probe.$("status").textContent, /拦截重复答卷/);
  assert.equal(probe.sent.length, 0);
  assert.deepEqual(probe.calls, []);
  const history = panel();
  await history.$("probe").onclick();
  await history.$("probe").onclick();
  history.tick({review: true, running: false, candidates: []});
  assert(history.$("sheet").hidden && history.$("run").disabled && history.$("probe").disabled);
  history.tick({review: false, running: true, candidates: history.images(3), revision: 3});
  await history.prepare();
  await history.$("run").onclick();
  assert.equal(history.sent.length, 1, "local probes must not reserve production tasks");
  console.log("Continuous grading scenarios passed");
})().catch(error => { console.error(error); process.exitCode = 1; });
