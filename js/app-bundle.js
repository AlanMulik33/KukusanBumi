// ============================================================================
// KukusanBumi · Analytics — BUNDLE
// Digabung dari js/util.js + js/data.js + js/render.js + js/session-report.js + js/app.js
// Untuk mengedit: edit file modul asli, lalu re-generate bundle ini.
// ============================================================================
(function () {
'use strict';

// ============================================================================
// util.js
// ============================================================================
const $ = (id) => document.getElementById(id);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const money = (n) => 'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID');
const num = (n) => (Number(n) || 0).toLocaleString('id-ID');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
}[c]));

function localDay(v) {
  if (!v) return '';
  const raw = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return raw.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function isoToday() { return localDay(new Date()); }
function addDays(iso, days) {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return localDay(d);
}

function readRange() {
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

function previousRange({ start, end }) {
  const a = new Date(start + 'T12:00:00');
  const b = new Date(end + 'T12:00:00');
  const span = Math.round((b - a) / 86400000) + 1;
  const pe = new Date(a); pe.setDate(pe.getDate() - 1);
  const ps = new Date(pe); ps.setDate(ps.getDate() - span + 1);
  return { start: localDay(ps), end: localDay(pe) };
}

function syncDateControls() {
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

function debounce(fn, ms = 200) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

function toast(message, kind = 'info') {
  const el = $('toast');
  if (!el) return;
  el.textContent = message;
  el.className = 'toast' + (kind === 'error' ? ' is-error' : kind === 'ok' ? ' is-ok' : '');
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 3200);
}

function compactAxis(v, isMoney) {
  const n = Number(v) || 0;
  if (!isMoney) return num(Math.round(n));
  const a = Math.abs(n);
  if (a >= 1_000_000) return 'Rp' + (n/1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt';
  if (a >= 1_000) return 'Rp' + (n/1_000).toLocaleString('id-ID', { maximumFractionDigits: 0 }) + ' rb';
  return 'Rp' + num(Math.round(n));
}

// ============================================================================
// data.js
// ============================================================================
const SUPABASE_URL = 'https://vhfuwqfqbcbqeksjruzu.supabase.co';
const SUPABASE_KEY = 'sb_publishable_P26tMwkoTtxUUeq9tZ-DOQ_Ga-TjnHc';

let _client = null;
function supabase() {
  if (!_client) {
    if (!window.supabase) throw new Error('Supabase belum termuat');
    _client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storage: localStorage }
    });
  }
  return _client;
}

async function paged(build) {
  const out = [];
  let from = 0;
  const step = 1000;
  for (;;) {
    const { data, error } = await build().range(from, from + step - 1);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < step) break;
    from += step;
  }
  return out;
}

async function fetchMaster(userId) {
  const [products, combos, comboItems] = await Promise.all([
    paged(() => supabase().from('products').select('*').eq('user_id', userId)),
    paged(() => supabase().from('combos').select('*').eq('user_id', userId)),
    paged(() => supabase().from('combo_items').select('*').eq('user_id', userId)).catch(() => [])
  ]);
  return { products, combos, comboItems };
}

async function fetchSettings(userId) {
  try {
    const { data } = await supabase().from('store_settings')
      .select('store_name').eq('user_id', userId).maybeSingle();
    return data;
  } catch { return null; }
}

async function fetchPeriod(userId, range) {
  const bufStart = addDays(range.start, -1);
  const bufEnd = addDays(range.end, 1);

  const [sales, movements, sessions, expenses, purchases] = await Promise.all([
    paged(() => supabase().from('sales').select('*').eq('user_id', userId)
      .gte('sold_at', bufStart + 'T00:00:00').lte('sold_at', bufEnd + 'T23:59:59')),
    paged(() => supabase().from('stock_movements').select('*').eq('user_id', userId)
      .gte('created_at', bufStart + 'T00:00:00').lte('created_at', bufEnd + 'T23:59:59')),
    paged(() => supabase().from('store_sessions').select('*').eq('user_id', userId)
      .gte('business_date', range.start).lte('business_date', range.end)),
    paged(() => supabase().from('expenses').select('*').eq('user_id', userId)
      .gte('expense_date', range.start).lte('expense_date', range.end)),
    paged(() => supabase().from('material_purchases').select('*').eq('user_id', userId)
      .gte('purchase_date', range.start).lte('purchase_date', range.end))
  ]);

  let saleItems = [];
  const saleIds = new Set(sales.map(s => String(s.id)));
  if (saleIds.size) {
    try {
      saleItems = await paged(() => supabase().from('sale_items')
        .select('*, sales!inner(user_id, sold_at)')
        .eq('sales.user_id', userId)
        .gte('sales.sold_at', bufStart + 'T00:00:00')
        .lte('sales.sold_at', bufEnd + 'T23:59:59'));
    } catch {
      const all = await paged(() => supabase().from('sale_items').select('*').eq('user_id', userId));
      saleItems = all.filter(i => saleIds.has(String(i.sale_id)));
    }
  }

  return { sales, saleItems, movements, sessions, expenses, purchases };
}

function trimToRange(period, range) {
  const inRange = (v) => {
    const d = localDay(v);
    return d && d >= range.start && d <= range.end;
  };
  return {
    sales: period.sales.filter(s => inRange(s.sold_at)),
    saleItems: period.saleItems.filter(i => {
      const sale = period.sales.find(s => String(s.id) === String(i.sale_id));
      return sale && inRange(sale.sold_at);
    }),
    movements: period.movements.filter(m => inRange(m.created_at)),
    sessions: period.sessions,
    expenses: period.expenses,
    purchases: period.purchases
  };
}

async function loadAll(userId, range) {
  const prev = previousRange(range);
  const [master, current, previous, settings] = await Promise.all([
    fetchMaster(userId),
    fetchPeriod(userId, range),
    fetchPeriod(userId, prev),
    fetchSettings(userId)
  ]);
  return {
    master,
    settings,
    range,
    prevRange: prev,
    current: trimToRange(current, range),
    previous: trimToRange(previous, prev)
  };
}

