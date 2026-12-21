// EEG artifact-removal viewer. Data: demo-data.js (window.EEG_DEMO), written by
// eeg-diffusion/scripts/export_demo.py from the saved grouped-split benchmark outputs.
(function () {
  "use strict";
  const D = window.EEG_DEMO;
  if (!D) return;
  const SVGNS = "http://www.w3.org/2000/svg";
  const $ = (id) => document.getElementById(id);

  const ARTS = [
    { key: "eog", label: "Ocular (EOG)" },
    { key: "emg", label: "Muscle (EMG)" },
  ];
  // Draw order: noisy at the back, clean (dashed) on top.
  const SERIES = [
    { key: "noisy", label: "Noisy input", short: "Noisy", color: "var(--s-noisy)", width: 1.5, dash: "" },
    { key: "wavelet", label: "Wavelet (classical)", short: "Wavelet", color: "var(--s-wavelet)", width: 1.5, dash: "" },
    { key: "tcn", label: "TCN (0.35 M params)", short: "TCN", color: "var(--s-tcn)", width: 1.75, dash: "" },
    { key: "diffusion", label: "Diffusion (DDIM-50, 5.7 M params)", short: "Diffusion", color: "var(--s-diffusion)", width: 1.75, dash: "" },
    { key: "clean", label: "Clean ground truth", short: "Clean", color: "var(--s-clean)", width: 2, dash: "6 4" },
  ];
  const METHOD_ROWS = ["noisy", "wavelet", "tcn", "diffusion"];
  const SNRS = D.meta.snrs.map((s) => String(s)); // "-7", ..., "2"
  const FS = D.meta.fs;
  const N_TEST = D.meta.n_test;

  const state = { art: "eog", snr: "-4", ex: 0, view: "time", visible: new Set(SERIES.map((s) => s.key)), cursor: null };
  // Opening view (rule in export_demo.py): example closest to the test-set median diffusion - TCN RRMSE.
  const DV = D.meta.default_view;
  if (DV) { state.art = DV.artifact; state.snr = String(DV.snr); state.ex = DV.example; }
  // Optional deep link: ?artifact=emg&snr=-7&example=3&view=spectrum
  const qs = new URLSearchParams(location.search);
  if (ARTS.some((a) => a.key === qs.get("artifact"))) state.art = qs.get("artifact");
  if (SNRS.includes(qs.get("snr"))) state.snr = qs.get("snr");
  const qex = parseInt(qs.get("example"), 10);
  if (qex >= 1 && qex <= D.artifacts[state.art].length) state.ex = qex - 1;
  if (qs.get("view") === "spectrum") state.view = "spectrum";
  if (!SNRS.includes(state.snr)) state.snr = SNRS[0];

  const fmtSnr = (s) => (Number(s) > 0 ? "+" : Number(s) < 0 ? "−" : "") + Math.abs(Number(s)) + " dB";
  const fmt = (v, d = 3) => (v == null ? "–" : Number(v).toFixed(d));
  const seriesBy = Object.fromEntries(SERIES.map((s) => [s.key, s]));

  // ---- decoding (int16 little-endian, base64) ----
  const cache = new Map();
  function decode(b64, q) {
    const bin = atob(b64);
    const n = bin.length / 2;
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
      if (v & 0x8000) v -= 0x10000;
      out[i] = v * q;
    }
    return out;
  }
  function current() {
    const id = `${state.art}|${state.ex}|${state.snr}`;
    if (!cache.has(id)) {
      const e = D.artifacts[state.art][state.ex].snr[state.snr];
      const t = {}, p = {};
      for (const s of SERIES) {
        t[s.key] = decode(e.t[s.key], e.q);
        p[s.key] = decode(e.p[s.key], e.qp); // log10 PSD
      }
      cache.set(id, { t, p, m: e.m });
    }
    return cache.get(id);
  }

  // ---- controls ----
  function button(label, pressed, onClick, aria) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ctl";
    b.innerHTML = label;
    if (aria) b.setAttribute("aria-label", aria);
    b.setAttribute("aria-pressed", String(pressed));
    b.addEventListener("click", onClick);
    return b;
  }
  function buildControls() {
    const a = $("ctl-artifact"), s = $("ctl-snr"), e = $("ctl-example"), v = $("ctl-view");
    a.replaceChildren(...ARTS.map((x) => button(x.label, x.key === state.art, () => { state.art = x.key; update(); })));
    s.replaceChildren(...SNRS.map((x) => button(fmtSnr(x), x === state.snr, () => { state.snr = x; update(); },
      `Input SNR ${fmtSnr(x)}`)));
    e.replaceChildren(...D.artifacts[state.art].map((x, i) =>
      button(`${i + 1} <small>#${x.test_index}</small>`, i === state.ex, () => { state.ex = i; update(); },
        `Example ${i + 1}, test segment ${x.test_index}`)));
    v.replaceChildren(
      button("Time", state.view === "time", () => { state.view = "time"; state.cursor = null; update(); }, "Time-domain view"),
      button("Spectrum", state.view === "spectrum", () => { state.view = "spectrum"; state.cursor = null; update(); }, "Power-spectrum view"));

    const st = $("ctl-series");
    st.replaceChildren(...SERIES.map((x) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "series-btn";
      const on = state.visible.has(x.key);
      b.setAttribute("aria-pressed", String(on));
      b.title = (on ? "Hide " : "Show ") + x.label;
      b.innerHTML = `<svg width="22" height="8" aria-hidden="true"><line x1="1" y1="4" x2="21" y2="4" stroke="${x.color}" stroke-width="${x.key === "clean" ? 2.2 : 2}" ${x.dash ? `stroke-dasharray="4 3"` : ""}/></svg>${x.short}`;
      b.addEventListener("click", () => {
        if (state.visible.has(x.key)) state.visible.delete(x.key); else state.visible.add(x.key);
        update(true);
      });
      return b;
    }));
  }

  // ---- headline (computed from the exported test-set means) ----
  function buildHeadline() {
    const S = D.summary;
    const cells = (a) => D.artifacts[a].flatMap((e) => SNRS.map((k) => e.snr[k].m));
    const views = (a) => cells(a).length;
    const wins = (a) => cells(a).filter((m) => m.diffusion.rrmse < m.tcn.rrmse).length;
    const everySnr = ["eog", "emg"].every((a) =>
      SNRS.every((s) => D.means[a][s].tcn.rrmse < D.means[a][s].diffusion.rrmse && D.means[a][s].tcn.cc > D.means[a][s].diffusion.cc));
    $("headline").innerHTML =
      `<p><strong>Result on all ${N_TEST} test segments:</strong> the much smaller TCN regressor (0.35 M parameters) ` +
      `beats the diffusion model (5.7 M)${everySnr ? " at every input SNR, on both artifacts" : ""}. ` +
      `Mean temporal RRMSE over the six SNRs (lower is better): EOG TCN ${fmt(S.eog.tcn.rrmse)} vs diffusion ${fmt(S.eog.diffusion.rrmse)}; ` +
      `EMG TCN ${fmt(S.emg.tcn.rrmse)} vs diffusion ${fmt(S.emg.diffusion.rrmse)}. Both learned models are far better than the wavelet baseline ` +
      `(EOG ${fmt(S.eog.wavelet.rrmse)}, EMG ${fmt(S.emg.wavelet.rrmse)}).</p>` +
      `<p>A single example can go either way: in the ${views("eog")} example views on this page (examples × SNRs), diffusion has the lower RRMSE ` +
      `in ${wins("eog")} for EOG and ${wins("emg")} of ${views("emg")} for EMG. Compare each example with the test-set means in the table under the chart.</p>`;
  }

  // ---- chart ----
  let geom = null;
  function el(tag, attrs, parent) {
    const e = document.createElementNS(SVGNS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function niceTicks(lo, hi, n) {
    const span = hi - lo || 1;
    const step0 = span / n;
    const mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) || 10 * mag;
    const ticks = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) ticks.push(+v.toFixed(10));
    return { ticks, step };
  }

  function drawChart() {
    const svg = $("chart");
    const wrap = $("chart-wrap");
    const W = Math.max(280, wrap.clientWidth);
    const narrow = W < 560;
    const H = Math.round(Math.min(430, Math.max(narrow ? 300 : 260, W * 0.44)));
    const m = { l: narrow ? 42 : 54, r: narrow ? 62 : 84, t: 10, b: 40 };
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("width", W);
    svg.setAttribute("height", H);
    svg.replaceChildren();

    const d = current();
    const spec = state.view === "spectrum";
    const src = spec ? d.p : d.t;
    const n = src.clean.length;
    const xs = spec ? D.meta.freqs_hz : Array.from({ length: n }, (_, i) => i / FS);
    const xMax = xs[xs.length - 1];
    const vis = SERIES.filter((s) => state.visible.has(s.key));

    let lo = Infinity, hi = -Infinity;
    for (const s of vis) for (const v of src[s.key]) { if (v < lo) lo = v; if (v > hi) hi = v; }
    if (!vis.length || !isFinite(lo)) { lo = spec ? -4 : -3; hi = spec ? 0 : 3; }
    let clipped = false;
    if (spec) {
      lo = Math.floor(lo); hi = Math.ceil(hi);
      // Show at most 7 decades; deeper values (e.g. the clean trace above ~80 Hz) run off the bottom.
      if (hi - lo > 7) { lo = hi - 7; clipped = true; }
    }
    else { const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad; }

    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const X = (v) => m.l + (v / xMax) * pw;
    const Y = (v) => m.t + (1 - (v - lo) / (hi - lo)) * ph;

    // grid + axes
    const g = el("g", { class: "grid" }, svg);
    const ax = el("g", { class: "axis" }, svg);
    const yt = spec ? { ticks: Array.from({ length: hi - lo + 1 }, (_, i) => lo + i) } : niceTicks(lo, hi, 6);
    const ySkip = spec && yt.ticks.length > 7 ? 2 : 1;
    yt.ticks.forEach((v, i) => {
      el("line", { x1: m.l, x2: m.l + pw, y1: Y(v), y2: Y(v), "stroke-opacity": v === 0 && !spec ? 1 : 0.6 }, g);
      if (i % ySkip) return;
      const t = el("text", { x: m.l - 6, y: Y(v) + 4, "text-anchor": "end" }, ax);
      if (spec) { t.textContent = "10"; const sup = el("tspan", { dy: -5, "font-size": "9px" }, t); sup.textContent = String(v).replace("-", "−"); }
      else t.textContent = String(+v.toFixed(2)).replace("-", "−");
    });
    const xt = spec ? niceTicks(0, xMax, narrow ? 4 : 8) : niceTicks(0, xMax, narrow ? 4 : 8);
    xt.ticks.forEach((v) => {
      el("line", { x1: X(v), x2: X(v), y1: m.t + ph, y2: m.t + ph + 4 }, g);
      const t = el("text", { x: X(v), y: m.t + ph + 16, "text-anchor": "middle" }, ax);
      t.textContent = String(+v.toFixed(2));
    });
    el("line", { x1: m.l, x2: m.l + pw, y1: m.t + ph, y2: m.t + ph }, g);
    const xl = el("text", { class: "axis-title", x: m.l + pw / 2, y: H - 4, "text-anchor": "middle" }, svg);
    xl.textContent = spec ? "frequency (Hz)" : "time (s)";
    const yl = el("text", { class: "axis-title", transform: `translate(11 ${m.t + ph / 2}) rotate(-90)`, "text-anchor": "middle" }, svg);
    yl.textContent = spec ? (narrow ? "power (SD²/Hz)" : "power (clean SD² / Hz)") : (narrow ? "amplitude (SD)" : "amplitude (clean-segment SD)");

    // traces
    const clipId = "plot-clip";
    const defs = el("defs", {}, svg);
    const cp = el("clipPath", { id: clipId }, defs);
    el("rect", { x: m.l, y: m.t, width: pw, height: ph }, cp);
    const tg = el("g", { "clip-path": `url(#${clipId})` }, svg);
    for (const s of vis) {
      const arr = src[s.key];
      let dstr = "";
      for (let i = 0; i < arr.length; i++) dstr += (i ? "L" : "M") + X(xs[i]).toFixed(1) + " " + Y(arr[i]).toFixed(1);
      const p = el("path", { class: "trace", d: dstr, stroke: s.color, "stroke-width": s.width }, tg);
      if (s.dash) p.setAttribute("stroke-dasharray", s.dash);
      if (s.key === "noisy") p.setAttribute("stroke-opacity", 0.9);
    }

    // direct labels at the right end, de-overlapped
    const labels = vis.map((s) => {
      const arr = src[s.key];
      // spectrum: label at the mean of the last 10 bins so it sits near the line's tail
      const tail = spec ? arr.slice(-10).reduce((a, b) => a + b, 0) / 10 : arr[arr.length - 1];
      return { s, y: Math.min(m.t + ph, Math.max(m.t, Y(tail))) };
    }).sort((a, b) => a.y - b.y);
    const gap = 13;
    for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < gap) labels[i].y = labels[i - 1].y + gap;
    const over = labels.length ? labels[labels.length - 1].y - (m.t + ph) : 0;
    if (over > 0) labels.forEach((l) => (l.y -= over));
    for (let i = labels.length - 2; i >= 0; i--) if (labels[i + 1].y - labels[i].y < gap) labels[i].y = labels[i + 1].y - gap;
    const lg = el("g", {}, svg);
    labels.forEach((l) => {
      const t = el("text", { class: "dlabel", x: m.l + pw + 6, y: l.y + 4, fill: l.s.color }, lg);
      t.textContent = l.s.short;
    });

    const cur = el("line", { class: "cursor", y1: m.t, y2: m.t + ph, visibility: "hidden" }, svg);
    $("chart-note").textContent = spec
      ? "Welch PSD with 256-sample windows (as used for spectral RRMSE), log scale." +
        (clipped ? " The axis shows 7 decades; lower values run off the bottom (the clean segments carry almost no power above about 80 Hz)." : "") +
        " Hover or use the arrow keys to read values."
      : "2 s segment at 256 Hz. Amplitude is divided by the clean segment's SD. Hover, or focus the chart and use the arrow keys, to read values.";
    geom = { m, pw, ph, xs, xMax, X, Y, src, vis, spec, cur, W };
    if (state.cursor != null) showCursor(state.cursor);
  }

  // ---- hover / keyboard readout ----
  function showCursor(i) {
    if (!geom) return;
    const { xs, X, src, vis, spec, cur, W } = geom;
    i = Math.max(0, Math.min(xs.length - 1, i));
    state.cursor = i;
    const x = X(xs[i]);
    cur.setAttribute("x1", x); cur.setAttribute("x2", x); cur.setAttribute("visibility", "visible");
    const r = $("readout");
    const head = spec ? `${xs[i]} Hz` : `t = ${(xs[i]).toFixed(3)} s`;
    const rows = vis.slice().reverse().map((s) => {
      const v = src[s.key][i];
      const val = spec ? Math.pow(10, v).toExponential(2) : v.toFixed(2);
      return `<div class="r-row"><span><i class="sw" style="border-color:${s.color};${s.dash ? "border-top-style:dashed" : ""}"></i>${s.short}</span><span>${val.replace("-", "−")}</span></div>`;
    }).join("");
    r.innerHTML = `<div class="r-head">${head}</div>${rows || "<div>No traces shown</div>"}`;
    r.hidden = false;
    const scale = $("chart").getBoundingClientRect().width / W;
    const px = x * scale;
    const rw = r.offsetWidth;
    const wrapW = $("chart-wrap").clientWidth;
    r.style.left = (px + 14 + rw > wrapW ? Math.max(0, px - 14 - rw) : px + 14) + "px";
  }
  function hideCursor() {
    state.cursor = null;
    if (geom) geom.cur.setAttribute("visibility", "hidden");
    $("readout").hidden = true;
  }
  function indexAt(clientX) {
    const svg = $("chart");
    const rect = svg.getBoundingClientRect();
    const x = (clientX - rect.left) * (geom.W / rect.width);
    const v = ((x - geom.m.l) / geom.pw) * geom.xMax;
    if (v < 0 || v > geom.xMax) return null;
    // nearest sample
    let best = 0, bd = Infinity;
    const xs = geom.xs;
    const guess = Math.round((v / geom.xMax) * (xs.length - 1));
    for (let k = Math.max(0, guess - 2); k <= Math.min(xs.length - 1, guess + 2); k++) {
      const dd = Math.abs(xs[k] - v);
      if (dd < bd) { bd = dd; best = k; }
    }
    return best;
  }
  function bindPointer() {
    const svg = $("chart");
    svg.addEventListener("pointermove", (e) => {
      if (!geom) return;
      const i = indexAt(e.clientX);
      if (i == null) hideCursor(); else showCursor(i);
    });
    svg.addEventListener("pointerleave", hideCursor);
    const wrap = $("chart-wrap");
    wrap.tabIndex = 0;
    wrap.setAttribute("aria-label", "Chart. Use the left and right arrow keys to read values; Escape to clear.");
    wrap.addEventListener("keydown", (e) => {
      if (!geom) return;
      const n = geom.xs.length;
      const step = e.shiftKey ? Math.round(n / 20) : geom.spec ? 1 : 4;
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        const base = state.cursor == null ? (e.key === "ArrowRight" ? -step : n - 1 + step) : state.cursor;
        showCursor(base + (e.key === "ArrowRight" ? step : -step));
      } else if (e.key === "Home") { e.preventDefault(); showCursor(0); }
      else if (e.key === "End") { e.preventDefault(); showCursor(n - 1); }
      else if (e.key === "Escape") hideCursor();
    });
    wrap.addEventListener("blur", hideCursor);
  }

  // ---- table ----
  function buildTable() {
    const d = current();
    const mean = D.means[state.art][state.snr];
    const best = (key, dir, src) => {
      const vals = METHOD_ROWS.map((k) => src(k)[key]);
      const b = dir < 0 ? Math.min(...vals) : Math.max(...vals);
      return (k) => src(k)[key] === b;
    };
    const exSrc = (k) => d.m[k], meanSrc = (k) => mean[k];
    const bx = { rrmse: best("rrmse", -1, exSrc), srrmse: best("srrmse", -1, exSrc), cc: best("cc", 1, exSrc) };
    const bm = { rrmse: best("rrmse", -1, meanSrc), srrmse: best("srrmse", -1, meanSrc), cc: best("cc", 1, meanSrc) };
    const cell = (v, isBest, cls, sd) =>
      `<td class="${cls}${isBest ? " best" : ""}">${fmt(v)}${sd != null ? ` <span class="sd">± ${fmt(sd)}</span>` : ""}</td>`;
    const rows = METHOD_ROWS.map((k) => {
      const s = seriesBy[k];
      const label = k === "noisy" ? "Noisy input (no-op)" : s.label;
      return `<tr><th scope="row" style="font-family:var(--font-body);font-weight:500;color:var(--text);font-size:0.88rem">` +
        `<i class="sw" style="border-color:${s.color}"></i><span class="lab-long">${label}</span><span class="lab-short">${s.short}</span></th>` +
        cell(d.m[k].rrmse, bx.rrmse(k), "") + cell(d.m[k].srrmse, bx.srrmse(k), "") + cell(d.m[k].cc, bx.cc(k), "") +
        cell(mean[k].rrmse, bm.rrmse(k), "mean", mean[k].rrmse_sd) + cell(mean[k].srrmse, bm.srrmse(k), "mean") +
        cell(mean[k].cc, bm.cc(k), "mean", mean[k].cc_sd) + `</tr>`;
    }).join("");
    document.querySelector("#metrics tbody").innerHTML = rows;
    $("th-mean").textContent = `Test-set mean at ${fmtSnr(state.snr)} (n = ${mean.tcn.n})`;
    $("table-note").textContent =
      `◆ marks the best value in each column. ± is the standard deviation across the ${mean.tcn.n} test segments, ` +
      `so it describes spread between segments, not uncertainty of the mean. Values from the benchmark results (records.json).`;
  }

  // ---- update ----
  function update(keepCursor) {
    if (!keepCursor) state.cursor = null;
    $("readout").hidden = true;
    buildControls();
    const exs = D.artifacts[state.art];
    const e = exs[state.ex];
    const art = ARTS.find((a) => a.key === state.art).label;
    $("chart-title").textContent =
      `${art}, input SNR ${fmtSnr(state.snr)}: example ${state.ex + 1} of ${exs.length} (test segment #${e.test_index}) · ` +
      (state.view === "time" ? "time domain" : "Welch power spectrum");
    $("chart-desc").textContent =
      "Overlaid traces for the noisy input, the clean ground truth and each method's output. The table below gives the same comparison as numbers.";
    drawChart();
    buildTable();
  }

  // ---- about text ----
  const sel = D.meta.selection;
  $("about-sel").textContent =
    `Eight of the ${N_TEST} test segments, drawn at random with a fixed seed (${sel}); the same eight segments are used for both artifacts.`;
  if (DV) $("about-default").textContent =
    ` The page opens on the example closest to the test-set median difference between diffusion and TCN ` +
    `(${ARTS.find((a) => a.key === DV.artifact).label}, ${fmtSnr(String(DV.snr))}: median diffusion − TCN RRMSE ${fmt(DV.median_diff_rrmse)} over ${N_TEST} segments; ` +
    `example ${DV.example + 1}, ${fmt(DV.example_diff_rrmse)}).`;
  $("about-n").textContent = `${N_TEST} clean test segments, each paired with one held-out artifact segment and scored at six SNRs.`;

  buildHeadline();
  bindPointer();
  update();
  let rt = null;
  const ro = new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { drawChart(); }, 60); });
  ro.observe($("chart-wrap"));
})();
