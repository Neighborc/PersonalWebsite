// MedQA question browser. Data: medqa-data.js (window.MEDQA_DEMO), generated from the saved eval records.
(function () {
  "use strict";
  const D = window.MEDQA_DEMO;
  if (!D) return;
  const ITEMS = D.items;
  const L = ["A", "B", "C", "D"];
  const PAGE = 150;
  const MODELS = [["base", "Base"], ["tuned", "Fine-tuned"]];

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const pct = (x, dp = 1) => (100 * x).toFixed(dp) + "%";
  const probText = (p) => (p > 0 && p < 0.001 ? "<0.1%" : pct(p));
  const isRight = (it, m) => it[m][0] === it.gold;
  const transition = (it) => {
    const b = isRight(it, "base"), t = isRight(it, "tuned");
    return b && t ? "both_right" : !b && t ? "fixed" : b && !t ? "broke" : "both_wrong";
  };
  ITEMS.forEach((it) => {
    it.tr = transition(it);
    it.hay = (it.q + " " + it.o.join(" ")).toLowerCase();
  });

  const FILTERS = [
    ["all", "All", () => true],
    ["fixed", "Fixed by fine-tuning", (it) => it.tr === "fixed"],
    ["broke", "Broken by fine-tuning", (it) => it.tr === "broke"],
    ["both_wrong", "Both wrong", (it) => it.tr === "both_wrong"],
    ["both_right", "Both right", (it) => it.tr === "both_right"],
  ];
  const TR_LABEL = {
    fixed: "Fixed: base ✗ → fine-tuned ✓",
    broke: "Broken: base ✓ → fine-tuned ✗",
    both_wrong: "Both wrong: ✗ / ✗",
    both_right: "Both right: ✓ / ✓",
  };

  let filter = "all", query = "", visible = [], shownCount = PAGE, currentId = null;

  // ---------- headline (all numbers from the data file) ----------
  function headline() {
    const a = D.accuracy, t = D.transitions, ci = D.delta_ci95;
    const delta = 100 * (a.tuned - a.base);
    const h = $("qb-headline");
    h.append(
      "All ", el("strong", null, D.n.toLocaleString("en-US")), " test questions: accuracy ",
      el("strong", null, pct(a.base, 2)), " (base) → ", el("strong", null, pct(a.tuned, 2)), " (fine-tuned), ",
      el("strong", null, `+${delta.toFixed(2)} pts`),
      ` (95% CI +${(100 * ci[0]).toFixed(2)} to +${(100 * ci[1]).toFixed(2)}, paired bootstrap). The fine-tune fixed ${t.fixed} questions and broke ${t.broke}; ` +
      `an exact McNemar test on those ${t.fixed + t.broke} discordant questions gives p = ${mcnemarText(D.mcnemar_exact_p)}.`
    );
  }
  function mcnemarText(p) {
    const [m, e] = p.toExponential(1).split("e");
    const sup = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
    return `${m}×10${String(+e).split("").map((c) => sup[c]).join("")}`;
  }

  // ---------- filters ----------
  function buildFilters() {
    const box = $("qb-filters");
    FILTERS.forEach(([key, label, fn]) => {
      const b = el("button", "qb-filter");
      b.type = "button";
      b.dataset.key = key;
      b.setAttribute("aria-pressed", String(key === filter));
      const n = ITEMS.filter(fn).length;
      b.append(el("span", null, label), el("span", "qb-filter-n", n.toLocaleString("en-US")));
      b.setAttribute("aria-label", `${label}: ${n} questions`);
      b.addEventListener("click", () => {
        filter = key;
        box.querySelectorAll(".qb-filter").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.key === key)));
        applyFilter(true);
      });
      box.append(b);
    });
  }

  function matches(it) {
    if (!query) return true;
    const m = query.match(/^#?(\d+)$/);
    if (m && it.id === +m[1]) return true;
    return it.hay.includes(query);
  }

  function applyFilter(selectFirst) {
    const fn = FILTERS.find((f) => f[0] === filter)[2];
    visible = ITEMS.filter((it) => fn(it) && matches(it));
    shownCount = PAGE;
    if (selectFirst || !visible.some((it) => it.id === currentId)) {
      if (visible.length) select(visible[0].id, false); else showEmpty();
    }
    renderList();
  }

  // ---------- list ----------
  function renderList() {
    const list = $("qb-list");
    list.replaceChildren();
    const n = visible.length;
    const fLabel = FILTERS.find((f) => f[0] === filter)[1];
    $("qb-count").textContent = `${n.toLocaleString("en-US")} question${n === 1 ? "" : "s"} · ${fLabel}${query ? ` · matching “${query}”` : ""}`;
    visible.slice(0, shownCount).forEach((it) => {
      const b = el("button", "qb-item");
      b.type = "button";
      b.dataset.id = it.id;
      b.setAttribute("aria-pressed", String(it.id === currentId));
      const top = el("span", "qb-item-top");
      top.append(el("span", "qb-item-id", `#${it.id}`), el("span", "qb-item-marks", marks(it)));
      b.append(top, el("span", "qb-item-text", it.q.length > 110 ? it.q.slice(0, 110) + "…" : it.q));
      b.setAttribute("aria-label", `Question ${it.id}. ${TR_LABEL[it.tr]}. ${it.q.slice(0, 80)}`);
      b.addEventListener("click", () => select(it.id, true));
      list.append(b);
    });
    const more = $("qb-more");
    const left = n - shownCount;
    more.hidden = left <= 0;
    more.textContent = `Show ${Math.min(left, PAGE)} more (${left} hidden)`;
  }

  function marks(it) {
    return `base ${isRight(it, "base") ? "✓" : "✗"} · tuned ${isRight(it, "tuned") ? "✓" : "✗"}`;
  }

  // ---------- detail ----------
  function showEmpty() {
    currentId = null;
    $("qb-title").textContent = "No questions match";
    $("qb-meta").textContent = "Try another filter or search term.";
    $("qb-stem").textContent = "";
    $("qb-options").replaceChildren();
    $("qb-verdict").replaceChildren();
    $("qb-prev").disabled = $("qb-next").disabled = true;
  }

  function select(id, focusDetail) {
    const it = ITEMS[id];
    currentId = id;
    document.querySelectorAll(".qb-item").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.id === id)));
    $("qb-title").textContent = `Question #${id}`;
    $("qb-meta").textContent = `${stepLabel(it.step)} · ${TR_LABEL[it.tr]}`;
    $("qb-stem").textContent = it.q;

    const ol = $("qb-options");
    ol.replaceChildren();
    it.o.forEach((text, k) => {
      const li = el("li", "qb-opt" + (k === it.gold ? " qb-opt--gold" : ""));
      const head = el("div", "qb-opt-head");
      head.append(el("span", "qb-opt-letter", L[k]), el("span", "qb-opt-text", text));
      if (k === it.gold) head.append(el("span", "qb-gold-tag", "✓ Correct answer"));
      li.append(head);
      const bars = el("div", "qb-bars");
      MODELS.forEach(([m, label]) => {
        const p = it[m][1][k];
        const picked = it[m][0] === k;
        const row = el("div", `qb-bar-row qb-bar-row--${m}${picked ? " is-pick" : ""}`);
        row.append(el("span", "qb-bar-label", label));
        const track = el("span", "qb-bar-track");
        const fill = el("span", "qb-bar-fill");
        fill.style.width = (100 * p).toFixed(2) + "%";
        track.append(fill);
        // If rounding to 0.1% makes the pick look tied with another option, show 2 decimals.
        const pickP = it[m][1][it[m][0]];
        const tied = picked
          ? it[m][1].some((q, j) => j !== k && probText(q) === probText(p))
          : probText(p) === probText(pickP);
        const txt = tied ? pct(p, 2) : probText(p);
        row.append(track, el("span", "qb-bar-val", txt + (picked ? " · pick" : "")));
        row.setAttribute("aria-label", `${label}: ${txt}${picked ? ", its prediction" : ""}`);
        bars.append(row);
      });
      li.append(bars);
      ol.append(li);
    });

    const dl = $("qb-verdict");
    dl.replaceChildren();
    MODELS.forEach(([m, label]) => {
      const [pred, probs] = it[m];
      const ok = pred === it.gold;
      dl.append(el("dt", null, label));
      const dd = el("dd");
      dd.append(
        document.createTextNode(`answered ${L[pred]} with ${probText(probs[pred])} confidence `),
        el("span", "badge " + (ok ? "badge--ok" : "badge--bad"), ok ? "✓ Correct" : "✗ Incorrect")
      );
      const rival = probs.findIndex((q, j) => j !== pred && q === probs[pred]);
      if (rival >= 0) {
        dd.append(el("span", "qb-tie-note",
          `Effectively a tie: ${L[pred]} and ${L[rival]} are equal to 4 decimals. The pick comes from the unrounded scores ` +
          `(on an exact tie, the first letter), so this item's ✓/✗ is close to a coin flip.`));
      }
      dl.append(dd);
    });
    dl.append(el("dt", null, "Gold"), el("dd", null, `${L[it.gold]}. ${it.o[it.gold]}`));

    const idx = visible.findIndex((x) => x.id === id);
    $("qb-prev").disabled = idx <= 0;
    $("qb-next").disabled = idx < 0 || idx >= visible.length - 1;
    try { history.replaceState(null, "", `#q${id}`); } catch (e) { /* e.g. sandboxed file:// */ }
    if (focusDetail && window.matchMedia("(max-width: 860px)").matches) {
      $("qb-detail").focus({ preventScroll: true });
      $("qb-detail").scrollIntoView({ block: "start" });
    }
  }

  function stepLabel(s) {
    if (s === "step1") return "USMLE Step 1";
    if (s === "step2&3") return "USMLE Step 2/3";
    return s ? `USMLE ${s}` : "USMLE";
  }

  function move(delta) {
    const idx = visible.findIndex((x) => x.id === currentId);
    const next = visible[idx + delta];
    if (!next) return;
    if (idx + delta >= shownCount) { shownCount += PAGE; renderList(); }
    select(next.id, false);
    const b = document.querySelector(`.qb-item[data-id="${next.id}"]`);
    if (b) b.scrollIntoView({ block: "nearest" });
  }

  // ---------- calibration ----------
  function calib() {
    const t = +$("calib-t").value;
    $("calib-t-out").textContent = pct(t, 0);
    const body = $("calib-body");
    body.replaceChildren();
    MODELS.forEach(([m, label]) => {
      const sel = ITEMS.filter((it) => it[m][1][it[m][0]] >= t);
      const n = sel.length;
      const tr = el("tr");
      tr.append(el("th", null, label));
      tr.lastChild.scope = "row";
      tr.append(el("td", null, `${n.toLocaleString("en-US")} (${pct(n / D.n, 0)})`));
      if (n) {
        const conf = sel.reduce((s, it) => s + it[m][1][it[m][0]], 0) / n;
        const right = sel.filter((it) => isRight(it, m)).length;
        const acc = right / n;
        const gap = 100 * (acc - conf);
        tr.append(el("td", null, pct(conf)), el("td", null, `${pct(acc)} (${right}/${n})`),
          el("td", null, `${gap >= 0 ? "+" : "−"}${Math.abs(gap).toFixed(1)} pts`));
      } else {
        tr.append(el("td", null, "–"), el("td", null, "–"), el("td", null, "–"));
      }
      body.append(tr);
    });
  }

  function calibNote() {
    const e = D.ece_10bin;
    $("calib-note").textContent =
      `Over all ${D.n.toLocaleString("en-US")} questions, expected calibration error (10 bins) is ${e.base.toFixed(3)} for the base model and ${e.tuned.toFixed(3)} after fine-tuning. ` +
      `Read that fairly: one temperature parameter fitted on held-out items brings the base model to ${D.ece_base_temperature_scaled.toFixed(3)}, so the fine-tune's real advantage is being calibrated without a post-hoc step; that simple fix gets the base model about as far. Temperature never changes a prediction, so it doesn't touch the accuracy gain.`;
  }

  // ---------- wire up ----------
  headline();
  buildFilters();
  let searchTimer = null;
  $("qb-search").addEventListener("input", (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { query = e.target.value.trim().toLowerCase(); applyFilter(false); }, 150);
  });
  $("qb-more").addEventListener("click", () => {
    const first = shownCount;
    shownCount += PAGE;
    renderList();
    const b = $("qb-list").children[first];
    if (b) b.focus();
  });
  $("qb-prev").addEventListener("click", () => move(-1));
  $("qb-next").addEventListener("click", () => move(1));
  $("calib-t").addEventListener("input", calib);

  const m = location.hash.match(/^#q(\d+)$/);
  const startId = m && ITEMS[+m[1]] ? +m[1] : null;
  applyFilter(true);
  if (startId != null) {
    const idx = visible.findIndex((x) => x.id === startId);
    while (idx >= shownCount) shownCount += PAGE;
    renderList();
    select(startId, false);
  }
  calib();
  calibNote();
  (function tieNote() {
    const isTie = (pr) => { const s = [...pr].sort((a, b) => b - a); return s[0] === s[1]; };
    const nb = ITEMS.filter((it) => isTie(it.base[1])).length, nt = ITEMS.filter((it) => isTie(it.tuned[1])).length;
    const li = $("tie-note");
    li.append(el("strong", null, "Near-ties: "),
      `in ${nb} base and ${nt} fine-tuned answers the top two letters are equal to 4 decimals, so the prediction rests on a difference under 0.01 percentage points. They are counted as scored, as in the reported results; the page flags them.`);
  })();
})();
