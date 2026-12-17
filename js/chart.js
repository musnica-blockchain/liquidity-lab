import { TOTAL_TICKS, TPS } from './engine.js';

function css(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function createChart(canvas) {
  const ctx = canvas.getContext('2d');
  let w = 0;
  let h = 0;
  let lo = 0.6;
  let hi = 1.1;
  let last = null;
  let colors = null;

  function size() {
    const r = canvas.getBoundingClientRect();
    const zoom = canvas.offsetWidth ? r.width / canvas.offsetWidth : 1;
    const dpr = Math.min(2, window.devicePixelRatio || 1) * zoom;
    w = Math.max(200, r.width / zoom);
    h = Math.max(140, r.height / zoom);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    colors = {
      ink: css('--ink'),
      soft: css('--ink-soft'),
      line: css('--line'),
      coin: css('--coin'),
      cash: css('--cash'),
      loss: css('--loss'),
      panel: css('--panel')
    };
    if (last) draw(last.s, last.final);
  }

  new ResizeObserver(size).observe(canvas);

  function reset() {
    lo = 0.6;
    hi = 1.1;
  }

  function draw(s, final = false) {
    last = { s, final };
    if (!colors) size();
    const p0 = s.p0;
    const rel = s.history.map(p => p / p0);
    let mn = Infinity;
    let mx = 0;
    for (const v of rel) {
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    lo = Math.min(lo, Math.max(0, mn - 0.08));
    hi = Math.max(hi, mx + 0.05);
    const padL = 44;
    const padR = 14;
    const padT = 14;
    const padB = 24;
    const X = t => padL + ((w - padL - padR) * t) / TOTAL_TICKS;
    const Y = v => padT + ((h - padT - padB) * (hi - v)) / (hi - lo);
    ctx.clearRect(0, 0, w, h);
    ctx.font = '500 11px "Bricolage Grotesque", system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const span = hi - lo;
    const stepV = span > 1.2 ? 0.5 : span > 0.6 ? 0.25 : 0.1;
    ctx.strokeStyle = colors.line;
    ctx.fillStyle = colors.soft;
    ctx.lineWidth = 1;
    for (let v = Math.ceil(lo / stepV) * stepV; v <= hi + 1e-9; v += stepV) {
      const y = Math.round(Y(v)) + 0.5;
      ctx.setLineDash(Math.abs(v - 1) < 1e-9 ? [] : [3, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(v * 100)}%`, padL - 8, y);
    }
    ctx.setLineDash([]);
    ctx.textAlign = 'center';
    for (let sec = 0; sec <= TOTAL_TICKS / TPS; sec += 10) {
      const x = X(sec * TPS);
      ctx.fillText(`0:${String(sec).padStart(2, '0')}`.replace('0:60', '1:00'), x, h - 10);
    }
    if (rel.length > 1) {
      ctx.beginPath();
      ctx.moveTo(X(0), Y(rel[0]));
      for (let i = 1; i < rel.length; i++) ctx.lineTo(X(i), Y(rel[i]));
      ctx.lineTo(X(rel.length - 1), h - padB);
      ctx.lineTo(X(0), h - padB);
      ctx.closePath();
      ctx.fillStyle = colors.ink + '10';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(X(0), Y(rel[0]));
      for (let i = 1; i < rel.length; i++) ctx.lineTo(X(i), Y(rel[i]));
      ctx.strokeStyle = colors.ink;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    for (const m of s.marks) {
      const x = X(m.t);
      const y = Y(m.p / p0);
      if (m.kind === 'you' || m.kind === 'dump') {
        ctx.beginPath();
        ctx.arc(x, y, m.kind === 'dump' ? 7 : 5.5, 0, Math.PI * 2);
        ctx.fillStyle = m.kind === 'dump' ? colors.loss : colors.coin;
        ctx.fill();
        ctx.strokeStyle = colors.ink;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        if (m.kind === 'you' && m.impact >= 0.03) {
          ctx.fillStyle = colors.ink;
          ctx.textAlign = 'center';
          const below = y + 16 < h - padB - 4;
          ctx.fillText(`−${Math.round(m.impact * 100)}%`, Math.max(padL + 16, x), below ? y + 16 : y - 16);
        }
      } else if (m.kind === 'panic' || m.kind === 'whale') {
        const up = m.kind === 'whale';
        ctx.beginPath();
        ctx.moveTo(x - 5, y + (up ? 8 : -8));
        ctx.lineTo(x + 5, y + (up ? 8 : -8));
        ctx.lineTo(x, y + (up ? 1 : -1));
        ctx.closePath();
        ctx.fillStyle = up ? colors.cash : colors.loss;
        ctx.fill();
      } else if (m.kind === 'fail') {
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.strokeStyle = colors.soft;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x - 3, y - 3);
        ctx.lineTo(x + 3, y + 3);
        ctx.moveTo(x + 3, y - 3);
        ctx.lineTo(x - 3, y + 3);
        ctx.stroke();
      } else if (m.kind === 'bot') {
        ctx.beginPath();
        ctx.arc(x + 8, y - 8, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = colors.loss;
        ctx.fill();
      }
    }
    if (!final && rel.length) {
      const x = X(rel.length - 1);
      const y = Y(rel[rel.length - 1]);
      ctx.setLineDash([2, 3]);
      ctx.strokeStyle = colors.soft;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fillStyle = colors.ink;
      ctx.fill();
    }
  }

  return { draw, reset, size };
}