const PKG = {
  '__KB_PACKAGE_HEADER__:': 'header',
  '__KB_PACKAGE_COMPONENT__:': 'component',
  '__KB_PACKAGE_BONUS__:': 'bonus'
};
function saleMeta(row) {
  const raw = typeof row === 'string' ? row : String(row?.product_name || '');
  for (const [prefix, kind] of Object.entries(PKG)) {
    if (raw.startsWith(prefix)) {
      try { return { kind, ...JSON.parse(raw.slice(prefix.length)) }; }
      catch { return { kind }; }
    }
  }
  return { kind: 'product', productName: raw };
}
function saleKind(row) { return saleMeta(row).kind; }
function unitCount(items) {
  return (items || []).reduce((s, r) => s + (saleKind(r) === 'header' ? 0 : Number(r.quantity || 0)), 0);
}

function groupedItems(items) {
  const packages = new Map();
  const products = [];
  for (const row of items || []) {
    const m = saleMeta(row);
    if (m.kind === 'product') { products.push(row); continue; }
    const name = m.packageName || 'Paket';
    if (!packages.has(name)) packages.set(name, { name, header: null, components: [], bonuses: [] });
    const g = packages.get(name);
    if (m.kind === 'header') {
      if (!g.header) g.header = { quantity: 0, line_total: 0 };
      g.header.quantity += Number(row.quantity || 0);
      g.header.line_total += Number(row.line_total || 0);
    } else if (m.kind === 'component') g.components.push({ row, meta: m });
    else if (m.kind === 'bonus') g.bonuses.push({ row, meta: m });
  }
  return { packages: [...packages.values()], products };
}

function totals(period) {
  const revenue = period.sales.reduce((a, s) => a + Number(s.total || 0), 0);
  const cogs = period.saleItems.reduce((a, i) => a + Number(i.unit_cost || 0) * Number(i.quantity || 0), 0);
  const expense = period.expenses.reduce((a, x) => a + Number(x.amount || 0), 0);
  const purchase = period.purchases.reduce((a, x) => a + Number(x.amount || 0), 0);
  const profit = revenue - cogs - expense;
  const items = unitCount(period.saleItems);
  const avg = period.sales.length ? revenue / period.sales.length : 0;
  return { revenue, cogs, expense, purchase, profit, items, avg, txns: period.sales.length };
}

function deltaPct(current, previous) {
  if (!previous) return current > 0 ? 100 : 0;
  return ((current - previous) / previous) * 100;
}

function productRows(items, products) {
  const byId = new Map(products.map(p => [String(p.id), p]));
  const map = new Map();
  for (const row of items || []) {
    const m = saleMeta(row);
    if (m.kind === 'component' || m.kind === 'bonus') continue;
    const isPkg = m.kind === 'header';
    const name = isPkg
      ? (m.packageName || 'Paket')
      : (row.product_name || byId.get(String(row.product_id))?.name || 'Produk');
    const key = isPkg ? 'package:' + name : (row.product_id || 'name:' + name);
    const cat = isPkg ? 'Paket' : (byId.get(String(row.product_id))?.category || 'Lainnya');
    const x = map.get(key) || { key, name, category: cat, qty: 0, revenue: 0, cost: 0, isPkg, product_id: isPkg ? null : row.product_id };
    x.qty += Number(row.quantity || 0);
    x.revenue += Number(row.line_total || 0);
    x.cost += Number(row.unit_cost || 0) * Number(row.quantity || 0);
    map.set(key, x);
  }
  return [...map.values()].sort((a, b) => b.revenue - a.revenue);
}

function buckets(sales, items, range) {
  const days = [];
  const a = new Date(range.start + 'T12:00:00');
  const b = new Date(range.end + 'T12:00:00');
  for (let d = new Date(a); d <= b; d.setDate(d.getDate() + 1)) days.push(localDay(d));

  let bucketsArr;
  if (days.length > 120) {
    const byMonth = new Map();
    days.forEach(day => {
      const k = day.slice(0, 7);
      if (!byMonth.has(k)) byMonth.set(k, []);
      byMonth.get(k).push(day);
    });
    bucketsArr = [...byMonth.entries()].map(([k, ds]) => ({
      from: ds[0], to: ds[ds.length - 1],
      label: new Date(k + '-01T12:00:00').toLocaleDateString('id-ID', { month: 'short' })
    }));
  } else if (days.length > 45) {
    bucketsArr = [];
    for (let i = 0; i < days.length; i += 7) {
      const ds = days.slice(i, i + 7);
      bucketsArr.push({ from: ds[0], to: ds[ds.length - 1], label: ds[0].slice(8, 10) + '/' + ds[0].slice(5, 7) });
    }
  } else {
    bucketsArr = days.map(d => ({ from: d, to: d, label: d.slice(8, 10) + '/' + d.slice(5, 7) }));
  }

  const itemsBySale = new Map();
  for (const it of items || []) {
    const k = String(it.sale_id);
    if (!itemsBySale.has(k)) itemsBySale.set(k, []);
    itemsBySale.get(k).push(it);
  }

  return bucketsArr.map(bk => {
    const rows = sales.filter(s => {
      const d = localDay(s.sold_at);
      return d >= bk.from && d <= bk.to;
    });
    const revenue = rows.reduce((a, s) => a + Number(s.total || 0), 0);
    let units = 0;
    for (const s of rows) {
      for (const it of itemsBySale.get(String(s.id)) || []) {
        if (saleKind(it) !== 'header') units += Number(it.quantity || 0);
      }
    }
    const avg = rows.length ? revenue / rows.length : 0;
    return { ...bk, revenue, units, txns: rows.length, avg };
  });
}

function computeInsights(cur, prev) {
  const out = [];
  const t = totals(cur);
  const p = totals(prev);

  const revDelta = deltaPct(t.revenue, p.revenue);
  if (p.revenue > 0 && Math.abs(revDelta) >= 5) {
    const dir = revDelta > 0 ? 'pos' : 'neg';
    const arrow = revDelta > 0 ? '↑' : '↓';
    out.push({ kind: dir, text: `Omzet ${arrow} ${Math.abs(revDelta).toFixed(0)}% vs periode sebelumnya` });
  }

  const paySums = { cash: 0, qris: 0, online: 0 };
  for (const s of cur.sales) {
    const m = String(s.payment_method || '').toLowerCase();
    if (paySums[m] !== undefined) paySums[m] += Number(s.total || 0);
  }
  const payTotal = paySums.cash + paySums.qris + paySums.online;
  if (payTotal > 0) {
    const qrisPct = paySums.qris / payTotal * 100;
    if (qrisPct >= 55) out.push({ kind: 'accent', text: `QRIS mendominasi (${qrisPct.toFixed(0)}% penerimaan)` });
  }

  const damaged = cur.movements
    .filter(m => ['damaged', 'sale_damage'].includes(m.movement_type))
    .reduce((a, m) => a + Math.abs(Number(m.quantity || 0)), 0);
  if (damaged > 0) out.push({ kind: 'warn', text: `${damaged} item tercatat rusak / basi` });

  const openSessions = cur.sessions.filter(s => s.status !== 'closed').length;
  if (openSessions > 0) out.push({ kind: 'warn', text: `${openSessions} sesi toko belum ditutup` });

  const rows = productRows(cur.saleItems, []);
  if (rows.length && t.revenue > 0) {
    const top = rows[0];
    const pct = top.revenue / t.revenue * 100;
    if (pct >= 35) out.push({ kind: 'accent', text: `${top.name} menyumbang ${pct.toFixed(0)}% omzet` });
  }

  return out;
}

