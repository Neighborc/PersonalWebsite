// Agent run replay. Data: runs.js (window.REPLAY_RUNS), generated from real run logs.
(function () {
  "use strict";
  const RUNS = window.REPLAY_RUNS || [];
  const GROUP = (r) => (r.expect_decline ? 1 : 0);
  const STEP_MS = 850;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const fmtInput = (o) => {
    const keys = Object.keys(o || {});
    if (!keys.length) return "(no arguments)";
    return keys.map((k) => `${k}=${JSON.stringify(o[k])}`).join(", ");
  };
  const fmtValue = (v) => (Array.isArray(v) ? v.join(", ") : typeof v === "number" ? String(+v.toPrecision(6)) : String(v));

  let current = null, steps = [], shown = 0, timer = null;

  function outcomeInfo(r) {
    switch (r.outcome) {
      case "correct": return ["Correct", true];
      case "correct_decline": return ["Correct decline", true];
      case "answered_unanswerable": return ["Should have declined", false];
      case "wrong_decline": return ["Declined an answerable question", false];
      case "incorrect": return ["Incorrect", false];
      default: return ["No answer", false];
    }
  }

  function buildPicker() {
    RUNS.forEach((r, i) => {
      const b = el("button", "pick");
      b.type = "button";
      b.dataset.i = i;
      b.setAttribute("aria-pressed", "false");
      const [label, ok] = outcomeInfo(r);
      const mark = el("span", "pick-mark " + (ok ? "pick-mark--ok" : "pick-mark--bad"), ok ? "✓" : "✗");
      mark.title = label;
      mark.setAttribute("aria-label", label);
      b.append(mark, document.createTextNode(r.title));
      b.append(el("span", "pick-model", `${r.model} · effort ${r.effort}`));
      b.addEventListener("click", () => select(i, true));
      document.querySelector(`.picker-list[data-group="${GROUP(r)}"]`).append(b);
    });
  }

  function makeSteps(r) {
    const out = [];
    const q = el("li", "step step--question");
    q.append(el("p", "step-label", "Question"), el("div", "step-body", r.question));
    out.push(q);

    r.tool_calls.forEach((t, i) => {
      const li = el("li", "step step--tool");
      li.dataset.tool = i;
      li.append(el("p", "step-label", `Tool call ${i + 1} of ${r.tool_calls.length}`));
      const line = el("div", "tool-input");
      line.append(el("span", "tool-name", t.name), document.createTextNode(`(${fmtInput(t.input)})`));
      li.append(line);
      if (t.is_error) li.append(el("p", "tool-error", "The tool returned an error; the agent recovered."));
      const det = el("details");
      det.append(el("summary", null, t.truncated ? "Tool output (cut for display)" : "Tool output"), el("pre", null, t.output));
      li.append(det);
      out.push(li);
    });

    const rep = el("li", "step step--reply");
    rep.append(el("p", "step-label", "Reply"));
    const body = el("div", "reply");
    body.innerHTML = r.reply_html; // generated from the logged reply by the export script
    body.querySelectorAll(".num").forEach((n) => decorateNumber(n, r));
    rep.append(body);
    out.push(rep);

    const v = el("li", "step step--verdict");
    v.append(el("p", "step-label", "Structured answer and score"));
    const dl = el("dl", "verdict");
    const add = (k, node) => { dl.append(el("dt", null, k)); const dd = el("dd"); dd.append(node); dl.append(dd); };
    const a = r.answer || {};
    add("Answer", a.declined ? el("span", null, "Declined: " + (a.reason || "")) : el("code", null, fmtValue(a.value)));
    add("Expected", el("span", null, r.expect_decline ? "Decline: the tools can't answer this"
      : `${fmtValue(r.reference)}${r.unit ? " (" + r.unit + ")" : ""}`));
    const [label, ok] = outcomeInfo(r);
    add("Score", el("span", "badge " + (ok ? "badge--ok" : "badge--bad"), label));
    const gc = r.grounding_counts || {};
    const parts = [["traced", "traced"], ["derivable", "derivable"], ["chance", "could be chance"], ["unexplained", "unexplained"]]
      .filter(([k]) => gc[k]).map(([k, lab]) => `${gc[k]} ${lab}`);
    add("Numbers", el("span", null, parts.join(" · ") || "none checked"));
    v.append(dl);
    out.push(v);
    return out;
  }

  function decorateNumber(n, r) {
    const cls = [...n.classList].find((c) => c.startsWith("num--")).slice(5);
    if (cls === "skipped") return;
    const src = n.dataset.src;
    let tip = {
      traced: src === "question" ? "Traced: stated in the question" :
        src != null ? `Traced: from tool call ${+src + 1} (${r.tool_calls[+src].name})` : "Traced",
      derivable: "Derivable: one arithmetic step from tool values, not itself returned by a tool",
      chance: "Could be chance: one step from tool values, but random numbers often match too",
      unexplained: "Unexplained: no tool value or one-step combination matches",
    }[cls];
    n.title = tip;
    n.tabIndex = 0;
    n.setAttribute("aria-label", `${n.textContent}, ${tip}`);
    if (src != null && src !== "question") {
      const on = () => document.querySelectorAll(`.step--tool[data-tool="${src}"]`).forEach((s) => s.classList.add("is-source"));
      const off = () => document.querySelectorAll(".step--tool.is-source").forEach((s) => s.classList.remove("is-source"));
      n.addEventListener("mouseenter", on); n.addEventListener("focus", on);
      n.addEventListener("mouseleave", off); n.addEventListener("blur", off);
    }
  }

  function render() {
    const tl = $("timeline");
    while (tl.children.length < shown) tl.append(steps[tl.children.length]);
    const done = shown >= steps.length;
    $("btn-step").disabled = done;
    $("btn-all").disabled = done;
  }

  function stop() { if (timer) { clearInterval(timer); timer = null; } }

  function play() {
    stop();
    $("timeline").replaceChildren();
    steps = makeSteps(current);
    if (reduceMotion) { shown = steps.length; render(); return; }
    shown = 1; render();
    timer = setInterval(() => { shown++; render(); if (shown >= steps.length) stop(); }, STEP_MS);
  }

  function select(i, focusStage) {
    current = RUNS[i];
    document.querySelectorAll(".pick").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.i === i)));
    $("stage-title").textContent = current.title;
    const calls = current.tool_calls.length;
    $("stage-meta").textContent = `${current.model}, effort ${current.effort} · ${calls} tool call${calls === 1 ? "" : "s"} · ` +
      `${current.duration_s} s · run ${current.repeat + 1} of 5 · set: ${current.tag}`;
    $("stage-note").textContent = current.note;
    if (history.replaceState) history.replaceState(null, "", "#" + encodeURIComponent(current.id));
    play();
    if (focusStage && window.innerWidth <= 860) $("stage-title").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
  }

  $("btn-replay").addEventListener("click", play);
  $("btn-step").addEventListener("click", () => { stop(); shown++; render(); });
  $("btn-all").addEventListener("click", () => { stop(); shown = steps.length; render(); });

  buildPicker();
  const fromHash = RUNS.findIndex((r) => "#" + encodeURIComponent(r.id) === location.hash);
  select(fromHash >= 0 ? fromHash : 0, false);
})();
