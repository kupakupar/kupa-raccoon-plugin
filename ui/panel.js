(() => {
  const app = document.getElementById("app");
  let loading = false;
  const number = (value) => Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
  const timestamp = (value) => typeof value === "number" ? value : Date.parse(value);
  const node = (tag, className, value) => { const element = document.createElement(tag); if (className) element.className = className; element.textContent = value; return element; };
  const svgNode = (tag, attrs) => { const element = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value); return element; };
  function draw(trend) {
    app.replaceChildren();
    const points = Array.isArray(trend?.points) ? trend.points : [];
    const last = points.at(-1);
    const head = node("div", "row"); head.append(node("span", "", "积分余额趋势"), node("strong", "", last ? `${number(last.amount)} 积分` : "等待余额历史")); app.append(head);
    if (points.length < 2) { app.append(node("p", "muted", "至少两次余额读取后显示曲线")); return; }
    const x0 = timestamp(points[0].at), x1 = timestamp(last.at), now = Date.now();
    const out = trend.runsOut ? timestamp(trend.runsOut) : 0;
    const end = out > now && out - now <= now - x0 ? out : x1;
    const top = Math.max(...points.map((point) => point.amount), trend.fitStart || 0, 1) * 1.08;
    const X = (at) => (timestamp(at) - x0) / Math.max(1, end - x0) * 600;
    const Y = (value) => 100 - Math.max(0, Math.min(top, value)) / top * 100;
    const svg = svgNode("svg", { viewBox:"0 0 600 100", preserveAspectRatio:"none", role:"img", "aria-label":"积分余额趋势" });
    for (const fraction of [0, .5, 1]) svg.append(svgNode("line", { x1:0, x2:600, y1:100 * fraction, y2:100 * fraction, class:"grid" }));
    if (trend.fitFrom) {
      const from = timestamp(trend.fitFrom), slope = (trend.fitNow - trend.fitStart) / Math.max(1, now - from);
      svg.append(svgNode("line", { x1:X(from), y1:Y(trend.fitStart), x2:X(end), y2:Y(trend.fitStart + slope * (end - from)), class:"fit" }));
    }
    svg.append(svgNode("path", { d:points.map((point, index) => `${index ? "L" : "M"}${X(point.at).toFixed(2)},${Y(point.amount).toFixed(2)}`).join(" "), class:"actual" }));
    app.append(svg);
    const axis = node("div", "row small"); axis.append(node("span", "", new Date(x0).toLocaleString()), node("span", "", new Date(end).toLocaleString())); app.append(axis);
    if (trend.perDay > 0) app.append(node("p", "muted", `约每天 ${number(trend.perDay)} 积分`));
    if (trend.runsOut) { const days = Math.max(0, (out - now) / 864e5); app.append(node("p", "muted", days < 1 ? `按此速度，预计 ${Math.max(1, Math.ceil(days * 24))} 小时后用完` : `按此速度，预计 ${Math.ceil(days)} 天后用完`)); }
  }
  function load() {
    if (loading) return;
    loading = true;
    const script = document.createElement("script");
    script.src = `trend.js?at=${Date.now()}`;
    script.onload = () => { loading = false; script.remove(); draw(globalThis.__raccoonTrend); };
    script.onerror = () => { loading = false; script.remove(); app.replaceChildren(node("p", "muted", "积分趋势暂不可用")); };
    document.head.append(script);
  }
  (async () => { if (globalThis.magpie) { await magpie.ready; magpie.onVisibility((visible) => { if (visible) load(); }); } load(); setInterval(() => { if (globalThis.magpie?.visible !== false) load(); }, 60000); })().catch(() => { app.replaceChildren(node("p", "muted", "积分趋势暂不可用")); });
})();
