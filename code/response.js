// Page world, top frame only. Observe responses without issuing or changing requests.
(() => {
  let sequence = 0;
  const allowed = url => /^https:\/\/(?:[\w-]+\.)*wylkyj\.com\//i.test(url);
  const maxSize = 4000000;
  function context(data) {
    const meta = {};
    for (const source of [data?.info, data, data?.markedQualityData]) {
      if (!source || typeof source !== "object") continue;
      for (const key of ["examNo", "examId", "esubNo", "examName", "subjectName", "subName"]) {
        const value = source[key];
        if (typeof value !== "string" && !Number.isSafeInteger(value)) continue;
        const text = String(value).trim();
        if (text && text.length <= 120 && !meta[key]) meta[key] = text;
      }
    }
    return meta;
  }
  function observe(body, order, route) {
    if (route !== location.href) return;
    if (typeof body === "string") {
      if (body.length > maxSize || !/imageDatas|esubNo|examNo|examId/.test(body)) return;
      body = JSON.parse(body);
    }
    const data = body?.datas;
    const meta = context(data);
    if (meta.esubNo) document.dispatchEvent(new CustomEvent("wy-exam-context", {
      detail: JSON.stringify(meta)
    }));
    const value = data?.info?.secNo;
    if (typeof value !== "string" && !Number.isSafeInteger(value)) return;
    const code = String(value);
    if (!/^\d{5,40}$/.test(code) || !Array.isArray(data.imageDatas)) return;
    const urls = data.imageDatas.length <= 32
      ? data.imageDatas.map(item => item?.imageData).filter(u => typeof u === "string" &&
        u.length <= 16384 && /^https:\/\//i.test(u)) : [];
    // Keep task metadata bound to the same response as the sheet.
    document.dispatchEvent(new CustomEvent("wy-grading-response-v1", {
      detail: JSON.stringify({ order, code, urls, ...(Object.keys(meta).length ? {meta} : {}) })
    }));
  }

  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...args) {
    const order = ++sequence, route = location.href;
    const done = () => {
      try {
        if (this.status !== 200 || !allowed(this.responseURL)) return;
        if (["", "text", "json"].includes(this.responseType)) observe(this.response, order, route);
      } catch { /* Unreadable response cannot authorize a match. */ }
    };
    this.addEventListener("loadend", done, { once: true });
    try { return send.apply(this, args); }
    catch (error) { this.removeEventListener("loadend", done); throw error; }
  };

  const fetch = window.fetch;
  window.fetch = function (...args) {
    const order = ++sequence, route = location.href;
    const pending = fetch.apply(this, args);
    pending.then(async response => {
      if (response.status !== 200 || !allowed(response.url) ||
          !/json|text\/plain/i.test(response.headers.get("Content-Type") || "") ||
          Number(response.headers.get("Content-Length")) > maxSize) return;
      observe(await response.clone().text(), order, route);
    }).catch(() => {});
    return pending;
  };
})();