// ============================================================================
// render.js
// ============================================================================
const charts = new Map();
const FONT = "'Inter', system-ui, sans-serif";
const COLORS = { accent: '#c76f3a', info: '#5a7ba0', text3: '#8f9587', border: '#e8e2d6', surface: '#ffffff' };
function refreshColors() {
  const s = getComputedStyle(document.documentElement);
  COLORS.accent = s.getPropertyValue('--accent').trim() || '#c76f3a';
  COLORS.text3 = s.getPropertyValue('--text-3').trim() || '#8f9587';
  COLORS.border = s.getPropertyValue('--border').trim() || '#e8e2d6';
  COLORS.surface = s.getPropertyValue('--surface').trim() || '#ffffff';
}
function destroyChart(id) {
  const c = charts.get(id);
  if (c) { try { c.destroy(); } catch {} charts.delete(id); }
}
function destroyAllCharts() { [...charts.keys()].forEach(destroyChart); }

function lineChart(id, labels, values, details, isMoney) {
  const c = $(id);
  if (!c || !window.Chart || c.offsetParent === null) return;
  destroyChart(id);
  const chart = new Chart(c, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        data: values,
        borderColor: COLORS.accent,
        backgroundColor: (ctx) => {
          const area = ctx.chart.chartArea;
          if (!area) return 'rgba(199,111,58,.12)';
          const g = ctx.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
          g.addColorStop(0, 'rgba(199,111,58,.22)');
          g.addColorStop(1, 'rgba(199,111,58,.01)');
          return g;
        },
        fill: true, tension: .4, borderWidth: 2.4,
        pointRadius: 0, pointHoverRadius: 6,
        pointBackgroundColor: COLORS.surface,
        pointBorderColor: COLORS.accent,
        pointBorderWidth: 2
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'nearest', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: COLORS.surface, titleColor: '#2b322a', bodyColor: '#4a5347',
          borderColor: COLORS.border, borderWidth: 1,
          padding: 12, cornerRadius: 10, displayColors: false,
          titleFont: { family: FONT, size: 12, weight: '600' },
          bodyFont: { family: FONT, size: 11 },
          callbacks: {
            title: (it) => details[it[0].dataIndex]?.title || labels[it[0].dataIndex],
            label: (it) => details[it.dataIndex]?.rows.map(([k, v]) => `${k}: ${v}`) || it.formattedValue
          }
        }
      },
      scales: {
        y: { beginAtZero: true,
          ticks: { color: COLORS.text3, font: { family: FONT, size: 10 }, callback: v => compactAxis(v, isMoney) },
          grid: { color: COLORS.border, drawBorder: false } },
        x: { ticks: { color: COLORS.text3, font: { family: FONT, size: 10 }, autoSkip: true, maxRotation: 0 },
          grid: { display: false } }
      }
    }
  });
  charts.set(id, chart);
}

function barChart(id, labels, values, details, isMoney) {
  const c = $(id);
  if (!c || !window.Chart || c.offsetParent === null) return;
  destroyChart(id);
  const chart = new Chart(c, {
    type: 'bar',
    data: { labels, datasets: [{ data: values, backgroundColor: COLORS.info, hoverBackgroundColor: '#3f6ea8', borderRadius: 4, maxBarThickness: 20 }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: COLORS.surface, titleColor: '#2b322a', bodyColor: '#4a5347',
          borderColor: COLORS.border, borderWidth: 1,
          padding: 12, cornerRadius: 10, displayColors: false,
          titleFont: { family: FONT, size: 12, weight: '600' },
          bodyFont: { family: FONT, size: 11 },
          callbacks: {
            title: (it) => details[it[0].dataIndex]?.title || labels[it[0].dataIndex],
            label: (it) => details[it.dataIndex]?.rows.map(([k, v]) => `${k}: ${v}`) || it.formattedValue
          }
        }
      },
      scales: {
        y: { beginAtZero: true,
          ticks: { color: COLORS.text3, font: { family: FONT, size: 10 }, callback: v => compactAxis(v, isMoney) },
          grid: { color: COLORS.border, drawBorder: false } },
        x: { ticks: { color: COLORS.text3, font: { family: FONT, size: 10 } }, grid: { display: false } }
      }
    }
  });
  charts.set(id, chart);
}

function sparkSVG(values) {
  if (!values.length) return '';
  const w = 200, h = 32, pad = 2;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => {
    const x = values.length < 2 ? w/2 : (i / (values.length - 1)) * (w - pad*2) + pad;
    const y = h - pad - (v / max) * (h - pad*2);
    return [x, y];
  });
  const d = pts.map((p, i) => i === 0 ? `M${p[0]},${p[1]}` : `L${p[0]},${p[1]}`).join(' ');
  const area = `${d} L${pts[pts.length-1][0]},${h} L${pts[0][0]},${h} Z`;
  return `<defs><linearGradient id="sparkG" x1="0" x2="0" y1="0" y2="1">
    <stop offset="0" style="stop-color:var(--accent);stop-opacity:.25"/>
    <stop offset="1" style="stop-color:var(--accent);stop-opacity:0"/>
  </linearGradient></defs>
  <path d="${area}" fill="url(#sparkG)"/>
  <path d="${d}" fill="none" stroke="var(--accent)" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>`;
}

function deltaEl(cur, prev) {
  const d = deltaPct(cur, prev);
  if (prev === 0 && cur === 0) return '—';
  if (prev === 0) return `<span class="delta is-pos">+ baru</span>`;
  const cls = Math.abs(d) < 0.5 ? '' : (d > 0 ? 'is-pos' : 'is-neg');
  const arrow = d > 0.5 ? '↑' : d < -0.5 ? '↓' : '·';
  return `<span class="delta ${cls}">${arrow} ${Math.abs(d).toFixed(0)}%</span>`;
}

