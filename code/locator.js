// Shared by the page and the extension window. Never use list order as identity.
const answerLocator = (() => {
  function suggest(items) {
    items = items.filter(item => item.binding !== "conflict");
    const marked = items.filter(item => item.hint);
    if (marked.length === 1) return marked[0];
    return items.length === 1 ? items[0] : null;
  }

  function match(items, anchor) {
    if (!anchor?.region || anchor.kind !== "图片" || anchor.binding === "conflict") return {};
    const near = (value, base) => Math.abs(value - base) <= Math.max(2, base * 0.05);
    const matches = items.filter(item => item.kind === "图片" && item.region === anchor.region &&
      item.binding !== "conflict" && (anchor.binding !== "match" || item.binding === "match") &&
      near(item.width, anchor.width) && near(item.height, anchor.height));
    // A duplicate may be an old sheet in transition. Never pick the closest one.
    if (matches.length > 1) return { ambiguous: true };
    const item = matches[0];
    if (!item) return {};
    if (item.parent !== anchor.parent && !anchor.marked) return {};
    if (!near(item.w, anchor.w) || !near(item.h, anchor.h) ||
        Math.abs(item.x - anchor.x) > Math.max(16, anchor.w * 0.1) ||
        Math.abs(item.y - anchor.y) > Math.max(16, anchor.h * 0.1)) return {};
    return { item };
  }
  return { suggest, match };
})();
