const assert = require("assert").strict;
const vm = require("vm");
const fs = require("fs");
const callbacks = {};
const rect = {left: 10, top: 10, right: 310, bottom: 110, width: 300, height: 100};
const body = {innerText: "正在评卷 题号 28.2 密号 10001 满分 6 分 步长 1 分",
  getBoundingClientRect: () => rect};
const images = body.children = [1, 2, 3, 4].map(id => ({
  tagName: "IMG", complete: true, naturalWidth: 300, naturalHeight: 100,
  parentElement: body, src: "https://img.example/" + id + "?v=1", getAttribute: () => null,
  classList: [id === 2 ? "answer" : "logo"], getBoundingClientRect: () => rect
}));
const answer = images[1];
const doc = {
  body, images, hidden: false, documentElement: {clientWidth: 800, clientHeight: 600},
  querySelectorAll: query => query === "canvas" ? [] : images,
  elementsFromPoint: () => [answer],
  addEventListener(name, fn) { callbacks[name] = fn; }
};
const event = name => ({addListener(fn) { callbacks[name] = fn; }});
const location = {hostname: "wylkyj.com", pathname: "/yuejuan/a", href: "page1"};
vm.runInNewContext(["locator", "bindings", "content"].map(name =>
  fs.readFileSync(require.resolve("../code/" + name + ".js"), "utf8")).join("\n"), {
  URL, Event: class { constructor(type) { this.type = type; } },
  chrome: {runtime: {id: "test", onConnect: event("connect"), onMessage: event("measure")}},
  document: doc, window: {innerWidth: 800, innerHeight: 600, devicePixelRatio: 1, addEventListener() {}}, location,
  getComputedStyle: () => ({visibility: "visible", opacity: "1"}),
  MutationObserver: class { constructor(fn) { callbacks.change = fn; } observe() {} disconnect() {} },
  setInterval(fn) { callbacks.tick = fn; return 1; }, clearInterval() {},
  setTimeout(fn) { callbacks.refresh = fn; return 2; }
});
let state;
callbacks.connect({name: "grading-panel", onDisconnect: event("disconnect"), onMessage: event("command"),
  postMessage(s) { state = s; }});
callbacks.command({type: "start", batch: true});
const request = () => {
  const anchor = state.candidates.find(c => c.hint);
  return {type: "measure", batch: true, revision: state.revision, anchor, target: anchor, id: anchor.id};
};
function measure(message) {
  let result;
  callbacks.measure(message, {id: "test"}, r => { result = r; });
  return result;
}
doc.dispatchEvent = e => callbacks[e.type]?.(e);
function bind(code, order, urls) {
  callbacks["wy-grading-response-v1"]({target: doc, stopImmediatePropagation() {},
    detail: JSON.stringify({code, order, urls})});
  callbacks.tick();
}
assert.ok(measure(request()).error);
bind("10001", 1, ["https://img.example/2?v=2"]);
assert.ok(measure(request()).error);
bind("10001", 3, ["https://img.example/other", answer.src]);
bind("10001", 2, ["https://img.example/old"]);
bind("99999", 4, ["https://img.example/preload"]);
const original = request();
assert.equal(original.target.proof, 3);
assert(!JSON.stringify(state).includes("https://img.example"));
assert.ok(measure({...original, target: {...original.target, proof: 1}}).error);
assert.equal(measure(original).codeno, "10001");
assert.ok(measure({...original, target: {...original.target, x: 12}}).error);
answer.getAttribute = name => name === "data-codeno" ? "10002" : null;
assert.match(measure(original).error, /密号/);
answer.getAttribute = name => name === "data-codeno" ? "10001" : null;
callbacks.tick();
const bound = request();
assert.equal(measure(bound).codeno, "10001");
answer.getAttribute = () => null;
assert.ok(measure(bound).error);
images.reverse();
images.unshift({...images[0]});
assert.equal(measure(original).codeno, "10001");
images.push({...answer});
assert.match(measure(original).error, /多个/);
images.pop();
answer.classList = ["logo"];
assert.ok(measure(original).error);
answer.classList = ["answer"];
callbacks.load({target: answer});
assert.ok(measure(original).error);
callbacks.refresh();
const reloaded = request();
body.innerText = body.innerText.replace("10001", "10002");
assert.ok(measure(reloaded).error);
callbacks.change();
callbacks.refresh();
assert.equal(state.codeno, "10002");
assert.ok(!request().target.proof);
bind("10002", 5, [answer.src]);
assert.match(state.apiStatus, /冲突/);
answer.src = "https://img.example/2?v=3";
bind("10002", 6, [answer.src, answer.src]);
assert.match(state.apiStatus, /冲突/);
bind("10002", 7, [answer.src]);
assert.equal(measure(request()).proof, 7);
const previous = request();
bind("10002", 8, ["https://img.example/2?v=4"]);
assert.ok(measure(previous).error);
answer.src = "https://img.example/2?v=4";
callbacks.tick();
assert.equal(measure(request()).proof, 8);
body.innerText = "正在评卷 化学 ｜ 28．2 密号 10002 满分 6 分 步长 1 分";
answer.src = "https://img.example/tasks/abc123456/file.png";
callbacks["wy-exam-context"]({target:doc, stopImmediatePropagation() {},
  detail:JSON.stringify({esubNo:"abc123456",examName:"考试一"})});
callbacks["wy-exam-context"]({target:doc, stopImmediatePropagation() {},
  detail:JSON.stringify({esubNo:"xyz123456",examName:"考试二"})});
bind("10002", 9, [answer.src]);
assert.equal(state.examId, "esub:abc123456");
assert.equal(state.examName, "考试一");
assert.equal(state.subject, "化学");
assert.equal(state.question, "28.2");
assert.equal(measure(request()).examId, state.examId);
body.innerText += " 学科：生物 正在评卷 12 正在评卷 13";
callbacks.tick();
assert.equal(state.subject, "");
assert.equal(state.progress, undefined);
location.href = "page2";
callbacks.tick();
assert.equal(state.routeVersion, 1);
assert.equal(state.examId, "");
assert(!request().target.proof);
body.innerText += " 满分 5 分 步长 0.5 分 密号 10003";
callbacks.tick();
assert.equal(state.maxScore, null);
assert.equal(state.step, null);
assert.equal(state.codeno, null);
doc.hidden = true;
callbacks.visibilitychange();
assert.equal(state.visible, false);
console.log("Page identity and capture checks passed");