function renderHero(data) {
  const cur = totals(data.current);
  const prev = totals(data.previous);

  $('heroRevenue').textContent = money(cur.revenue);
  $('heroDelta').outerHTML = deltaEl(cur.revenue, prev.revenue).replace('class="delta', 'id="heroDelta" class="delta');
  $('heroTxn').textContent = num(cur.txns);
  $('heroTxnDelta').outerHTML = deltaEl(cur.txns, prev.txns).replace('class="delta', 'id="heroTxnDelta" class="delta delta--sm');
  $('heroItems').textContent = num(cur.items);
  $('heroItemsDelta').outerHTML = deltaEl(cur.items, prev.items).replace('class="delta', 'id="heroItemsDelta" class="delta delta--sm');
  $('heroAvg').textContent = money(cur.avg);
  $('heroAvgDelta').outerHTML = deltaEl(cur.avg, prev.avg).replace('class="delta', 'id="heroAvgDelta" class="delta delta--sm');
  $('heroProfit').textContent = money(cur.profit);
  $('heroProfitDelta').outerHTML = deltaEl(cur.profit, prev.profit).replace('class="delta', 'id="heroProfitDelta" class="delta delta--sm');

  const bk = buckets(data.current.sales, data.current.saleItems, data.range);
  $('heroSpark').innerHTML = sparkSVG(bk.map(b => b.revenue));
}

function renderInsights(insights) {
  const el = $('insights');
  if (!insights.length) { el.innerHTML = ''; return; }
  el.innerHTML = insights.map(i => `
    <span class="insight insight--${i.kind}"><span class="insight__dot"></span>${esc(i.text)}</span>
  `).join('');
}

function renderOverview(data) {
  const bk = buckets(data.current.sales, data.current.saleItems, data.range);
  lineChart('revenueChart', bk.map(b => b.label), bk.map(b => b.revenue),
    bk.map(b => ({ title: b.from === b.to ? b.from : `${b.from} – ${b.to}`, rows: [
      ['Omzet', money(b.revenue)], ['Transaksi', num(b.txns)],
      ['Item', num(b.units)], ['Rata-rata', money(b.avg)]
    ]})), true);

  renderDonut(data.current.sales, 'overview');

  const rows = productRows(data.current.saleItems, data.master.products).slice(0, 5);
  $('bestProducts').innerHTML = rows.map((x, i) => `
    <li>
      <div class="rank__name"><b>${esc(x.name)}</b><small>${num(x.qty)} terjual</small></div>
      <div class="rank__value">${money(x.revenue)}<small>omzet</small></div>
    </li>`).join('') || '<div class="empty">Belum ada penjualan.</div>';

  const comboMoves = data.current.movements.filter(m => m.movement_type === 'combo');
  const bonusMoves = data.current.movements.filter(m => m.movement_type === 'bonus');
  const activeCombos = data.master.combos.filter(c => c.is_active !== false);
  $('overviewProduction').innerHTML = `
    <div class="flow__stats">
      <div><b>${num(activeCombos.length)}</b><span>Resep aktif</span></div>
      <div><b>${num(comboMoves.reduce((a,m)=>a+Math.abs(Number(m.quantity||0)),0))}</b><span>Unit produksi</span></div>
      <div><b>${num(bonusMoves.reduce((a,m)=>a+Math.abs(Number(m.quantity||0)),0))}</b><span>Unit bonus</span></div>
    </div>
    ${comboMoves.length ? '' : '<p class="hint">Belum ada mutasi produksi pada periode ini.</p>'}`;
}

function renderSales(data) {
  const bk = buckets(data.current.sales, data.current.saleItems, data.range);
  const details = bk.map(b => ({ title: b.from === b.to ? b.from : `${b.from} – ${b.to}`, rows: [
    ['Omzet', money(b.revenue)], ['Transaksi', num(b.txns)], ['Item', num(b.units)]
  ]}));
  lineChart('salesChart', bk.map(b => b.label), bk.map(b => b.revenue), details, true);

  const bins = Array.from({length: 18}, (_, i) => ({ hour: i+5, count: 0, revenue: 0 }));
  for (const s of data.current.sales) {
    const h = new Date(s.sold_at).getHours();
    if (h < 5 || h > 22) continue;
    bins[h - 5].count++;
    bins[h - 5].revenue += Number(s.total || 0);
  }
  barChart('hourChart',
    bins.map(b => b.hour % 2 ? '' : String(b.hour).padStart(2, '0')),
    bins.map(b => b.count),
    bins.map(b => ({ title: `${String(b.hour).padStart(2,'0')}:00–${b.hour+1}:00`, rows: [
      ['Transaksi', num(b.count)], ['Omzet', money(b.revenue)]
    ]})), false);

  const rows = productRows(data.current.saleItems, data.master.products);
  $('salesRows').innerHTML = rows.map(x => `
    <tr>
      <td>${esc(x.name)}</td>
      <td>${esc(x.category)}</td>
      <td class="ta-r">${num(x.qty)}</td>
      <td class="ta-r">${money(x.revenue)}</td>
      <td class="ta-r">${money(x.revenue - x.cost)}</td>
    </tr>`).join('') || '<tr><td colspan="5" class="empty">Belum ada transaksi.</td></tr>';
}

function renderProducts(data) {
  const rows = productRows(data.current.saleItems, data.master.products);
  const totalRev = rows.reduce((a, r) => a + r.revenue, 0);

  const byCat = {};
  for (const r of rows) byCat[r.category] = (byCat[r.category] || 0) + r.revenue;
  const catSorted = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  $('categoryBars').innerHTML = catSorted.map(([name, v]) => `
    <div class="bar">
      <span class="bar__label">${esc(name)}</span>
      <div class="bar__track"><div class="bar__fill" style="width:${totalRev ? v/totalRev*100 : 0}%"></div></div>
      <span class="bar__value">${totalRev ? (v/totalRev*100).toFixed(0) : 0}%</span>
    </div>`).join('') || '<p class="hint">Belum ada penjualan.</p>';

  const byProfit = rows.slice().sort((a, b) => (b.revenue - b.cost) - (a.revenue - a.cost)).slice(0, 5);
  $('profitProducts').innerHTML = byProfit.map((x, i) => `
    <li>
      <div class="rank__name"><b>${esc(x.name)}</b><small>Margin ${x.revenue ? (100*(x.revenue-x.cost)/x.revenue).toFixed(0) : 0}%</small></div>
      <div class="rank__value">${money(x.revenue - x.cost)}</div>
    </li>`).join('') || '<div class="empty">Belum ada data.</div>';

  $('categoryRows').innerHTML = rows.map(x => `
    <tr>
      <td>${esc(x.name)}</td>
      <td>${esc(x.category)}</td>
      <td class="ta-r">${num(x.qty)}</td>
      <td class="ta-r">${money(x.revenue)}</td>
      <td class="ta-r">${money(x.cost)}</td>
      <td class="ta-r">${money(x.revenue - x.cost)}</td>
    </tr>`).join('') || '<tr><td colspan="6" class="empty">Belum ada data.</td></tr>';
}

