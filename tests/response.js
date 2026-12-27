const assert = require("assert").strict;
const vm = require("vm");
const fs = require("fs");
const events = [];
const location = {href: "https://www.wylkyj.com/yuejuan/"};
const url = "https://img.example/a?sig=abc";
const body = {datas: {info: {secNo: "001234", unrelated: "omit"},
  imageDatas: [{imageData: url}, {imageData: "data:image/png;base64,omit"}]}};
class XHR {
  constructor() {
    this.responseURL = "https://api.wylkyj.com/synthetic";
    this.responseType = "json";
    this.response = body;
    this.status = 200;
  }
  addEventListener(name, fn) { this.finish = fn; }
  send(value) { this.sent = value; }
}
const document = {dispatchEvent(e) { events.push(JSON.parse(e.detail)); }};
const response = {status: 200, url: location.href, headers: {get: key => key === "Content-Type" ? "application/json" : null},
  clone: () => ({text: async () => JSON.stringify(body)})};
const original = Promise.resolve(response);
const window = {fetch: () => original};
vm.runInNewContext(fs.readFileSync(require.resolve("../code/response.js"), "utf8"), {
  XMLHttpRequest: XHR, document, location, window,
  CustomEvent: class { constructor(name, opts) { this.detail = opts.detail; } }
});
(async () => {
  const xhr = new XHR();
  xhr.send("unchanged");
  assert.equal(xhr.sent, "unchanged");
  xhr.finish();
  assert.deepEqual(events, [{order: 1, code: "001234", urls: [url]}]);
  assert.equal(window.fetch("synthetic"), original);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events[1], {order: 2, code: "001234", urls: [url]});
  for (const update of [{status: 403}, {responseURL: "https://wylkyj.com.example/"},
    {responseType: "text", response: "secNo imageDatas invalid"},
    {response: {datas: {info: {secNo: Number.MAX_SAFE_INTEGER + 1}, imageDatas: []}}}]) {
    const ignored = Object.assign(new XHR(), update);
    ignored.send();
    ignored.finish();
  }
  const late = new XHR();
  late.send();
  location.href += "other";
  late.finish();
  assert.equal(events.length, 2);
  const withExam = new XHR();
  withExam.response = {datas: {...body.datas, examName:"月考", examNo:"X001", esubNo:"subject-11", unrelated:"omit"}};
  withExam.send();
  withExam.finish();
  assert.deepEqual(events[2], {examName:"月考", examNo:"X001", esubNo:"subject-11"});
  assert.deepEqual(events[3].meta, events[2]);
  assert(!JSON.stringify(events).includes("omit"));
  console.log("Response observation checks passed");
})().catch(error => { console.error(error); process.exitCode = 1; });
