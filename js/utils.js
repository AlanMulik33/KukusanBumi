export const $ = (id) => document.getElementById(id);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export const money = (n) => 'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID');
export const num   = (n) => (Number(n) || 0).toLocaleString('id-ID');
export const esc   = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
}[c]));
export const setText = (id, v) => { const el = $(id); if (el) el.textContent = v; };

export function localDay(v) {
  if (!v) return '';
  const raw = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return raw.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
export function isoToday() { return localDay(new Date()); }
export function addDays(iso, days) {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return localDay(d);
}

export function readRange() {
  const p = $('period').value;
  let start, end;
  if (p === 'custom') {
    start = $('startDate').value || isoToday();
    end = $('endDate').value || start;
    if (start > end) [start, end] = [end, start];
  } else if (p === 'specific') {
    start = end = $('anchorDate').value || isoToday();
  } else {
    const anchor = $('anchorDate').value || isoToday();
    const d = new Date(anchor + 'T12:00:00');
    start = new Date(d); end = new Date(d);
    if (p === 'week') start.setDate(d.getDate() - 6);
    else if (p === 'month') { start = new Date(d.getFullYear(), d.getMonth(), 1); end = new Date(d.getFullYear(), d.getMonth()+1, 0); }
    else if (p === 'year') { start = new Date(d.getFullYear(), 0, 1); end = new Date(d.getFullYear(), 11, 31); }
    start = localDay(start); end = localDay(end);
  }
  return { start, end };
}

export function previousRange({ start, end }) {
  const a = new Date(start + 'T12:00:00');
  const b = new Date(end + 'T12:00:00');
  const span = Math.round((b - a) / 86400000) + 1;
  const pe = new Date(a); pe.setDate(pe.getDate() - 1);
  const ps = new Date(pe); ps.setDate(ps.getDate() - span + 1);
  return { start: localDay(ps), end: localDay(pe) };
}

export function syncDateControls() {
  const custom = $('period').value === 'custom';
  $('anchorWrap').hidden = custom;
  $('startWrap').hidden = !custom;
  $('endWrap').hidden = !custom;
  if (custom) {
    const now = new Date();
    if (!$('startDate').value) $('startDate').value = localDay(new Date(now.getFullYear(), now.getMonth(), 1));
    if (!$('endDate').value) $('endDate').value = localDay(now);
  }
}

export function debounce(fn, ms = 200) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

export function toast(message, kind = 'info') {
  const el = $('toast');
  if (!el) return;
  el.textContent = message;
  el.className = 'toast' + (kind === 'error' ? ' is-error' : kind === 'ok' ? ' is-ok' : '');
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 3200);
}

export function compactAxis(v, isMoney) {
  const n = Number(v) || 0;
  if (!isMoney) return num(Math.round(n));
  const a = Math.abs(n);
  if (a >= 1_000_000) return 'Rp' + (n/1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt';
  if (a >= 1_000) return 'Rp' + (n/1_000).toLocaleString('id-ID', { maximumFractionDigits: 0 }) + ' rb';
  return 'Rp' + num(Math.round(n));
}