function renderInventory(data) {
  const products = data.master.products.filter(p => p.is_active !== false);
  $('stockRows').innerHTML = products.map(p => {
    const s = Number(p.stock || 0);
    const status = s === 0 ? 'Habis' : s < 10 ? 'Rendah' : 'Normal';
    return `<tr>
      <td>${esc(p.name)}</td>
      <td class="ta-r">${num(s)}</td>
      <td>${status}</td>
    </tr>`;
  }).join('') || '<tr><td colspan="3" class="empty">Belum ada produk.</td></tr>';
}

function renderProduction(data) {
  const rows = data.master.combos.map(c => {
    const pr = productRows(data.current.saleItems, data.master.products)
      .find(r => String(r.product_id) === String(c.product_id));
    return { name: c.name, qty: pr?.qty || 0, revenue: pr?.revenue || 0 };
  }).sort((a, b) => b.revenue - a.revenue);

  const maxRev = Math.max(1, ...rows.map(r => r.revenue));
  $('comboBars').innerHTML = rows.map(x => `
    <div class="bar">
      <span class="bar__label">${esc(x.name)}</span>
      <div class="bar__track"><div class="bar__fill" style="width:${x.revenue / maxRev * 100}%"></div></div>
      <span class="bar__value">${num(x.qty)}</span>
    </div>`).join('') || '<p class="hint">Belum ada resep combo.</p>';

  const normalized = data.master.comboItems || [];
  $('recipeList').innerHTML = data.master.combos.map(c => {
    const rel = normalized.filter(x => String(x.combo_id) === String(c.id));
    let recipe = rel.map(x => ({ id: x.product_id, qty: x.quantity }));
    if (!recipe.length && Array.isArray(c.ingredients)) {
      recipe = c.ingredients.map(x => ({ id: x.product_id || x.id, qty: x.qty || x.quantity }));
    }
    const parts = recipe.map(x => {
      const p = data.master.products.find(pp => String(pp.id) === String(x.id));
      return `${esc(p?.name || 'Bahan')} ×${num(x.qty)}`;
    }).join(' + ');
    const out = data.master.products.find(p => String(p.id) === String(c.product_id));
    return `<div class="flow__item">
      <div><b>${esc(c.name)}</b><span>→</span><strong>${esc(out?.name || 'Output')}</strong></div>
      <small>${parts || 'Resep belum terbaca'}</small>
    </div>`;
  }).join('') || '<p class="hint">Belum ada resep.</p>';
}

function renderFinance(data) {
  const t = totals(data.current);
  $('financeSummary').innerHTML = `
    <div><span>Omzet penjualan</span><b>${money(t.revenue)}</b></div>
    <div><span>HPP</span><b>− ${money(t.cogs)}</b></div>
    <div><span>Laba kotor</span><b>${money(t.revenue - t.cogs)}</b></div>
    <div><span>Biaya operasional</span><b>− ${money(t.expense)}</b></div>
    <div class="lines__total"><span>Estimasi laba</span><b>${money(t.profit)}</b></div>`;

  $('purchaseTotal').textContent = money(t.purchase);

  const groupBy = (list, key) => {
    const out = {};
    for (const x of list) {
      const k = x[key] || 'Lainnya';
      out[k] = (out[k] || 0) + Number(x.amount || 0);
    }
    return out;
  };

  const exp = groupBy(data.current.expenses, 'category');
  $('expenseBreakdown').innerHTML = (Object.entries(exp).map(([k, v]) =>
    `<div><span>${esc(k)}</span><b>${money(v)}</b></div>`).join('') ||
    '<div class="empty">Belum ada biaya.</div>')
    + `<div class="lines__total"><span>Total</span><b>${money(t.expense)}</b></div>`;

  const pur = groupBy(data.current.purchases, 'category');
  $('purchaseBreakdown').innerHTML = (Object.entries(pur).map(([k, v]) =>
    `<div><span>${esc(k)}</span><b>${money(v)}</b></div>`).join('') ||
    '<div class="empty">Belum ada pembelian.</div>')
    + `<div class="lines__total"><span>Total</span><b>${money(t.purchase)}</b></div>`;
}

function renderAccounting(data) {
  const t = totals(data.current);
  $('incomeStatement').innerHTML = `
    <div><span>Penjualan bersih</span><b>${money(t.revenue)}</b></div>
    <div><span>HPP</span><b>− ${money(t.cogs)}</b></div>
    <div><span>Laba kotor</span><b>${money(t.revenue - t.cogs)}</b></div>
    <div><span>Beban operasional</span><b>− ${money(t.expense)}</b></div>
    <div class="lines__total"><span>Laba bersih estimasi</span><b>${money(t.profit)}</b></div>`;

  $('cashFlow').innerHTML = `
    <div><span>Penerimaan penjualan</span><b>${money(t.revenue)}</b></div>
    <div><span>Belanja bahan</span><b>− ${money(t.purchase)}</b></div>
    <div><span>Biaya operasional</span><b>− ${money(t.expense)}</b></div>
    <div class="lines__total"><span>Arus kas bersih</span><b>${money(t.revenue - t.expense - t.purchase)}</b></div>`;
}

const paymentState = { page: 1, pageSize: 20, method: 'all', search: '' };
function setPaymentFilter(patch) { Object.assign(paymentState, patch); }
function resetPaymentPage() { paymentState.page = 1; }

