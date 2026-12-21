// Gateway session replay. Data: session.js (window.SENTINEL_DEMO), recorded from a real
// gateway session by sentinel-gateway/scripts/export_demo.py. Every number shown comes from it.
(function () {
  "use strict";
  const D = window.SENTINEL_DEMO;
  if (!D) return;
  const REQS = D.requests;
  const byId = Object.fromEntries(REQS.map((r) => [r.id, r]));
  const GROUP = { stream: 0, cache: 0 };
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const ms = (x) => (x == null ? "n/a" : x < 100 ? x.toFixed(1) : x.toFixed(0)) + " ms";
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const deltas = (r) => r.frames.filter((f) => f.kind === "delta");
  const firstMs = (r) => (deltas(r)[0] || {}).t_ms;
  const doneMs = (r) => r.frames[r.frames.length - 1].t_ms;
  const isMarkdown = (r) => r.route && r.route.intent !== "passthrough"
    || (r.cache.outcome === "hit" && /^> _Routed/.test(r.text));

  // ---------- static text built from the recording ----------
  function median(xs) {
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  function fillHonesty() {
    const g = D.gateway;
    const stream = byId.stream;
    const ts = deltas(stream).map((f) => f.t_ms);
    const gaps = ts.slice(1).map((t, i) => t - ts[i]);
    const li = (list, html) => { const e = el("li"); e.innerHTML = html; $(list).append(e); };
    li("honesty-real", "The gateway: the repository's code running locally (FastAPI on uvicorn, <code>127.0.0.1</code>).");
    li("honesty-real", "Every SSE frame, byte for byte, and its arrival time as measured by the recording client.");
    li("honesty-real", `The semantic cache: real embeddings (<code>${g.embedding_model}</code>) in an in-memory Qdrant store, cosine threshold ${g.cache_threshold}.`);
    li("honesty-real", "Intent routing, the retrieval sub-agent and the arithmetic sandbox. Their answers are real outputs.");
    li("honesty-real", "Time to first token, total time and bytes from the gateway's own metrics log.");
    li("honesty-mock", "The upstream model. No API key was set, so the gateway's mock provider answers every plain chat prompt with the same fixed sentence. Request 1 asks for a story; the reply is that canned sentence.");
    li("honesty-mock", `The model's pacing. The mock waits ${g.mock_pacing_ms} ms after each word, a synthetic delay; the median gap between chunks in request 1 was ${gaps.length ? median(gaps).toFixed(1) : "n/a"} ms. That spacing reflects the delay, not a real model's speed.`);
    li("honesty-mock", "Token counts: the mock reports words as tokens.");
    li("honesty-derived", "The gateway doesn't send its route or cache similarity to the client. The recording script recomputed both with the gateway's own code (its keyword classifier; the cache's embedding model and prompt format) and checked them against the stream: a cache hit replays one chunk with no usage block, and routed answers name their route.");
    li("honesty-derived", `Provider fallback is wired (primary <code>${g.health.primary_provider}</code>, fallback <code>${g.health.fallback_provider}</code>) but nothing failed, so it never fired: the gateway logged ${plural(D.alerts.length, "alert")} in this session.`);
    li("honesty-derived", "Cost: the gateway records token counts but has no price table yet, so no dollar figures are shown.");
  }

  function fillAbout() {
    const items = [
      `Recorded ${D.recorded} from <code>sentinel-gateway</code> at commit <code>${D.commit || "unknown"}</code> on ${D.platform}. One session: each request ran once, so expect a few milliseconds of run-to-run variation; the gap between a cache miss and a hit is the point, not the exact figures.`,
      "Client times are measured by the recording client from just before it sends the request. Gateway times come from the gateway's metrics log and start when the request reaches the app, so they are slightly smaller.",
      "Everything ran on one laptop over loopback, with no network in between. This is not a load test or a benchmark.",
      `Gateway configuration for the session: <code>${Object.entries(D.gateway.env).map(([k, v]) => `${k}=${v}`).join(" ")}</code>; <code>/health</code> reported <code>classifier: ${D.gateway.health.classifier}</code>, <code>live_upstream: ${D.gateway.health.live_upstream}</code>.`,
      "Reproduce: <code>uv run python scripts/export_demo.py --out session.js</code> in the repository. It drives the same prompts as <code>demo.py</code> and refuses to write a recording if the recomputed cache or route disagrees with what the stream shows.",
    ];
    items.forEach((h) => { const e = el("li"); e.innerHTML = h; $("about-list").append(e); });
  }

  // ---------- picker ----------
  function buildPicker() {
    REQS.forEach((r, i) => {
      const b = el("button", "pick");
      b.type = "button";
      b.dataset.i = i;
      b.setAttribute("aria-pressed", "false");
      b.append(el("span", "pick-step", r.step), document.createTextNode(r.title));
      b.append(el("span", "pick-sub", `cache ${r.cache.outcome} · ${plural(deltas(r).length, "chunk")} · ${ms(doneMs(r))}`));
      b.addEventListener("click", () => select(i, true));
      document.querySelector(`.picker-list[data-group="${GROUP[r.id] ?? 1}"]`).append(b);
    });
  }

  // ---------- markdown (escaped first; only the few constructs the gateway emits) ----------
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function inline(s) {
    const codes = [];
    s = esc(s).replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
    s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(^|[\s(])_(.+?)_(?=$|[\s.,)])/g, "$1<em>$2</em>");
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[+i]}</code>`);
  }
  function markdown(text) {
    return text.trim().split(/\n{2,}/).map((block) => {
      const lines = block.split("\n");
      if (lines[0].startsWith("> ")) return `<blockquote>${inline(lines.map((l) => l.replace(/^> ?/, "")).join(" "))}</blockquote>`;
      if (/^\d+\. /.test(lines[0])) {
        const items = [];
        lines.forEach((l) => {
          if (/^\d+\. /.test(l)) items.push([l.replace(/^\d+\. /, "")]);
          else items[items.length - 1].push(l.trim());
        });
        return `<ol>${items.map((parts) => `<li>${parts.map(inline).join("<br>")}</li>`).join("")}</ol>`;
      }
      let html = "";
      if (lines[0].startsWith("### ")) html += `<h4>${inline(lines.shift().slice(4))}</h4>`;
      if (lines.length) html += `<p>${lines.map(inline).join("<br>")}</p>`;
      return html;
    }).join("");
  }

  // ---------- metadata panel ----------
  function facts(r) {
    const dl = $("facts");
    dl.replaceChildren();
    const group = (t) => dl.append(el("div", "group", t));
    const row = (k, build, src) => {
      dl.append(el("dt", null, k));
      const dd = el("dd");
      if (typeof build === "string") dd.innerHTML = build; else dd.append(build);
      if (src) dd.append(el("span", "src", src));
      dl.append(dd);
    };
    const num = (x) => `<span class="num">${x}</span>`;
    const c = r.cache;

    group("Semantic cache");
    const hit = c.outcome === "hit";
    row("Outcome", `<span class="badge ${hit ? "badge--hit" : "badge--miss"}">${hit ? "HIT" : "MISS"}</span> ` +
      (hit ? "stored answer replayed; provider not called" : "no close match; request went on to the router"));
    if (c.nearest_prompt == null) {
      row("Nearest entry", "cache empty (first request of the session)");
    } else {
      row("Nearest entry", esc(`“${c.nearest_prompt}”`));
      const wrap = el("div");
      wrap.innerHTML = `${num(c.nearest_similarity.toFixed(4))} ${c.nearest_similarity >= c.threshold ? "≥" : "<"} threshold ${num(c.threshold)}`;
      // Scale 0.5 to 1 so the hit/threshold gap is visible; values below 0.5 are pinned to the left end.
      const LO = 0.5, pos = (v) => `${Math.max(0, (v - LO) / (1 - LO)) * 100}%`;
      const m = el("div", "meter");
      m.setAttribute("role", "img");
      m.setAttribute("aria-label", `Cosine similarity ${c.nearest_similarity.toFixed(4)} on a 0.5 to 1 scale; threshold ${c.threshold}`);
      const fill = el("div", "meter-fill"); fill.style.width = pos(c.nearest_similarity);
      const thr = el("div", "meter-thr"); thr.style.left = pos(c.threshold); thr.append(el("span", null, `threshold ${c.threshold}`));
      m.append(fill, thr);
      const ends = el("div", "meter-ends"); ends.append(el("span", null, String(LO)), el("span", null, "1"));
      wrap.append(m, ends);
      row("Cosine similarity", wrap, "recomputed by the recorder with the cache's embedding model");
    }
    row("Entries before", `${num(c.entries_before)} cached ${c.entries_before === 1 ? "answer" : "answers"}`);

    group("Routing");
    if (hit) {
      row("Route", "not consulted: the cache answers before the supervisor runs");
    } else {
      const rt = r.route;
      const handler = {
        passthrough: `provider pool: primary <code>${D.gateway.health.primary_provider}</code>, fallback <code>${D.gateway.health.fallback_provider}</code> (fallback not triggered)`,
        data_retrieval: "retrieval sub-agent (keyword retriever over a built-in corpus); no model call",
        code_execution: "code-execution sub-agent (AST arithmetic sandbox, no <code>eval</code>); no model call",
      }[rt.intent];
      row("Intent", `<code>${rt.intent}</code>, confidence ${num(rt.confidence.toFixed(2))} (${esc(rt.rationale)})`,
        rt.intent === "passthrough" ? "keyword heuristic, recomputed (the gateway runs the same one)"
          : "keyword heuristic, recomputed; matches the route stated in the answer");
      row("Handled by", handler);
    }

    group("Timing");
    const sm = r.server_metrics;
    row("Headers", `${num(ms(r.response.headers_ms))} <span class="src">client clock</span>`);
    row("First chunk", `${num(ms(firstMs(r)))} client · ${num(ms(sm.ttft_ms))} gateway TTFT`, "gateway figure from its metrics log");
    row("Stream end", `${num(ms(doneMs(r)))} client ([DONE]) · ${num(ms(sm.total_ms))} gateway total`);

    group("Size and usage");
    const n = deltas(r).length;
    row("Frames", `${num(n)} content ${n === 1 ? "chunk" : "chunks"} + final frame + <code>[DONE]</code>`);
    row("Bytes", `${num(sm.bytes.toLocaleString("en-US"))} bytes sent`, "gateway metrics log");
    const t = sm.tokens || {};
    row("Tokens", t.total_tokens != null
      ? `${num(t.prompt_tokens)} prompt + ${num(t.completion_tokens)} completion = ${num(t.total_tokens)} <span class="src">from the stream's usage block; the mock counts words</span>`
      : hit ? "none reported: a cache replay carries no usage block" : "none reported: no model ran");
    row("Cost", "not computed (no price table in the gateway yet)");

    const old = document.querySelector(".compare");
    if (old) old.remove();
    if (r.compare_to) $("chart-legend").after(compareTable(byId[r.compare_to], r));
  }

  function compareTable(miss, hit) {
    const box = el("div", "compare");
    const tbl = el("table");
    tbl.append(el("caption", null, "Same meaning, reworded"));
    const head = el("tr");
    ["", "Request 1 (miss)", "This (hit)"].forEach((h) => head.append(el("th", null, h)));
    tbl.append(head);
    const rows = [
      ["Content chunks", (r) => String(deltas(r).length)],
      ["First chunk (client)", (r) => ms(firstMs(r))],
      ["[DONE] (client)", (r) => ms(doneMs(r))],
      ["Gateway TTFT", (r) => ms(r.server_metrics.ttft_ms)],
      ["Gateway total", (r) => ms(r.server_metrics.total_ms)],
      ["Bytes", (r) => r.server_metrics.bytes.toLocaleString("en-US")],
    ];
    rows.forEach(([k, f]) => {
      const tr = el("tr");
      tr.append(el("td", null, k), el("td", null, f(miss)), el("td", null, f(hit)));
      tbl.append(tr);
    });
    box.append(tbl, el("p", null, `Prompts: “${miss.request.body.messages[0].content}” then “${hit.request.body.messages[0].content}”. Identical answer text. One recording, so treat the gap as illustrative; much of the miss time is the mock's synthetic pacing.`));
    return box;
  }

  // ---------- chart ----------
  function niceMax(x) {
    const p = Math.pow(10, Math.floor(Math.log10(x)));
    for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= x) return m * p;
    return 10 * p;
  }

  let lanes = []; // [{req, marks: [{el, t}], playhead}]
  let axisMax = 1;

  function buildChart(r) {
    const chart = $("chart");
    chart.replaceChildren();
    const list = r.compare_to ? [byId[r.compare_to], r] : [r];
    axisMax = niceMax(Math.max(...list.map(doneMs)) * 1.02);
    lanes = list.map((q) => {
      const label = el("p", "lane-label");
      const who = q === r ? (r.compare_to ? "This request" : "This request") : `Request ${q.step}`;
      label.innerHTML = `${who} <span>· cache ${q.cache.outcome} · ${plural(deltas(q).length, "chunk")}, [DONE] at ${ms(doneMs(q))}</span>`;
      const track = el("div", "track");
      const marks = q.frames.map((f) => {
        const m = el("span", "mk mk--" + (f.kind === "delta" ? "tick" : f.kind));
        m.style.left = `${(f.t_ms / axisMax) * 100}%`;
        m.title = `${f.kind === "delta" ? "chunk" : f.kind === "stop" ? "final frame" : "[DONE]"} at ${ms(f.t_ms)}`;
        track.append(m);
        return { el: m, t: f.t_ms };
      });
      const ph = el("span", "playhead");
      track.append(ph);
      chart.append(label, track);
      return { req: q, marks, ph };
    });
    const axis = el("div", "axis");
    const n = [3, 4, 5, 6].find((k) => Number.isInteger(+(axisMax / k).toFixed(6)) || (axisMax / k) % 0.5 === 0) || 5;
    for (let i = 0; i <= n; i++) {
      const s = el("span", null, String(+(i * axisMax / n).toFixed(2)));
      s.style.left = `${(i / n) * 100}%`;
      if (i === n) s.style.transform = "translateX(-100%)";
      axis.append(s);
    }
    const unit = el("span", "axis-unit", "ms since request sent (client clock)");
    axis.append(unit);
    chart.append(axis);
    chart.setAttribute("aria-label", lanes.map((l) =>
      `${l.req === r ? "This request" : "Request " + l.req.step}: ${plural(deltas(l.req).length, "content chunk")}, first at ${ms(firstMs(l.req))}, stream done at ${ms(doneMs(l.req))}`).join(". "));
    $("chart-title").textContent = r.compare_to ? "Chunk arrival: miss vs hit, same axis" : "Chunk arrival";
  }

  // ---------- replay ----------
  let current = null, raf = null, t0 = 0, base = 0, tNow = 0, chunkEls = [];
  const speed = () => +$("speed").value;
  const endT = () => Math.max(...lanes.map((l) => doneMs(l.req)));

  function buildOutput(r) {
    const out = $("out");
    out.replaceChildren();
    const ds = deltas(r);
    chunkEls = ds.map((f, i) => {
      const s = el("span", "chunk" + (ds.length === 1 ? " chunk--single" : ""), f.content);
      s.title = `chunk ${i + 1} of ${ds.length}, arrived at ${ms(f.t_ms)}`;
      return { el: s, t: f.t_ms };
    });
    out.append(el("span", "caret"));
    $("out-caption").textContent = ds.length === 1
      ? "One chunk: the whole answer arrived in a single SSE frame."
      : `${ds.length} chunks; each underline is one chunk (alternating solid and dotted). Hover for its arrival time.`;
    $("rendered").hidden = true;
  }

  function draw(t) {
    tNow = t;
    const out = $("out");
    const caret = out.querySelector(".caret");
    chunkEls.forEach((c) => { if (c.t <= t && !c.el.isConnected) out.insertBefore(c.el, caret); });
    lanes.forEach((l) => {
      l.marks.forEach((m) => m.el.classList.toggle("on", m.t <= t));
      l.ph.style.left = `${Math.min(t, axisMax) / axisMax * 100}%`;
    });
    $("clock").textContent = `t = ${ms(Math.min(t, endT()))} recorded`;
    if (t >= endT()) finish();
  }

  // A short timer loop instead of animation frames: same result on screen, and it keeps
  // running where animation frames are throttled (e.g. headless checks).
  const FRAME_MS = 16;
  function halt() { if (raf) { clearTimeout(raf); raf = null; } }

  function finish() {
    halt();
    const caret = $("out").querySelector(".caret");
    if (caret) caret.remove();
    if (isMarkdown(current)) {
      $("md").innerHTML = markdown(current.text);
      $("rendered").hidden = false;
    }
    $("status").textContent = `Replay finished: ${plural(deltas(current).length, "chunk")}, stream done at ${ms(doneMs(current))}.`;
  }

  function tick() {
    raf = setTimeout(tick, FRAME_MS);
    draw(base + (performance.now() - t0) * speed());
  }

  function play() {
    halt();
    buildOutput(current);
    buildChart(current);
    $("status").textContent = "";
    if (reduceMotion) { draw(Infinity); return; }
    base = 0; t0 = performance.now();
    draw(0);
    raf = setTimeout(tick, FRAME_MS);
  }

  function instant() {
    halt();
    draw(Infinity);
  }

  function select(i, focusStage) {
    current = REQS[i];
    document.querySelectorAll(".pick").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.i === i)));
    $("stage-title").textContent = `${current.step}. ${current.title}`;
    $("stage-meta").textContent = `${plural(deltas(current).length, "content chunk")} · first at ${ms(firstMs(current))} · [DONE] at ${ms(doneMs(current))} · HTTP ${current.response.status} · client clock`;
    $("stage-note").textContent = current.note;
    $("req").textContent = JSON.stringify(current.request.body, null, 2);
    $("headers").textContent = Object.entries(current.response.headers).map(([k, v]) => `${k}: ${v}`).join("\n");
    $("frames").textContent = current.frames.map((f) => `+${f.t_ms.toFixed(2).padStart(7)} ms  ${f.raw}`).join("\n\n");
    facts(current);
    if (history.replaceState) history.replaceState(null, "", "#" + current.id);
    play();
    if (focusStage && window.innerWidth <= 860) $("stage-title").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
  }

  $("btn-replay").addEventListener("click", play);
  $("btn-instant").addEventListener("click", instant);
  $("speed").addEventListener("change", () => { if (raf) { base = tNow; t0 = performance.now(); } });
  if (reduceMotion) {
    $("speed").disabled = true;
    $("btn-replay").textContent = "Reset";
    $("btn-instant").disabled = true;
    $("speed").closest("label").title = "Animation is off because your system asks for reduced motion.";
  }

  fillHonesty();
  fillAbout();
  buildPicker();
  const fromHash = REQS.findIndex((r) => "#" + r.id === location.hash);
  select(fromHash >= 0 ? fromHash : 0, false);
})();
