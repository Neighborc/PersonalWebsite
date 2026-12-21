// Browser port of the neural-spike-dsp detectors and scorer
// (src/spikedsp/detect/detectors.py and detect/metrics.py). Every step follows the
// Python line by line, including NumPy's summation order where it affects the threshold,
// so detections match the Python reference exactly (checked on load; see explorer.js).
(function (root) {
  "use strict";

  // base64 little-endian int16 -> Float64Array, x = q * scale (as the export script does)
  function decode(b64, scale) {
    const bin = atob(b64);
    const n = bin.length >> 1;
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
      if (v >= 32768) v -= 65536;
      out[i] = v * scale;
    }
    return out;
  }

  // np.median: sort, middle value or mean of the two middle values
  function median(a) {
    const s = Float64Array.from(a).sort();
    const n = s.length, h = n >> 1;
    return n % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
  }

  // NumPy's pairwise summation for float64 add.reduce (loops_utils.h.src)
  function pairwiseSum(a, lo, n) {
    if (n < 8) {
      let res = 0;
      for (let i = 0; i < n; i++) res += a[lo + i];
      return res;
    } else if (n <= 128) {
      const r = [a[lo], a[lo + 1], a[lo + 2], a[lo + 3], a[lo + 4], a[lo + 5], a[lo + 6], a[lo + 7]];
      let i;
      for (i = 8; i < n - (n % 8); i += 8) for (let j = 0; j < 8; j++) r[j] += a[lo + i + j];
      let res = ((r[0] + r[1]) + (r[2] + r[3])) + ((r[4] + r[5]) + (r[6] + r[7]));
      for (; i < n; i++) res += a[lo + i];
      return res;
    }
    let n2 = Math.trunc(n / 2);
    n2 -= n2 % 8;
    return pairwiseSum(a, lo, n2) + pairwiseSum(a, lo + n2, n - n2);
  }
  const mean = (a) => pairwiseSum(a, 0, a.length) / a.length;

  // np.hanning(M) = 0.5 + 0.5*cos(pi*n/(M-1)), n = 1-M, 3-M, ..., M-1
  function hanning(M) {
    if (M === 1) return [1];
    const w = [];
    for (let n = 1 - M; n < M; n += 2) w.push(0.5 + 0.5 * Math.cos(Math.PI * n / (M - 1)));
    return w;
  }

  // np.convolve(x, k, mode="same")
  function convolveSame(x, k) {
    const n = x.length, m = k.length, off = m >> 1;
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = 0; j < m; j++) {
        const t = i - off + j;
        if (t >= 0 && t < n) s += x[t] * k[m - 1 - j];
      }
      out[i] = s;
    }
    return out;
  }

  // _events_from_score: peak of each supra-threshold run, kept if >= refractory after the last
  function eventsFromScore(score, thr, refractory) {
    const ev = [];
    const n = score.length;
    let last = -refractory, i = 0;
    while (i < n) {
      if (score[i] > thr) {
        let best = i, bv = score[i], j = i + 1;
        while (j < n && score[j] > thr) { if (score[j] > bv) { bv = score[j]; best = j; } j++; }
        if (best - last >= refractory) { ev.push(best); last = best; }
        i = j;
      } else i++;
    }
    return ev;
  }

  const samples = (ms, fs) => Math.trunc(ms * 1e-3 * fs); // int(ms * 1e-3 * fs)

  // Score signals do not depend on the threshold multiplier, so each detector is built
  // once per recording and returns {score, thr(p)}.

  // Threshold detector: |x| > k * median(|x|) / 0.6745 (evaluated left to right, as in Python)
  function makeThreshold(x) {
    const score = new Float64Array(x.length);
    for (let i = 0; i < x.length; i++) score[i] = Math.abs(x[i]);
    const med = median(score);
    return { score, thr: (k) => k * med / 0.6745 };
  }

  // NEO: psi = x[n]^2 - x[n-1]x[n+1], Hann-smoothed over smooth_ms, threshold c * mean(psi)
  function makeNeo(x, fs, smoothMs) {
    const n = x.length;
    let psi = new Float64Array(n);
    for (let i = 1; i < n - 1; i++) psi[i] = x[i] ** 2 - x[i - 1] * x[i + 1];
    const w = Math.max(1, samples(smoothMs, fs));
    if (w > 1) {
      const k = hanning(w);
      let sum = 0;
      for (const v of k) sum += v; // kernel.sum() for M < 8 is a plain left-to-right sum
      psi = convolveSame(psi, k.map((v) => v / sum));
    }
    const mu = mean(psi);
    return { score: psi, thr: (c) => c * mu };
  }

  function detect(det, p, refractoryMs, fs) {
    const thr = det.thr(p);
    return { thr, events: eventsFromScore(det.score, thr, samples(refractoryMs, fs)) };
  }

  // match_events: greedy nearest unmatched true spike within tol, detections in time order.
  // Also returns which detections hit and which true spikes were matched (for the markers).
  function match(detected, truth, tol) {
    const d = Array.from(detected).sort((a, b) => a - b);
    const t = truth;
    const matched = new Uint8Array(t.length);
    const hit = new Uint8Array(d.length);
    let tp = 0, j = 0;
    for (let i = 0; i < d.length; i++) {
      const x = d[i];
      while (j < t.length && t[j] < x - tol) j++;
      let best = -1, bestDist = tol + 1;
      for (let k = j; k < t.length && t[k] <= x + tol; k++) {
        if (!matched[k] && Math.abs(t[k] - x) < bestDist) { best = k; bestDist = Math.abs(t[k] - x); }
      }
      if (best >= 0) { matched[best] = 1; hit[i] = 1; tp++; }
    }
    const fp = d.length - tp, fn = t.length - tp;
    const precision = tp + fp ? tp / (tp + fp) : 0;
    const recall = tp + fn ? tp / (tp + fn) : 0;
    const f1 = precision + recall ? 2 * precision * recall / (precision + recall) : 0;
    return { tp, fp, fn, precision, recall, f1, detected: d, hit, matched };
  }

  root.SpikeDSP = { decode, median, mean, hanning, convolveSame, eventsFromScore, makeThreshold, makeNeo,
    detect, match, samples };
})(typeof window !== "undefined" ? window : globalThis);