function renderDonut(sales, key) {
  const sum = m => sales.filter(s => String(s.payment_method || '').toLowerCase() === m)
    .reduce((a, s) => a + Number(s.total || 0), 0);
  const cash = sum('cash'), qris = sum('qris'), online = sum('online');
  const total = cash + qris + online;

  const donut = document.querySelector(`[data-donut="${key}"]`);
  const legend = document.querySelector(`[data-legend="${key}"]`);
  if (!donut || !legend) return;

  const p1 = total ? cash/total*100 : 0;
  const p2 = total ? (cash+qris)/total*100 : 0;
  donut.style.background = `conic-gradient(var(--accent) 0 ${p1}%, var(--info) ${p1}% ${p2}%, var(--surface-3) ${p2}% 100%)`;
  donut.querySelector('b').textContent = money(total);

  const pct = v => total ? (v/total*100).toFixed(0) : 0;
  legend.innerHTML = `
    <li><span>Cash</span><b>${pct(cash)}% · ${money(cash)}</b></li>
    <li><span>QRIS</span><b>${pct(qris)}% · ${money(qris)}</b></li>
    <li><span>Online</span><b>${pct(online)}% · ${money(online)}</b></li>`;
}

function payLabel(m) {
  return ({ cash: 'Cash', qris: 'QRIS', online: 'Online' })[String(m || '').toLowerCase()] || '—';
}

function renderPayments(data) {
  renderDonut(data.current.sales, 'payments');

  const closed = data.current.sessions.filter(s => s.status === 'closed');
  const last = closed.sort((a, b) => String(b.closed_at || '').localeCompare(String(a.closed_at || '')))[0];
  $('cashSessionSummary').innerHTML = `
    <div><span>Kas terakhir</span><b>${last ? money(last.closing_cash || 0) : '—'}</b></div>
    <div><span>Sesi ditutup</span><b>${num(closed.length)}</b></div>`;

  renderPaymentTable(data);
}

function renderPaymentTable(data) {
  const tbody = $('paymentRows');
  if (!tbody) return;

  const itemsBySale = new Map();
  for (const it of data.current.saleItems) {
    const k = String(it.sale_id);
    if (!itemsBySale.has(k)) itemsBySale.set(k, []);
    itemsBySale.get(k).push(it);
  }

  const filtered = data.current.sales.slice()
    .sort((a, b) => String(b.sold_at).localeCompare(String(a.sold_at)))
    .filter(s => paymentState.method === 'all' || String(s.payment_method || '').toLowerCase() === paymentState.method)
    .filter(s => {
      if (!paymentState.search) return true;
      const items = itemsBySale.get(String(s.id)) || [];
      const hay = [s.transaction_code, s.payment_method, s.total, s.sold_at,
        ...items.map(i => i.product_name || '')].join(' ').toLowerCase();
      return hay.includes(paymentState.search);
    });

  const totalPages = Math.max(1, Math.ceil(filtered.length / paymentState.pageSize));
  paymentState.page = Math.min(Math.max(1, paymentState.page), totalPages);
  const start = (paymentState.page - 1) * paymentState.pageSize;
  const visible = filtered.slice(start, start + paymentState.pageSize);

  tbody.innerHTML = visible.map(s => {
    const items = itemsBySale.get(String(s.id)) || [];
    const grouped = groupedItems(items);
    const qty = unitCount(items);
    const time = s.sold_at ? new Date(s.sold_at).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

    const normalLines = grouped.products.map(i => `
      <div class="txn-detail__row"><span>${esc(i.product_name || 'Produk')} × ${num(i.quantity)}</span><b>${money(i.line_total)}</b></div>`).join('');

    const pkgLines = grouped.packages.map(g => `
      <div class="txn-pkg">
        <div class="txn-pkg__head"><b>${esc(g.name)}</b><span>${num(g.header?.quantity || 0)} paket</span></div>
        <ul>${g.components.map(c => `<li><span>· ${esc(c.meta.productName)}</span><b>×${num(c.row.quantity)}</b></li>`).join('')}
        ${g.bonuses.map(c => `<li><span>🎁 ${esc(c.meta.productName)}</span><b>×${num(c.row.quantity)}</b></li>`).join('')}</ul>
      </div>`).join('');

    const hasDetail = normalLines || pkgLines;

    return `<tr>
      <td>${esc(time)}</td>
      <td>${esc(s.transaction_code || String(s.id).slice(0, 8))}</td>
      <td>${payLabel(s.payment_method)}</td>
      <td class="ta-r">${num(qty)}</td>
      <td class="ta-r"><b>${money(s.total)}</b></td>
      <td><button class="link-btn" data-txn="${esc(s.id)}">Detail</button></td>
    </tr>
    <tr class="txn-detail" id="txn-${esc(s.id)}" hidden><td colspan="6">
      <div class="txn-detail__inner">
        ${hasDetail ? normalLines + pkgLines : '<span class="hint">Tidak ada rincian item.</span>'}
        <div class="txn-detail__row"><span>Subtotal / diskon</span><b>${money(s.subtotal)} / ${money(s.discount)}</b></div>
        <div class="txn-detail__row"><span>Total (${payLabel(s.payment_method)})</span><b>${money(s.total)}</b></div>
      </div>
    </td></tr>`;
  }).join('') || `<tr><td colspan="6" class="empty">${
    data.current.sales.length ? 'Tidak cocok dengan filter.' : 'Belum ada transaksi.'
  }</td></tr>`;

  renderPager(filtered.length, totalPages);
}

function renderPager(total, totalPages) {
  const el = $('paymentPager');
  if (!el) return;
  if (!total) { el.innerHTML = '<span class="pager__info">0 transaksi</span>'; return; }

  const pages = new Set([1, totalPages]);
  const lo = Math.max(1, paymentState.page - 1);
  const hi = Math.min(totalPages, paymentState.page + 1);
  for (let p = lo; p <= hi; p++) pages.add(p);

  const ordered = [...pages].sort((a, b) => a - b);
  let btns = '';
  let prev = 0;
  for (const p of ordered) {
    if (prev && p - prev > 1) btns += '<span class="pager__gap">…</span>';
    btns += `<button class="pager__btn ${p === paymentState.page ? 'is-active' : ''}" data-page="${p}">${p}</button>`;
    prev = p;
  }

  el.innerHTML = `
    <span class="pager__info">${num((paymentState.page-1)*paymentState.pageSize+1)}–${num(Math.min(paymentState.page*paymentState.pageSize, total))} dari ${num(total)}</span>
    <div class="pager__nav">
      <button class="pager__btn" data-page="${paymentState.page-1}" ${paymentState.page <= 1 ? 'disabled' : ''}>‹</button>
      ${btns}
      <button class="pager__btn" data-page="${paymentState.page+1}" ${paymentState.page >= totalPages ? 'disabled' : ''}>›</button>
    </div>`;
}

function renderOperations(data) {
  const salesBySession = new Map();
  for (const s of data.current.sales) {
    const k = String(s.session_id || '');
    if (!salesBySession.has(k)) salesBySession.set(k, []);
    salesBySession.get(k).push(s);
  }

  const sorted = data.current.sessions.slice().sort((a, b) =>
    String(b.business_date || '').localeCompare(String(a.business_date || '')));

  $('operationsRows').innerHTML = sorted.map(s => {
    const own = salesBySession.get(String(s.id)) || [];
    const revenue = own.reduce((a, x) => a + Number(x.total || 0), 0);
    const target = Number(s.daily_target || 0);
    const result = target > 0 ? (revenue >= target ? '✓ Tercapai' : '✗ Belum') : '—';
    const date = s.business_date
      ? new Date(String(s.business_date).slice(0, 10) + 'T12:00:00')
          .toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })
      : '—';
    const opened = s.opened_at ? new Date(s.opened_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '—';
    const closed = s.closed_at ? new Date(s.closed_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '—';
    const status = s.status === 'closed' ? '' : ' <small>buka</small>';

    return `<tr>
      <td>${date}${status}</td>
      <td>${opened}</td>
      <td>${closed}</td>
      <td class="ta-r">${target ? money(target) : '—'}</td>
      <td class="ta-r"><b>${money(revenue)}</b><small>${num(own.length)} transaksi</small></td>
      <td>${result}</td>
      <td><button class="link-btn" data-session="${esc(s.id)}">Lihat</button></td>
    </tr>`;
  }).join('') || '<tr><td colspan="7" class="empty">Belum ada sesi.</td></tr>';
}

function renderChartsForView(viewName, data) {
  if (!data) return;
  refreshColors();
  if (viewName === 'overview') {
    const bk = buckets(data.current.sales, data.current.saleItems, data.range);
    lineChart('revenueChart', bk.map(b => b.label), bk.map(b => b.revenue),
      bk.map(b => ({ title: b.from === b.to ? b.from : `${b.from} – ${b.to}`, rows: [['Omzet', money(b.revenue)]] })), true);
  } else if (viewName === 'sales') {
    const bk = buckets(data.current.sales, data.current.saleItems, data.range);
    lineChart('salesChart', bk.map(b => b.label), bk.map(b => b.revenue),
      bk.map(b => ({ title: b.from === b.to ? b.from : `${b.from} – ${b.to}`, rows: [['Omzet', money(b.revenue)]] })), true);
  }
}

// ============================================================================
// session-report.js
// ============================================================================
function openSessionReport(sessionId, data) {
  const session = data.current.sessions.find(x => String(x.id) === String(sessionId));
  if (!session) return;

  const sales = data.current.sales.filter(s => String(s.session_id) === String(session.id));
  const ids = new Set(sales.map(s => String(s.id)));
  const items = data.current.saleItems.filter(i => ids.has(String(i.sale_id)));
  const revenue = sales.reduce((a, s) => a + Number(s.total || 0), 0);
  const cogs = items.reduce((a, i) => a + Number(i.unit_cost || 0) * Number(i.quantity || 0), 0);

  $('sessionTitle').textContent = `Laporan · ${session.business_date || ''}`;
  $('sessionBody').innerHTML = `
    <div class="sr-meta">
      <span class="sr-badge ${session.status === 'closed' ? 'is-good' : 'is-warn'}">
        ${session.status === 'closed' ? 'Ditutup' : 'Masih buka'}
      </span>
      <span>Buka: ${session.opened_at ? new Date(session.opened_at).toLocaleString('id-ID') : '—'}</span>
      <span>Tutup: ${session.closed_at ? new Date(session.closed_at).toLocaleString('id-ID') : '—'}</span>
    </div>

    <div class="sr-kpis">
      <div><small>Omzet</small><b>${money(revenue)}</b></div>
      <div><small>Transaksi</small><b>${num(sales.length)}</b></div>
      <div><small>Item</small><b>${num(unitCount(items))}</b></div>
      <div><small>HPP</small><b>${money(cogs)}</b></div>
    </div>

    <div class="sr-section">
      <h3>Transaksi pada sesi ini</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>Jam</th><th>Kode</th><th>Metode</th><th class="ta-r">Total</th></tr></thead>
        <tbody>
          ${sales.map(s => `<tr>
            <td>${s.sold_at ? new Date(s.sold_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
            <td>${esc(s.transaction_code || '')}</td>
            <td>${esc(s.payment_method || '')}</td>
            <td class="ta-r">${money(s.total)}</td>
          </tr>`).join('') || '<tr><td colspan="4" class="empty">Tidak ada transaksi.</td></tr>'}
        </tbody>
      </table></div>
    </div>`;

  $('sessionDialog').showModal();
}

// ============================================================================
// app.js
// ============================================================================
const VIEWS = {
  overview:   'Ringkasan',
  sales:      'Analisis penjualan',
  products:   'Produk & kategori',
  inventory:  'Rekap stok',
  production: 'Produksi combo',
  finance:    'Biaya & belanja',
  accounting: 'Akuntansi',
  payments:   'Pembayaran',
  operations: 'Operasional'
};

const state = { owner: null, data: null, view: 'overview' };
let loadToken = 0;

function setStatus(text, kind = '') {
  const el = $('status');
  if (!el) return;
  el.textContent = '● ' + text;
  el.className = 'status' + (kind === 'ok' ? ' is-ok' : kind === 'error' ? ' is-error' : '');
}

function showAuth(msg = '') {
  $('auth').classList.add('is-open');
  $('app').hidden = true;
  $('authMsg').textContent = msg;
}

function showApp() {
  $('auth').classList.remove('is-open');
  $('app').hidden = false;
}

async function loadData() {
  if (!state.owner) throw new Error('Belum login');
  const token = ++loadToken;
  const range = readRange();
  setStatus('Memuat');
  try {
    const data = await loadAll(state.owner.id, range);
    if (token !== loadToken) return;
    state.data = data;
    resetPaymentPage();
    renderAll();
    setStatus('Terhubung', 'ok');
    $('footerStatus').textContent = `${data.settings?.store_name || 'KukusanBumi'} · ${new Date().toLocaleString('id-ID')}`;
  } catch (err) {
    setStatus('Gagal', 'error');
    throw err;
  }
}

function renderAll() {
  if (!state.data) return;
  renderHero(state.data);
  renderInsights(computeInsights(state.data.current, state.data.previous));
  renderOverview(state.data);
  renderSales(state.data);
  renderProducts(state.data);
  renderInventory(state.data);
  renderProduction(state.data);
  renderFinance(state.data);
  renderAccounting(state.data);
  renderPayments(state.data);
  renderOperations(state.data);
  renderChartsForView(state.view, state.data);
}

function showView(name) {
  state.view = name;
  $$('.rail__link[data-view]').forEach(b => b.classList.toggle('is-active', b.dataset.view === name));
  $$('.view').forEach(v => v.classList.toggle('is-active', v.id === 'view-' + name));
  $('crumbTitle').textContent = VIEWS[name] || name;
  $('rail').classList.remove('is-open');
  $('scroll').scrollTop = 0;
  requestAnimationFrame(() => renderChartsForView(name, state.data));
}

async function login(e) {
  e.preventDefault();
  const btn = $('authSubmit');
  const msg = $('authMsg');
  btn.disabled = true;
  msg.textContent = 'Memeriksa…';
  try {
    const { data, error } = await supabase().auth.signInWithPassword({
      email: $('authEmail').value.trim(),
      password: $('authPassword').value
    });
    if (error) throw error;
    state.owner = data.user;
    showApp();
    await loadData();
  } catch (err) {
    msg.textContent = err.message;
    showAuth(msg.textContent);
  } finally {
    btn.disabled = false;
  }
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('kb-theme', theme);
  if (state.data) {
    destroyAllCharts();
    requestAnimationFrame(() => renderChartsForView(state.view, state.data));
  }
}
function initTheme() {
  const saved = localStorage.getItem('kb-theme');
  const sys = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  applyTheme(saved || sys);
}

function openCmdk() {
  $('cmdk').hidden = false;
  $('cmdkInput').value = '';
  $('cmdkInput').focus();
  renderCmdk('');
}
function closeCmdk() { $('cmdk').hidden = true; }
function renderCmdk(q) {
  const items = Object.entries(VIEWS).filter(([k, v]) => v.toLowerCase().includes(q.toLowerCase()));
  $('cmdkList').innerHTML = items.map(([k, v], i) => `
    <li class="cmdk__item ${i === 0 ? 'is-active' : ''}" data-view="${k}">${v}</li>
  `).join('') || '<li class="cmdk__item">Tidak ada hasil</li>';
}

async function boot() {
  initTheme();
  $('anchorDate').value = isoToday();
  syncDateControls();

  if (!window.supabase) { showAuth('Supabase belum termuat.'); return; }

  supabase().auth.onAuthStateChange(ev => {
    if (ev === 'SIGNED_OUT') {
      state.owner = null;
      destroyAllCharts();
      showAuth('Sesi berakhir.');
    }
  });

  try {
    const { data, error } = await supabase().auth.getSession();
    if (error) throw error;
    if (data.session) {
      state.owner = data.session.user;
      showApp();
      await loadData();
    } else {
      showAuth();
    }
  } catch (err) {
    showAuth(err.message);
  }
}

// ---- Wire events ----
$('authForm').addEventListener('submit', login);
$('logoutBtn').addEventListener('click', () => supabase().auth.signOut());

$('refreshBtn').addEventListener('click', async () => {
  const btn = $('refreshBtn');
  btn.disabled = true;
  try {
    await loadData();
    toast('Diperbarui', 'ok');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

$('period').addEventListener('change', () => {
  syncDateControls();
  if (state.owner) loadData().catch(err => toast(err.message, 'error'));
});
['anchorDate', 'startDate', 'endDate'].forEach(id => {
  $(id).addEventListener('change', () => {
    if (state.owner) loadData().catch(err => toast(err.message, 'error'));
  });
});

$$('.rail__link[data-view]').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));
$('menuBtn').addEventListener('click', () => $('rail').classList.toggle('is-open'));

$('themeBtn').addEventListener('click', () => {
  const cur = document.documentElement.getAttribute('data-theme');
  applyTheme(cur === 'dark' ? 'light' : 'dark');
});

$('paymentRows').addEventListener('click', e => {
  const link = e.target.closest('[data-txn]');
  if (!link) return;
  const row = $('txn-' + link.dataset.txn);
  if (row) row.hidden = !row.hidden;
});

$('paymentSearch').addEventListener('input', debounce(e => {
  setPaymentFilter({ search: e.target.value.trim().toLowerCase() });
  resetPaymentPage();
  renderPaymentTable(state.data);
}, 220));

$('paymentMethodFilter').addEventListener('change', e => {
  setPaymentFilter({ method: e.target.value });
  resetPaymentPage();
  renderPaymentTable(state.data);
});

$('paymentPager').addEventListener('click', e => {
  const btn = e.target.closest('[data-page]');
  if (!btn || btn.disabled) return;
  setPaymentFilter({ page: Number(btn.dataset.page) });
  renderPaymentTable(state.data);
});

['productSearch', 'categorySearch', 'stockSearch'].forEach(id => {
  const input = $(id);
  if (!input) return;
  input.addEventListener('input', debounce(e => {
    const target = id === 'productSearch' ? 'salesRows'
                 : id === 'categorySearch' ? 'categoryRows'
                 : 'stockRows';
    const q = e.target.value.toLowerCase();
    $$('#' + target + ' tr').forEach(tr => {
      tr.hidden = !!q && !tr.textContent.toLowerCase().includes(q);
    });
  }, 150));
});

$('closeSession').addEventListener('click', () => $('sessionDialog').close());
$('printSession').addEventListener('click', () => window.print());

// Command palette
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
    e.preventDefault();
    $('cmdk').hidden ? openCmdk() : closeCmdk();
  } else if (e.key === 'Escape') {
    if (!$('cmdk').hidden) closeCmdk();
  }
});
$('cmdk').addEventListener('click', e => {
  if (e.target.id === 'cmdk') closeCmdk();
});
$('cmdkInput').addEventListener('input', e => renderCmdk(e.target.value));
$('cmdkList').addEventListener('click', e => {
  const item = e.target.closest('[data-view]');
  if (!item) return;
  showView(item.dataset.view);
  closeCmdk();
});

// Session report button — direct call, no dynamic import
$('operationsRows').addEventListener('click', e => {
  const btn = e.target.closest('[data-session]');
  if (btn) openSessionReport(btn.dataset.session, state.data);
});

boot();

})();