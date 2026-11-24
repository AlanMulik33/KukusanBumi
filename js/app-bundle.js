// KukusanBumi Analytics — bundled untuk file:// compatibility.
// Sumber asli ada di js/config.js, js/utils.js, js/analytics.js,
// js/api.js, js/charts.js, js/views.js, js/session-report.js, js/app.js.
// Kalau edit logika, edit di file sumber lalu re-build bundle ini.

(function () {
  'use strict';

  // ==========================================================================
  // CONFIG
  // ==========================================================================
  const SUPABASE_URL = 'https://vhfuwqfqbcbqeksjruzu.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_P26tMwkoTtxUUeq9tZ-DOQ_Ga-TjnHc';

  const VIEWS = {
    overview:   ['Ringkasan usaha',    'Lihat ringkasan omzet, transaksi, dan performa usaha.'],
    sales:      ['Analisis penjualan', 'Pahami tren transaksi, produk terlaris, dan waktu paling ramai.'],
    products:   ['Produk & kategori',  'Bandingkan performa produk, kategori, omzet, dan margin.'],
    inventory:  ['Rekap stok',         'Pantau stok utama, stok kasir, dan mutasi yang tercatat.'],
    production: ['Produksi combo',     'Telusuri produksi combo, pemakaian bahan, dan bonus penjualan.'],
    finance:    ['Biaya & belanja',    'Pisahkan pembelian bahan dari biaya operasional.'],
    accounting: ['Akuntansi',          'Lihat ringkasan laba rugi dan posisi kas sederhana.'],
    payments:   ['Pembayaran',         'Lihat penerimaan Cash, QRIS, Online, dan rincian transaksi.'],
    operations: ['Operasional toko',   'Buka laporan penutup berdasarkan setiap sesi toko.']
  };

  // ==========================================================================
  // UTILS
  // ==========================================================================
  const $ = (id) => document.getElementById(id);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const money = (n) => 'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID');
  const num   = (n) => (Number(n) || 0).toLocaleString('id-ID');
  const esc   = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));

  const setText = (id, v) => { const el = $(id); if (el) el.textContent = v; };

  function localDay(value) {
    if (!value) return '';
    const raw = String(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return raw.slice(0, 10);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }

  function isoToday() { return localDay(new Date()); }

  function addDays(iso, days) {
    const d = new Date(iso + 'T12:00:00');
    d.setDate(d.getDate() + days);
    return localDay(d);
  }

  const within = (date, range) => {
    const d = localDay(date);
    return !!d && d >= range.start && d <= range.end;
  };

  function readRangeFromControls() {
    const p = $('period').value;
    let start, end;

    if (p === 'custom') {
      start = $('startDate').value || isoToday();
      end   = $('endDate').value   || start;
      if (start > end) [start, end] = [end, start];
    } else if (p === 'specific') {
      start = end = $('anchorDate').value || isoToday();
    } else {
      const anchor = $('anchorDate').value || isoToday();
      const d = new Date(anchor + 'T12:00:00');
      start = new Date(d); end = new Date(d);
      if (p === 'week') start.setDate(d.getDate() - 6);
      else if (p === 'month') {
        start = new Date(d.getFullYear(), d.getMonth(), 1);
        end   = new Date(d.getFullYear(), d.getMonth() + 1, 0);
      } else if (p === 'year') {
        start = new Date(d.getFullYear(), 0, 1);
        end   = new Date(d.getFullYear(), 11, 31);
      }
      start = localDay(start); end = localDay(end);
    }
    return { start, end };
  }

  function syncDateControls() {
    const p = $('period').value;
    const custom = p === 'custom';
    $('anchorDateWrap').hidden = custom;
    $('startDateWrap').hidden  = !custom;
    $('endDateWrap').hidden    = !custom;
    if (custom) {
      const now = new Date();
      if (!$('startDate').value) {
        $('startDate').value = localDay(new Date(now.getFullYear(), now.getMonth(), 1));
      }
      if (!$('endDate').value) $('endDate').value = localDay(now);
    }
  }

  function compactAxis(value, isMoney) {
    const n = Number(value) || 0;
    if (!isMoney) return num(Math.round(n));
    const a = Math.abs(n);
    if (a >= 1_000_000) return 'Rp' + (n / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt';
    if (a >= 1_000)     return 'Rp' + (n / 1_000).toLocaleString('id-ID', { maximumFractionDigits: 0 }) + ' rb';
    return 'Rp' + num(Math.round(n));
  }

  function debounce(fn, ms = 180) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  }

  function toast(message, kind = 'info') {
    const el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.remove('is-error', 'is-ok');
    if (kind === 'error') el.classList.add('is-error');
    if (kind === 'ok')    el.classList.add('is-ok');
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, 3200);
  }

  // ==========================================================================
  // ANALYTICS
  // ==========================================================================
  const PKG_PREFIX = {
    '__KB_PACKAGE_HEADER__:':    'package-header',
    '__KB_PACKAGE_COMPONENT__:': 'package-component',
    '__KB_PACKAGE_BONUS__:':     'package-bonus'
  };

  function saleItemMeta(rowOrValue) {
    const raw = typeof rowOrValue === 'string'
      ? rowOrValue
      : String(rowOrValue?.product_name || '');
    for (const [prefix, kind] of Object.entries(PKG_PREFIX)) {
      if (raw.startsWith(prefix)) {
        try { return { kind, ...JSON.parse(raw.slice(prefix.length)) }; }
        catch { return { kind, invalid: true }; }
      }
    }
    return { kind: 'product', productName: raw };
  }

  function saleItemKind(row) { return saleItemMeta(row).kind; }

  function saleItemUnitCount(items) {
    return (items || []).reduce(
      (sum, r) => sum + (saleItemKind(r) === 'package-header' ? 0 : Number(r.quantity || 0)),
      0
    );
  }

  function groupedSaleItems(rows) {
    const packages = new Map();
    const products = [];
    for (const row of rows || []) {
      const meta = saleItemMeta(row);
      if (meta.kind === 'product') { products.push(row); continue; }
      const name = meta.packageName || 'Paket tanpa nama';
      if (!packages.has(name)) packages.set(name, { name, header: null, components: [], bonuses: [] });
      const g = packages.get(name);
      if (meta.kind === 'package-header') {
        if (!g.header) g.header = { ...row, quantity: 0, line_total: 0 };
        g.header.quantity   += Number(row.quantity   || 0);
        g.header.line_total += Number(row.line_total || 0);
      } else if (meta.kind === 'package-component') g.components.push({ row, meta });
      else if (meta.kind === 'package-bonus')       g.bonuses.push({ row, meta });
    }
    return { packages: [...packages.values()], products };
  }

  function revenueRowsFromItems(items, products) {
    const rows = [];
    for (const row of items || []) {
      const meta = saleItemMeta(row);
      if (meta.kind === 'package-component' || meta.kind === 'package-bonus') continue;
      const isPackage = meta.kind === 'package-header';
      const name = isPackage
        ? (meta.packageName || 'Paket')
        : (row.product_name || findProductName(row.product_id, products));
      rows.push({
        key: isPackage ? 'package:' + name : (row.product_id || 'snapshot:' + name),
        name,
        product_id: isPackage ? null : row.product_id,
        category: isPackage
          ? 'Paket'
          : (products.find(p => String(p.id) === String(row.product_id))?.category || 'Tidak diketahui'),
        qty: Number(row.quantity || 0),
        revenue: Number(row.line_total || 0),
        cost: Number(row.unit_cost || 0) * Number(row.quantity || 0),
        isPackage
      });
    }
    return rows;
  }

  function aggregateByKey(rows) {
    const out = {};
    for (const row of rows) {
      const x = out[row.key] || (out[row.key] = { ...row, qty: 0, revenue: 0, cost: 0 });
      x.qty     += row.qty;
      x.revenue += row.revenue;
      x.cost    += row.cost;
    }
    return Object.values(out);
  }

  function findProductName(id, products) {
    return products.find(p => String(p.id) === String(id))?.name || 'Produk dihapus / tidak diketahui';
  }

  function packageDetailMarkup(group) {
    const header = group.header;
    const packageQty   = Number(header?.quantity   || 0);
    const packagePrice = Number(header?.line_total || 0);

    const components = group.components.map(({ row, meta }) => {
      const qty = Number(row.quantity || 0);
      const per = packageQty > 0 ? qty / packageQty : qty;
      return `<li><span>Isi paket · ${esc(meta.productName)}</span><b>×${num(per)} per paket <small>(${num(qty)} total)</small></b></li>`;
    }).join('');

    const bonuses = group.bonuses.map(({ row, meta }) => {
      const qty = Number(row.quantity || 0);
      const per = packageQty > 0 ? qty / packageQty : qty;
      return `<li class="package-bonus-line"><span>Bonus gratis · ${esc(meta.productName)}</span><b>×${num(per)} per paket <small>(${num(qty)} total)</small></b></li>`;
    }).join('');

    return `<div class="txn-package-group">
      <div class="txn-package-heading">
        <strong>${esc(group.name)}</strong>
        <span>${packageQty ? num(packageQty) + ' paket' : 'Paket'}${header ? ' · ' + money(packagePrice) : ''}</span>
      </div>
      <ul>${components || '<li><span>Isi paket</span><b>Rincian komponen belum terbaca</b></li>'}${bonuses}</ul>
    </div>`;
  }

  function saleItemsSearchText(items) {
    const group = groupedSaleItems(items);
    const bits = [];
    group.products.forEach(r => bits.push(r.product_name || ''));
    group.packages.forEach(pkg => {
      bits.push(pkg.name);
      pkg.components.forEach(x => bits.push(x.meta.productName));
      pkg.bonuses.forEach(x => bits.push('bonus ' + x.meta.productName));
    });
    return bits.join(' ').toLowerCase();
  }

  function buildRevenueBuckets(sales, saleItems, range) {
    const days = [];
    const a = new Date(range.start + 'T12:00:00');
    const b = new Date(range.end   + 'T12:00:00');
    for (let d = new Date(a); d <= b; d.setDate(d.getDate() + 1)) days.push(localDay(d));

    let buckets;
    if (days.length > 120) {
      const byMonth = new Map();
      days.forEach(day => {
        const key = day.slice(0, 7);
        if (!byMonth.has(key)) byMonth.set(key, []);
        byMonth.get(key).push(day);
      });
      buckets = [...byMonth.entries()].map(([key, ds]) => ({
        key, from: ds[0], to: ds[ds.length - 1],
        label: new Date(key + '-01T12:00:00').toLocaleDateString('id-ID', { month: 'short' })
      }));
    } else if (days.length > 45) {
      buckets = [];
      for (let i = 0; i < days.length; i += 7) {
        const ds = days.slice(i, i + 7);
        buckets.push({ key: ds[0], from: ds[0], to: ds[ds.length - 1], label: ds[0].slice(8, 10) + '/' + ds[0].slice(5, 7) });
      }
    } else {
      buckets = days.map(day => ({ key: day, from: day, to: day, label: day.slice(8, 10) + '/' + day.slice(5, 7) }));
    }

    const itemsBySale = new Map();
    for (const it of saleItems || []) {
      const k = String(it.sale_id);
      if (!itemsBySale.has(k)) itemsBySale.set(k, []);
      itemsBySale.get(k).push(it);
    }

    return buckets.map(bucket => {
      const rows = sales.filter(s => {
        const d = localDay(s.sold_at);
        return d >= bucket.from && d <= bucket.to;
      });
      const revenue = rows.reduce((sum, s) => sum + Number(s.total || 0), 0);
      let units = 0;
      for (const s of rows) {
        for (const it of itemsBySale.get(String(s.id)) || []) {
          if (saleItemKind(it) !== 'package-header') units += Number(it.quantity || 0);
        }
      }
      const avg = rows.length ? revenue / rows.length : 0;
      return { ...bucket, rows, revenue, units, transactions: rows.length, avg };
    });
  }

  // ==========================================================================
  // API
  // ==========================================================================
  let _sbClient = null;
  function supabase() {
    if (!_sbClient) {
      if (!window.supabase) throw new Error('Supabase library belum termuat.');
      _sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: window.localStorage }
      });
    }
    return _sbClient;
  }

  async function fetchPaged(build) {
    const rows = [];
    let from = 0;
    const step = 1000;
    for (;;) {
      const { data, error } = await build().range(from, from + step - 1);
      if (error) throw new Error(error.message);
      rows.push(...(data || []));
      if (!data || data.length < step) break;
      from += step;
    }
    return rows;
  }

  async function fetchMaster(userId) {
    const [products, combos, comboItems, packages] = await Promise.all([
      fetchPaged(() => supabase().from('products').select('*').eq('user_id', userId)),
      fetchPaged(() => supabase().from('combos').select('*').eq('user_id', userId)),
      fetchPaged(() => supabase().from('combo_items').select('*').eq('user_id', userId)).catch(() => []),
      fetchPaged(() => supabase().from('packages').select('*').eq('user_id', userId)).catch(() => [])
    ]);
    return { products, combos, comboItems, packages };
  }

  async function fetchStoreSettings(userId) {
    try {
      const { data, error } = await supabase()
        .from('store_settings')
        .select('store_name,logo_url')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) throw error;
      return data || null;
    } catch {
      return null;
    }
  }

  async function fetchPeriod(userId, range) {
    const bufStart = addDays(range.start, -1);
    const bufEnd   = addDays(range.end,   1);

    const [sales, movements, sessions, expenses, purchases] = await Promise.all([
      fetchPaged(() => supabase().from('sales').select('*')
        .eq('user_id', userId)
        .gte('sold_at', bufStart + 'T00:00:00')
        .lte('sold_at', bufEnd   + 'T23:59:59')),

      fetchPaged(() => supabase().from('stock_movements').select('*')
        .eq('user_id', userId)
        .gte('created_at', bufStart + 'T00:00:00')
        .lte('created_at', bufEnd   + 'T23:59:59')),

      fetchPaged(() => supabase().from('store_sessions').select('*')
        .eq('user_id', userId)
        .gte('business_date', range.start)
        .lte('business_date', range.end)),

      fetchPaged(() => supabase().from('expenses').select('*')
        .eq('user_id', userId)
        .gte('expense_date', range.start)
        .lte('expense_date', range.end)),

      fetchPaged(() => supabase().from('material_purchases').select('*')
        .eq('user_id', userId)
        .gte('purchase_date', range.start)
        .lte('purchase_date', range.end))
    ]);

    const saleItems = await fetchSaleItemsInRange(userId, sales, range);
    return { sales, saleItems, movements, sessions, expenses, purchases };
  }

  async function fetchSaleItemsInRange(userId, sales, range) {
    const saleIds = new Set(sales.map(s => String(s.id)));
    if (!saleIds.size) return [];

    try {
      const bufStart = addDays(range.start, -1);
      const bufEnd   = addDays(range.end,   1);
      const rows = await fetchPaged(() => supabase()
        .from('sale_items')
        .select('*, sales!inner(user_id, sold_at)')
        .eq('sales.user_id', userId)
        .gte('sales.sold_at', bufStart + 'T00:00:00')
        .lte('sales.sold_at', bufEnd   + 'T23:59:59'));
      return rows;
    } catch (err) {
      console.warn('[api] sale_items join failed, using fallback:', err.message);
    }

    const all = await fetchPaged(() => supabase()
      .from('sale_items').select('*').eq('user_id', userId));
    return all.filter(i => saleIds.has(String(i.sale_id)));
  }

  // ==========================================================================
  // CHARTS
  // ==========================================================================
  const FONT_FAMILY = "'Plus Jakarta Sans', system-ui, sans-serif";
  const ORANGE = '#d9783d';
  const BLUE   = '#5488c7';
  const registry = new Map();

  function destroyChart(canvasId) {
    const prev = registry.get(canvasId);
    if (prev) { try { prev.destroy(); } catch {} }
    registry.delete(canvasId);
  }

  function renderLineChart(canvasId, { labels, values, details = [], isMoney = false }) {
    const c = document.getElementById(canvasId);
    if (!c || !window.Chart) return;
    destroyChart(canvasId);

    const chart = new window.Chart(c, {
      type: 'line',
      data: {
        labels,
        datasets: [{
          label: 'Omzet',
          data: values,
          borderColor: ORANGE,
          backgroundColor: (ctx) => {
            const { chart } = ctx;
            const area = chart.chartArea;
            if (!area) return 'rgba(217,120,61,0.12)';
            const grad = chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
            grad.addColorStop(0, 'rgba(217,120,61,0.22)');
            grad.addColorStop(1, 'rgba(217,120,61,0.015)');
            return grad;
          },
          fill: true, tension: 0.4, borderWidth: 2.5,
          pointRadius: 3, pointHoverRadius: 6,
          pointBackgroundColor: '#fff', pointBorderColor: ORANGE,
          pointBorderWidth: 2, pointHoverBorderWidth: 3, pointHoverBackgroundColor: '#fff'
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        interaction: { mode: 'nearest', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(255,255,255,.98)',
            titleColor: '#2f382e', bodyColor: '#586054',
            borderColor: '#e8e4dc', borderWidth: 1,
            padding: 11, cornerRadius: 10, displayColors: false,
            titleFont: { family: FONT_FAMILY, size: 11, weight: '600' },
            bodyFont:  { family: FONT_FAMILY, size: 10 },
            callbacks: {
              title: (items) => details[items[0].dataIndex]?.title || labels[items[0].dataIndex],
              label: (item) => {
                const d = details[item.dataIndex];
                if (!d) return `${item.formattedValue}`;
                return d.rows.map(([k, v]) => `${k}: ${v}`);
              }
            }
          }
        },
        scales: {
          y: { beginAtZero: true,
            ticks: { color: '#92998f', font: { family: FONT_FAMILY, size: 10 }, callback: (v) => compactAxis(v, isMoney) },
            grid: { color: '#edf0eb', drawBorder: false } },
          x: { ticks: { color: '#92998f', font: { family: FONT_FAMILY, size: 10 }, autoSkip: true, maxRotation: 0 },
            grid: { display: false } }
        }
      }
    });
    registry.set(canvasId, chart);
  }

  function renderBarChart(canvasId, { labels, values, details = [], isMoney = false }) {
    const c = document.getElementById(canvasId);
    if (!c || !window.Chart) return;
    destroyChart(canvasId);

    const chart = new window.Chart(c, {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          label: 'Transaksi',
          data: values,
          backgroundColor: BLUE, hoverBackgroundColor: '#3f6ea8',
          borderRadius: 6, maxBarThickness: 22
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(255,255,255,.98)',
            titleColor: '#2f382e', bodyColor: '#586054',
            borderColor: '#e8e4dc', borderWidth: 1,
            padding: 11, cornerRadius: 10, displayColors: false,
            titleFont: { family: FONT_FAMILY, size: 11, weight: '600' },
            bodyFont:  { family: FONT_FAMILY, size: 10 },
            callbacks: {
              title: (items) => details[items[0].dataIndex]?.title || labels[items[0].dataIndex],
              label: (item) => {
                const d = details[item.dataIndex];
                if (!d) return `${item.formattedValue}`;
                return d.rows.map(([k, v]) => `${k}: ${v}`);
              }
            }
          }
        },
        scales: {
          y: { beginAtZero: true,
            ticks: { color: '#92998f', font: { family: FONT_FAMILY, size: 10 }, callback: (v) => compactAxis(v, isMoney) },
            grid: { color: '#edf0eb', drawBorder: false } },
          x: { ticks: { color: '#92998f', font: { family: FONT_FAMILY, size: 10 } }, grid: { display: false } }
        }
      }
    });
    registry.set(canvasId, chart);
  }

  function destroyAllCharts() {
    for (const id of [...registry.keys()]) destroyChart(id);
  }

  // ==========================================================================
  // VIEWS
  // ==========================================================================
  function canvasVisible(id) {
    const c = $(id);
    return !!c && c.offsetParent !== null;
  }

  function paymentLabel(method) {
    return ({ cash: 'Cash', qris: 'QRIS', online: 'Online' })[
      String(method || '').toLowerCase()
    ] || 'Tidak diketahui';
  }

  function computeTotals(state) {
    const { sales, saleItems, expenses, purchases } = state.period;
    const revenue = sales.reduce((a, s) => a + Number(s.total || 0), 0);
    const cogs = saleItems.reduce(
      (a, i) => a + Number(i.unit_cost || 0) * Number(i.quantity || 0), 0
    );
    const expenseTotal = expenses.reduce((a, x) => a + Number(x.amount || 0), 0);
    const purchaseTotal = purchases.reduce((a, x) => a + Number(x.amount || 0), 0);
    const profit = revenue - cogs - expenseTotal;
    const qty = saleItemUnitCount(saleItems);
    const avg = sales.length ? revenue / sales.length : 0;
    return { revenue, cogs, expenseTotal, purchaseTotal, profit, qty, avg };
  }

  function renderRevenueTrend(state, canvasId) {
    if (!canvasVisible(canvasId)) return;
    const buckets = buildRevenueBuckets(state.period.sales, state.period.saleItems, state.range);
    const labels  = buckets.map(b => b.label);
    const values  = buckets.map(b => b.revenue);
    const details = buckets.map(b => ({
      title: b.from === b.to ? b.from : `${b.from} sampai ${b.to}`,
      rows: [
        ['Omzet', money(b.revenue)],
        ['Transaksi', num(b.transactions)],
        ['Item terjual', num(b.units)],
        ['Rata-rata transaksi', money(b.avg)]
      ]
    }));
    renderLineChart(canvasId, { labels, values, details, isMoney: true });
  }

  function renderHoursChart(state) {
    if (!canvasVisible('hourChart')) return;
    const bins = Array.from({ length: 18 }, (_, i) => ({
      hour: i + 5, count: 0, revenue: 0, items: 0
    }));

    const itemsBySale = new Map();
    for (const it of state.period.saleItems) {
      const k = String(it.sale_id);
      if (!itemsBySale.has(k)) itemsBySale.set(k, []);
      itemsBySale.get(k).push(it);
    }
    for (const s of state.period.sales) {
      const h = new Date(s.sold_at).getHours();
      if (h < 5 || h > 22) continue;
      const b = bins[h - 5];
      b.count++;
      b.revenue += Number(s.total || 0);
      for (const it of itemsBySale.get(String(s.id)) || []) {
        if (String(it.product_name || '').startsWith('__KB_PACKAGE_HEADER__:')) continue;
        b.items += Number(it.quantity || 0);
      }
    }

    renderBarChart('hourChart', {
      labels: bins.map(b => b.hour % 2 === 1 ? '' : String(b.hour).padStart(2, '0')),
      values: bins.map(b => b.count),
      details: bins.map(b => ({
        title: `${String(b.hour).padStart(2, '0')}:00–${String(b.hour + 1).padStart(2, '0')}:00`,
        rows: [['Transaksi', num(b.count)], ['Omzet', money(b.revenue)], ['Item terjual', num(b.items)]]
      }))
    });
  }

  function renderOverview(state) {
    const t = computeTotals(state);
    setText('kpiRevenue', money(t.revenue));
    setText('kpiTransactions', num(state.period.sales.length));
    setText('kpiProfit', money(t.profit));

    renderRevenueTrend(state, 'revenueChart');
    renderPaymentDonut(state, 'overview');
    renderBestProducts(state);
    renderProductionSummary(state);
  }

  function renderBestProducts(state) {
    const rows = aggregateByKey(
      revenueRowsFromItems(state.period.saleItems, state.master.products)
    ).sort((a, b) => b.revenue - a.revenue);

    const el = $('bestProducts');
    if (!el) return;
    el.innerHTML = rows.slice(0, 5).map((x, i) => `
      <div class="rank-item">
        <div class="rank-num">${i + 1}</div>
        <div class="rank-name"><b>${esc(x.name)}</b><small>${num(x.qty)} unit/paket terjual</small></div>
        <div class="rank-value">${money(x.revenue)}<small>Omzet</small></div>
      </div>`).join('')
      || '<p class="muted small">Belum ada penjualan.</p>';
  }

  function renderProductionSummary(state) {
    const el = $('overviewProductionSummary');
    if (!el) return;

    const combos = state.master.combos.filter(c => c.is_active !== false);
    const comboMoves = state.period.movements.filter(m => m.movement_type === 'combo');
    const bonusMoves = state.period.movements.filter(m => m.movement_type === 'bonus');
    const comboQty = comboMoves.reduce((a, m) => a + Math.abs(Number(m.quantity || 0)), 0);
    const bonusQty = bonusMoves.reduce((a, m) => a + Math.abs(Number(m.quantity || 0)), 0);

    const byProduct = new Map();
    for (const m of comboMoves) {
      const p = state.master.products.find(x => String(x.id) === String(m.product_id));
      const key = p?.name || 'Produk';
      byProduct.set(key, (byProduct.get(key) || 0) + Math.abs(Number(m.quantity || 0)));
    }
    const top = [...byProduct.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);

    const topHtml = top.length
      ? `<div class="overview-production-list">${top.map(([n, q]) =>
          `<div><span>${esc(n)}</span><b>${num(q)} unit</b></div>`
        ).join('')}</div>`
      : '<p class="muted small">Belum ada mutasi produksi atau pemakaian bahan pada periode ini.</p>';

    el.innerHTML = `
      <div class="overview-mini-stats">
        <div><b>${num(combos.length)}</b><span>Resep combo aktif</span></div>
        <div><b>${num(comboQty)}</b><span>Unit mutasi produksi</span></div>
        <div><b>${num(bonusQty)}</b><span>Unit bonus tercatat</span></div>
      </div>
      ${topHtml}`;
  }

  const paymentState = { page: 1, pageSize: 20, method: 'all', search: '' };
  function getPaymentState()      { return paymentState; }
  function setPaymentState(patch) { Object.assign(paymentState, patch); }
  function resetPaymentPage()     { paymentState.page = 1; }

  function renderPaymentDonut(state, key) {
    const { sales } = state.period;
    const sum = (m) => sales
      .filter(s => String(s.payment_method || '').toLowerCase() === m)
      .reduce((a, s) => a + Number(s.total || 0), 0);
    const cash = sum('cash');
    const qris = sum('qris');
    const online = sum('online');
    const total = cash + qris + online;

    const donutEl  = document.querySelector(`[data-donut="${key}"]`);
    const legendEl = document.querySelector(`[data-legend="${key}"]`);
    if (!donutEl || !legendEl) return;

    const cashPct = total ? (cash / total) * 100 : 0;
    const qrisEnd = total ? ((cash + qris) / total) * 100 : 0;
    donutEl.style.background =
      `conic-gradient(#df7b3d 0 ${cashPct}%, #5488c7 ${cashPct}% ${qrisEnd}%, #d8ddd6 ${qrisEnd}% 100%)`;
    donutEl.title = `Cash ${money(cash)} · QRIS ${money(qris)} · Online ${money(online)}`;
    const b = donutEl.querySelector('b');
    if (b) b.textContent = money(total);

    const pct = (v) => (total ? (v / total * 100).toFixed(1) : 0);
    legendEl.innerHTML = `
      <span><i class="cash"></i> Cash <b>${pct(cash)}% · ${money(cash)}</b></span>
      <span><i class="qris"></i> QRIS <b>${pct(qris)}% · ${money(qris)}</b></span>
      <span><i class="other"></i> Online <b>${pct(online)}% · ${money(online)}</b></span>`;
  }

  function renderSalesView(state) {
    const t = computeTotals(state);
    setText('salesRevenue',   money(t.revenue));
    setText('salesCount',     num(state.period.sales.length));
    setText('avgTransaction', money(t.avg));
    setText('itemsSold',      num(t.qty));

    renderRevenueTrend(state, 'salesChart');
    renderHoursChart(state);

    const rows = aggregateByKey(
      revenueRowsFromItems(state.period.saleItems, state.master.products)
    ).sort((a, b) => b.revenue - a.revenue);

    const tbody = $('salesRows');
    if (!tbody) return;
    tbody.innerHTML = rows.map(x => `
      <tr>
        <td>${esc(x.name)}</td>
        <td>${esc(x.category)}</td>
        <td>${num(x.qty)}</td>
        <td>${money(x.revenue)}</td>
        <td>${money(x.revenue - x.cost)}</td>
      </tr>`).join('')
      || '<tr><td colspan="5">Belum ada transaksi pada periode ini.</td></tr>';
  }

  function renderProductsView(state) {
    const products = state.master.products;
    const rows = aggregateByKey(revenueRowsFromItems(state.period.saleItems, products));
    const totalRev = rows.reduce((a, r) => a + r.revenue, 0);

    const comboIds = new Set(state.master.combos.map(c => String(c.product_id)));
    let comboRev = 0;
    for (const r of rows) {
      if (r.isPackage) continue;
      const prod = products.find(p => String(p.id) === String(r.product_id));
      if (comboIds.has(String(r.product_id)) || prod?.is_combo) comboRev += r.revenue;
    }

    setText('productActiveKpi', num(products.filter(p => p.is_active !== false).length));
    const cats = new Set(products.map(p => p.category || 'Lainnya'));
    if (rows.some(r => r.isPackage)) cats.add('Paket');
    setText('categoryCountKpi', num(cats.size));

    const best = rows.slice().sort((a, b) => b.revenue - a.revenue);
    setText('topProductKpi', best[0]?.name || '—');
    setText('comboShareKpi', (totalRev ? (comboRev / totalRev * 100).toFixed(1) : '0.0') + '%');

    const categoryRev = {};
    for (const r of rows) categoryRev[r.category] = (categoryRev[r.category] || 0) + r.revenue;
    const catSorted = Object.entries(categoryRev).sort((a, b) => b[1] - a[1]);

    const catEl = $('categoryBars');
    if (catEl) {
      catEl.innerHTML = catSorted.map(([name, v]) => `
        <div class="hbar-row" title="${esc(name)} · ${money(v)} omzet">
          <b>${esc(name)}</b>
          <div class="hbar-track"><div class="hbar-fill" style="width:${totalRev ? (v / totalRev * 100) : 0}%"></div></div>
          <strong>${totalRev ? (v / totalRev * 100).toFixed(1) : 0}%</strong>
        </div>`).join('')
        || '<p class="muted small">Belum ada penjualan.</p>';
    }

    const byProfit = rows.slice()
      .sort((a, b) => (b.revenue - b.cost) - (a.revenue - a.cost))
      .slice(0, 3);
    const profitEl = $('profitProducts');
    if (profitEl) {
      profitEl.innerHTML = byProfit.map((x, i) => `
        <div class="rank-item">
          <div class="rank-num">${i + 1}</div>
          <div class="rank-name">
            <b>${esc(x.name)}</b>
            <small>Margin ${x.revenue ? (100 * (x.revenue - x.cost) / x.revenue).toFixed(1) : 0}%</small>
          </div>
          <div class="rank-value">${money(x.revenue - x.cost)}</div>
        </div>`).join('')
        || '<p class="muted small">Belum ada data penjualan.</p>';
    }

    const tbody = $('categoryRows');
    if (tbody) {
      tbody.innerHTML = rows.map(x => `
        <tr>
          <td>${esc(x.name)}</td>
          <td>${esc(x.category)}</td>
          <td>${num(x.qty)}</td>
          <td>${money(x.revenue)}</td>
          <td>${money(x.cost)}</td>
          <td>${money(x.revenue - x.cost)}</td>
        </tr>`).join('')
        || '<tr><td colspan="6">Belum ada data.</td></tr>';
    }
  }

  function renderInventoryView(state) {
    const products = state.master.products;
    const movements = state.period.movements;

    setText('activeProducts', num(products.filter(p => p.is_active !== false).length));
    const damaged = movements
      .filter(m => ['damaged', 'sale_damage'].includes(m.movement_type))
      .reduce((a, m) => a + Math.abs(Number(m.quantity || 0)), 0);
    setText('damagedCount', num(damaged) + ' item');
    setText('movementCount', num(movements.length));

    const tbody = $('stockRows');
    if (!tbody) return;
    tbody.innerHTML = products
      .filter(p => p.is_active !== false)
      .map(p => `<tr><td>${esc(p.name)}</td><td>${num(p.stock)} unit</td></tr>`)
      .join('')
      || '<tr><td colspan="2">Belum ada produk.</td></tr>';
  }

  function renderProductionView(state) {
    const products = state.master.products;
    const combos = state.master.combos;
    const movements = state.period.movements;
    const items = state.period.saleItems;

    const activeCombos = combos.filter(c => c.is_active !== false);
    setText('comboProductCount', num(activeCombos.length));

    const comboMoves = movements.filter(m => m.movement_type === 'combo');
    const bonusMoves = movements.filter(m => m.movement_type === 'bonus');
    setText('comboMovementQty', num(comboMoves.reduce((a, m) => a + Math.abs(Number(m.quantity || 0)), 0)));
    setText('bonusMovementQty', num(bonusMoves.reduce((a, m) => a + Math.abs(Number(m.quantity || 0)), 0)));
    setText('comboCostEstimate', '—');

    const revenueRows = revenueRowsFromItems(items, products);
    const rows = combos.map(c => {
      const related = revenueRows.filter(r => String(r.product_id) === String(c.product_id));
      return {
        name: c.name,
        qty: related.reduce((a, r) => a + r.qty, 0),
        revenue: related.reduce((a, r) => a + r.revenue, 0)
      };
    }).sort((a, b) => b.revenue - a.revenue);

    const maxRev = rows[0]?.revenue || 1;
    const comboEl = $('comboBars');
    if (comboEl) {
      comboEl.innerHTML = rows.map(x => `
        <div class="hbar-row" title="${esc(x.name)} · ${num(x.qty)} terjual · ${money(x.revenue)} omzet">
          <b>${esc(x.name)}</b>
          <div class="hbar-track"><div class="hbar-fill" style="width:${Math.max(1, x.revenue / maxRev * 100)}%"></div></div>
          <strong>${num(x.qty)}</strong>
        </div>`).join('')
        || '<p class="muted small">Belum ada resep combo.</p>';
    }

    const recipeEl = $('recipeList');
    if (recipeEl) {
      const normalized = state.master.comboItems || [];
      recipeEl.innerHTML = combos.map(c => {
        const rel = normalized.filter(x => String(x.combo_id) === String(c.id));
        let recipe = rel.map(x => ({ id: x.product_id, qty: x.quantity }));
        if (!recipe.length && Array.isArray(c.ingredients)) {
          recipe = c.ingredients.map(x => ({ id: x.product_id || x.id, qty: x.qty || x.quantity }));
        }
        const parts = recipe.map(x => {
          const name = products.find(p => String(p.id) === String(x.id))?.name || 'Bahan';
          return `${esc(name)} ×${num(x.qty)}`;
        }).join(' + ');
        const outputName = products.find(p => String(p.id) === String(c.product_id))?.name || 'Produk combo';
        return `<div><b>${esc(c.name)}</b><span>→</span><strong>${esc(outputName)}</strong></div>
                <small>${parts || 'Resep belum terbaca'}</small>`;
      }).join('')
        || '<p class="muted small">Belum ada resep combo.</p>';
    }
  }

  function renderFinanceView(state) {
    const t = computeTotals(state);
    setText('financeRevenue',  money(t.revenue));
    setText('financeCOGS',     money(t.cogs));
    setText('financeExpenses', money(t.expenseTotal));
    setText('financeProfit',   money(t.profit));
    setText('purchaseTotal',   money(t.purchaseTotal));

    const summaryEl = $('financeSummaryLines');
    if (summaryEl) {
      summaryEl.innerHTML = `
        <div><span>Omzet penjualan</span><b>${money(t.revenue)}</b></div>
        <div><span>Harga pokok penjualan (HPP)</span><b>− ${money(t.cogs)}</b></div>
        <div><span>Laba kotor</span><b>${money(t.revenue - t.cogs)}</b></div>
        <div><span>Biaya operasional</span><b>− ${money(t.expenseTotal)}</b></div>
        <div class="total"><span>Estimasi laba bersih</span><b>${money(t.profit)}</b></div>`;
    }

    const groupBy = (list, key) => {
      const out = {};
      for (const x of list) {
        const k = x[key] || 'Lainnya';
        out[k] = (out[k] || 0) + Number(x.amount || 0);
      }
      return out;
    };

    const expEl = $('expenseBreakdown');
    if (expEl) {
      const groups = groupBy(state.period.expenses, 'category');
      const lines = Object.entries(groups)
        .map(([k, v]) => `<div><span>${esc(k)}</span><b>${money(v)}</b></div>`).join('');
      expEl.innerHTML = (lines || '<div><span>Belum ada biaya</span><b>Rp0</b></div>')
        + `<div class="total"><span>Total biaya operasional</span><b>${money(t.expenseTotal)}</b></div>`;
    }

    const purEl = $('purchaseBreakdown');
    if (purEl) {
      const groups = groupBy(state.period.purchases, 'category');
      const lines = Object.entries(groups)
        .map(([k, v]) => `<div><span>${esc(k)}</span><b>${money(v)}</b></div>`).join('');
      purEl.innerHTML = (lines || '<div><span>Belum ada pembelian</span><b>Rp0</b></div>')
        + `<div class="total"><span>Total pembelian bahan</span><b>${money(t.purchaseTotal)}</b></div>`;
    }
  }

  function renderAccountingView(state) {
    const t = computeTotals(state);
    setText('accountingRevenueKpi',  money(t.revenue));
    setText('accountingGrossKpi',    money(t.revenue - t.cogs));
    setText('accountingExpensesKpi', money(t.expenseTotal));
    setText('accountingProfitKpi',   money(t.profit));

    const incomeEl = $('incomeStatement');
    if (incomeEl) {
      incomeEl.innerHTML = `
        <div><span>Penjualan bersih</span><b>${money(t.revenue)}</b></div>
        <div><span>Harga pokok penjualan (HPP)</span><b>− ${money(t.cogs)}</b></div>
        <div><span><b>Laba kotor</b></span><b>${money(t.revenue - t.cogs)}</b></div>
        <div><span>Beban operasional</span><b>− ${money(t.expenseTotal)}</b></div>
        <div class="total"><span>Laba bersih estimasi</span><b>${money(t.profit)}</b></div>`;
    }

    const cashEl = $('cashFlow');
    if (cashEl) {
      cashEl.innerHTML = `
        <div><span>Penerimaan penjualan</span><b>${money(t.revenue)}</b></div>
        <div><span>Belanja bahan (arus kas)</span><b>− ${money(t.purchaseTotal)}</b></div>
        <div><span>Biaya operasional</span><b>− ${money(t.expenseTotal)}</b></div>
        <div class="total"><span>Arus kas sederhana*</span><b>${money(t.revenue - t.expenseTotal - t.purchaseTotal)}</b></div>`;
    }
  }

  function renderPaymentsView(state) {
    const { sales } = state.period;
    const sum = (m) => sales
      .filter(s => String(s.payment_method || '').toLowerCase() === m)
      .reduce((a, s) => a + Number(s.total || 0), 0);

    const cash = sum('cash');
    const qris = sum('qris');
    const online = sum('online');
    const total = cash + qris + online;

    setText('paymentTotal',    money(total));
    setText('paymentTxnCount', num(sales.length) + ' transaksi');
    setText('cashTotal',       money(cash));
    setText('qrisTotal',       money(qris));
    setText('onlineTotal',     money(online));
    setText('onlineTxnCount',  num(
      sales.filter(s => String(s.payment_method || '').toLowerCase() === 'online').length
    ) + ' transaksi');

    renderPaymentDonut(state, 'payments');

    const cashSummary = $('cashSessionSummary');
    if (cashSummary) {
      const closed = state.period.sessions.filter(s => s.status === 'closed');
      const lastClosed = closed.slice().sort(
        (a, b) => String(b.closed_at || '').localeCompare(String(a.closed_at || ''))
      )[0];
      cashSummary.innerHTML = `
        <div><span>Kas penutupan terakhir</span><b>${lastClosed ? money(lastClosed.closing_cash || 0) : '—'}</b></div>
        <div><span>Sesi ditutup</span><b>${num(closed.length)}</b></div>`;
    }

    renderPaymentTransactions(state);
  }

  function renderPaymentTransactions(state) {
    const tbody = $('paymentTxnRows');
    if (!tbody) return;

    const { sales, saleItems } = state.period;

    const itemsBySale = new Map();
    for (const it of saleItems) {
      const k = String(it.sale_id);
      if (!itemsBySale.has(k)) itemsBySale.set(k, []);
      itemsBySale.get(k).push(it);
    }

    const filtered = sales.slice()
      .sort((a, b) => String(b.sold_at).localeCompare(String(a.sold_at)))
      .filter(s => paymentState.method === 'all' ||
        String(s.payment_method || '').toLowerCase() === paymentState.method)
      .filter(s => {
        if (!paymentState.search) return true;
        const its = itemsBySale.get(String(s.id)) || [];
        const hay = [
          s.transaction_code, s.payment_method, s.total, s.sold_at,
          saleItemsSearchText(its)
        ].join(' ').toLowerCase();
        return hay.includes(paymentState.search);
      });

    const totalPages = Math.max(1, Math.ceil(filtered.length / paymentState.pageSize));
    paymentState.page = Math.min(Math.max(1, paymentState.page), totalPages);
    const start = (paymentState.page - 1) * paymentState.pageSize;
    const visible = filtered.slice(start, start + paymentState.pageSize);

    tbody.innerHTML = visible.map(s => {
      const its = itemsBySale.get(String(s.id)) || [];
      const qty = saleItemUnitCount(its);
      const time = s.sold_at ? new Date(s.sold_at).toLocaleString('id-ID') : '—';
      const grouped = groupedSaleItems(its);

      const normal = grouped.products.map(i => `
        <div>
          <span>${esc(i.product_name || 'Produk')} × ${num(i.quantity)}</span>
          <strong>${money(i.line_total)}</strong>
        </div>`).join('');
      const packages = grouped.packages.map(packageDetailMarkup).join('');
      const hasDetail = normal || packages;

      return `
        <tr>
          <td>${esc(time)}</td>
          <td>${esc(s.transaction_code || String(s.id).slice(0, 8))}</td>
          <td>${paymentLabel(s.payment_method)}</td>
          <td>${num(qty)} unit</td>
          <td>${money(s.total)}</td>
          <td><button type="button" class="text-btn txn-detail-btn" data-sale="${esc(s.id)}">Lihat detail</button></td>
        </tr>
        <tr class="txn-detail-row" id="txn-detail-${esc(s.id)}" hidden>
          <td colspan="6">
            <div class="txn-detail-box">
              <b>Barang dalam transaksi</b>
              ${hasDetail ? normal + packages : '<small>Tidak ada rincian item untuk transaksi ini.</small>'}
              <div class="txn-detail-total">
                <span>Subtotal / diskon</span>
                <b>${money(s.subtotal)} / ${money(s.discount)}</b>
              </div>
              <div class="txn-detail-total">
                <span>Total dibayar · ${paymentLabel(s.payment_method)}</span>
                <b>${money(s.total)}</b>
              </div>
            </div>
          </td>
        </tr>`;
    }).join('') || `<tr><td colspan="6">${
      sales.length
        ? 'Tidak ada transaksi yang cocok dengan filter.'
        : 'Belum ada transaksi pada periode ini.'
    }</td></tr>`;

    renderPaymentPagination(filtered.length, totalPages);
  }

  function renderPaymentPagination(total, totalPages) {
    const el = $('paymentPagination');
    if (!el) return;

    if (!total) {
      el.innerHTML = '<span class="pagination-count">0 transaksi</span>';
      return;
    }

    const pages = new Set([1, totalPages]);
    const first = paymentState.page <= 2 ? 1 : paymentState.page - 1;
    const last = paymentState.page <= 2
      ? Math.min(3, totalPages)
      : Math.min(totalPages, paymentState.page + 1);
    for (let p = first; p <= last; p++) pages.add(p);

    const ordered = [...pages].sort((a, b) => a - b);
    let buttons = '';
    let prev = 0;
    for (const p of ordered) {
      if (prev && p - prev > 1) buttons += '<span class="pagination-ellipsis">…</span>';
      buttons += `<button type="button" class="page-btn ${p === paymentState.page ? 'active' : ''}" data-page="${p}" aria-current="${p === paymentState.page ? 'page' : 'false'}">${p}</button>`;
      prev = p;
    }

    const from = (paymentState.page - 1) * paymentState.pageSize + 1;
    const to = Math.min(paymentState.page * paymentState.pageSize, total);

    el.innerHTML = `
      <span class="pagination-count">Menampilkan ${num(from)}–${num(to)} dari ${num(total)} transaksi</span>
      <div class="pagination-buttons">
        <button type="button" class="page-btn page-prev" data-page="${paymentState.page - 1}" ${paymentState.page <= 1 ? 'disabled' : ''}>‹ Sebelumnya</button>
        ${buttons}
        <button type="button" class="page-btn page-next" data-page="${paymentState.page + 1}" ${paymentState.page >= totalPages ? 'disabled' : ''}>Selanjutnya ›</button>
      </div>`;
  }

  function renderOperationsView(state) {
    const { sessions, sales, movements } = state.period;

    const salesBySession = new Map();
    for (const s of sales) {
      const k = String(s.session_id || '');
      if (!salesBySession.has(k)) salesBySession.set(k, []);
      salesBySession.get(k).push(s);
    }

    const sorted = sessions.slice().sort((a, b) => {
      const d = String(b.business_date || '').localeCompare(String(a.business_date || ''));
      return d || String(b.opened_at || '').localeCompare(String(a.opened_at || ''));
    });

    const dailyTotals = new Map();
    for (const s of sorted) {
      const day = String(s.business_date || '');
      if (!dailyTotals.has(day)) dailyTotals.set(day, { revenue: 0, achieved: false });
      const agg = dailyTotals.get(day);
      const own = salesBySession.get(String(s.id)) || [];
      const ownRev = own.reduce((sum, x) => sum + Number(x.total || 0), 0);
      agg.revenue += ownRev;
      const target = Number(s.daily_target || 0);
      if (target > 0 && ownRev >= target) agg.achieved = true;
    }

    const openDays   = dailyTotals.size;
    const targetDays = [...dailyTotals.values()].filter(x => x.achieved).length;
    const dailyRev   = [...dailyTotals.values()].reduce((a, x) => a + x.revenue, 0);
    const waste = movements
      .filter(m => ['damaged', 'sale_damage'].includes(m.movement_type))
      .reduce((a, m) => a + Math.abs(Number(m.quantity || 0)), 0);

    setText('openDaysKpi',     num(openDays) + ' hari');
    setText('targetDaysKpi',   num(targetDays) + ' hari');
    setText('dailyAverageKpi', money(openDays ? dailyRev / openDays : 0));
    setText('wasteKpi',        num(waste) + ' item');

    const tbody = $('operationsRows');
    if (!tbody) return;

    tbody.innerHTML = sorted.map(session => {
      const own = salesBySession.get(String(session.id)) || [];
      const revenue = own.reduce((a, s) => a + Number(s.total || 0), 0);
      const target = Number(session.daily_target || 0);
      const result = target > 0
        ? (revenue >= target ? 'Target tercapai' : 'Belum tercapai')
        : 'Target belum diatur';
      const opened = session.opened_at
        ? new Date(session.opened_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
        : '—';
      const closed = session.closed_at
        ? new Date(session.closed_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
        : 'Belum tutup';
      const date = session.business_date
        ? new Date(String(session.business_date).slice(0, 10) + 'T12:00:00')
            .toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })
        : '—';
      const status = session.status === 'closed' ? 'Ditutup' : 'Masih buka';

      return `<tr>
        <td>${esc(date)}<small class="muted" style="display:block;font-size:8px;margin-top:3px">${esc(status)}</small></td>
        <td>${esc(opened)}</td>
        <td>${esc(closed)}</td>
        <td>${target > 0 ? money(target) : '—'}</td>
        <td><b>${money(revenue)}</b><small class="muted" style="display:block;font-size:8px;margin-top:3px">${num(own.length)} transaksi</small></td>
        <td>${esc(result)}</td>
        <td><button type="button" class="text-btn session-report-btn" data-session="${esc(session.id)}">Lihat laporan</button></td>
      </tr>`;
    }).join('') || '<tr><td colspan="7">Belum ada sesi buka-tutup toko pada periode ini.</td></tr>';
  }

  function renderAll(state) {
    renderOverview(state);
    renderSalesView(state);
    renderProductsView(state);
    renderInventoryView(state);
    renderProductionView(state);
    renderFinanceView(state);
    renderAccountingView(state);
    renderPaymentsView(state);
    renderOperationsView(state);
  }

  function renderChartsForView(viewName, state) {
    if (viewName === 'overview') {
      renderRevenueTrend(state, 'revenueChart');
    } else if (viewName === 'sales') {
      renderRevenueTrend(state, 'salesChart');
      renderHoursChart(state);
    }
  }

  // ==========================================================================
  // SESSION REPORT
  // ==========================================================================
  function openSessionReport(sessionId, state) {
    const session = state.period.sessions.find(x => String(x.id) === String(sessionId));
    if (!session) return;

    const modal   = $('sessionReportModal');
    const content = $('sessionReportContent');
    if (!modal || !content) return;

    const products = state.master.products;
    const date     = String(session.business_date || '');

    const sales = state.period.sales
      .filter(x => String(x.session_id) === String(session.id))
      .sort((a, b) => String(a.sold_at).localeCompare(String(b.sold_at)));

    const saleIds = new Set(sales.map(x => String(x.id)));
    const items   = state.period.saleItems.filter(i => saleIds.has(String(i.sale_id)));
    const movements = state.period.movements.filter(m => String(m.session_id || '') === String(session.id));
    const expenses  = state.period.expenses.filter(x =>
      String(x.session_id || '') === String(session.id) ||
      (!x.session_id && String(x.expense_date || '') === date));
    const purchases = state.period.purchases.filter(x => String(x.purchase_date || '') === date);

    const revenue       = sales.reduce((a, s) => a + Number(s.total || 0), 0);
    const cogs          = items.reduce((a, i) => a + Number(i.unit_cost || 0) * Number(i.quantity || 0), 0);
    const grossProfit   = revenue - cogs;
    const expenseTotal  = expenses.reduce((a, x) => a + Number(x.amount || 0), 0);
    const purchaseTotal = purchases.reduce((a, x) => a + Number(x.amount || 0), 0);

    const bonusMovements = movements.filter(m => m.movement_type === 'bonus');
    const bonusQty       = bonusMovements.reduce((a, m) => a + Math.abs(Number(m.quantity || 0)), 0);
    const manualBonus    = bonusMovements.filter(m =>
      !String(m.note || '').trim().toLowerCase().startsWith('bonus paket '));
    const bonusCost      = manualBonus.reduce((a, m) => {
      const p = products.find(pp => String(pp.id) === String(m.product_id));
      return a + Math.abs(Number(m.quantity || 0)) * Number(p?.cost_price || 0);
    }, 0);

    const totalItems = saleItemUnitCount(items);
    const netProfit  = grossProfit - expenseTotal - bonusCost;

    const paymentRows = ['cash', 'qris', 'online'].map(method => {
      const list = sales.filter(s => String(s.payment_method || '').toLowerCase() === method);
      return { method, count: list.length, total: list.reduce((a, s) => a + Number(s.total || 0), 0) };
    });

    const half = {};
    for (const s of sales) {
      const d = new Date(s.sold_at);
      if (Number.isNaN(d.getTime())) continue;
      d.setMinutes(d.getMinutes() < 30 ? 0 : 30, 0, 0);
      const slot = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false });
      const row = half[slot] || (half[slot] = { count: 0, revenue: 0, items: 0 });
      row.count++;
      row.revenue += Number(s.total || 0);
      row.items += saleItemUnitCount(items.filter(i => String(i.sale_id) === String(s.id)));
    }

    const perProduct = {};
    for (const r of revenueRowsFromItems(items, products)) {
      const x = perProduct[r.key] || (perProduct[r.key] = { name: r.name, category: r.category, qty: 0, revenue: 0, cost: 0 });
      x.qty += r.qty; x.revenue += r.revenue; x.cost += r.cost;
    }

    const plan = session.daily_plan && typeof session.daily_plan === 'object' ? session.daily_plan : {};
    const stockRows = products.map(p => {
      const planQty = Number(plan[p.id] ?? 0);
      const logs = movements.filter(m => String(m.product_id) === String(p.id));
      const sum = (types) => logs
        .filter(m => types.includes(m.movement_type))
        .reduce((a, m) => a + Math.abs(Number(m.quantity || 0)), 0);

      const sold = items
        .filter(i => String(i.product_id) === String(p.id))
        .reduce((a, i) => a + Number(i.quantity || 0), 0);
      const produced = logs
        .filter(m => m.movement_type === 'combo' && String(m.note || '').toLowerCase().startsWith('hasil produksi'))
        .reduce((a, m) => a + Math.abs(Number(m.quantity || 0)), 0);

      return {
        product: p, planQty, produced, sold,
        saleAdded:   sum(['sale_add']),
        saleReduced: sum(['sale_reduce']),
        damaged:     sum(['damaged', 'sale_damage']),
        bonus:       sum(['bonus']),
        remaining:   Math.max(0, planQty - sold)
      };
    });

    const movementGroups = new Map();
    for (const m of movements.filter(mm => mm.movement_type === 'combo')) {
      const product = products.find(p => String(p.id) === String(m.product_id));
      const note = String(m.note || '').replace(/^(Bahan produksi|Hasil produksi)\s*/i, '').trim() || 'Produksi combo';
      const key = [m.movement_type, m.product_id, note].join('|');
      if (!movementGroups.has(key)) {
        movementGroups.set(key, {
          name: product?.name || 'Produk',
          note,
          isOutput: String(m.note || '').toLowerCase().startsWith('hasil produksi'),
          qty: 0, count: 0
        });
      }
      const x = movementGroups.get(key);
      x.qty += Math.abs(Number(m.quantity || 0));
      x.count++;
    }

    const paymentLines = paymentRows.map(x =>
      `<div><span>${paymentLabel(x.method)} <small class="report-muted">${num(x.count)} transaksi</small></span><b>${money(x.total)}</b></div>`
    ).join('');

    const slots = Object.entries(half)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([slot, x]) => {
        const [h, m] = slot.split(':').map(Number);
        const end = new Date(2000, 0, 1, h, m + 30).toTimeString().slice(0, 5);
        return `<tr><td>${slot}–${end}</td><td>${num(x.count)}</td><td>${num(x.items)}</td><td>${money(x.revenue)}</td></tr>`;
      }).join('') || '<tr><td colspan="4">Belum ada transaksi.</td></tr>';

    const productRows = Object.values(perProduct)
      .sort((a, b) => b.revenue - a.revenue)
      .map(x => `<tr>
        <td>${esc(x.name)}</td>
        <td>${esc(x.category)}</td>
        <td>${num(x.qty)}</td>
        <td>${money(x.revenue)}</td>
        <td>${money(x.cost)}</td>
        <td>${money(x.revenue - x.cost)}</td>
      </tr>`).join('') || '<tr><td colspan="6">Belum ada penjualan.</td></tr>';

    const stockHtml = stockRows.map(x => `<tr>
      <td>${esc(x.product.name)}</td>
      <td>${num(x.produced)}</td>
      <td>${num(x.planQty)}</td>
      <td>${num(x.sold)}</td>
      <td>${num(x.saleAdded)}</td>
      <td>${num(x.saleReduced)}</td>
      <td>${num(x.damaged)}</td>
      <td>${num(x.bonus)}</td>
      <td><b>${num(x.remaining)}</b></td>
    </tr>`).join('') || '<tr><td colspan="9">Belum ada produk.</td></tr>';

    const productionRows = [...movementGroups.values()].map(x => `<tr>
      <td>${x.isOutput ? 'Hasil produksi' : 'Bahan digunakan'}</td>
      <td>${esc(x.name)}</td>
      <td>${esc(x.note)}</td>
      <td>${num(x.qty)} unit</td>
      <td>${num(x.count)}</td>
    </tr>`).join('') || '<tr><td colspan="5">Belum ada catatan produksi/pemakaian combo pada sesi ini.</td></tr>';

    const expenseRows = expenses.map(x => `<tr>
      <td>${esc(x.category || 'Lainnya')}</td>
      <td>${esc(x.description || 'Biaya operasional')}</td>
      <td>${money(x.amount)}</td>
    </tr>`).join('') || '<tr><td colspan="3">Belum ada biaya operasional pada sesi/tanggal ini.</td></tr>';

    const purchaseRows = purchases.map(x => `<tr>
      <td>${esc(x.material_name || 'Bahan')}</td>
      <td>${esc(x.category || 'Lainnya')}</td>
      <td>${x.quantity == null ? '—' : num(x.quantity) + ' ' + esc(x.unit || 'unit')}</td>
      <td>${money(x.amount)}</td>
      <td>${esc(x.notes || '—')}</td>
    </tr>`).join('') || '<tr><td colspan="5">Belum ada catatan belanja bahan pada tanggal ini.</td></tr>';

    const transactionRows = sales.map(s => {
      const its = items.filter(i => String(i.sale_id) === String(s.id));
      const grouped = groupedSaleItems(its);
      const ordinary = grouped.products.map(row => `
        <div class="report-item-line">
          <span>${esc(row.product_name || 'Produk')} × ${num(row.quantity)}</span>
          <b>${money(row.line_total)}</b>
        </div>`).join('');
      const packages = grouped.packages.map(packageDetailMarkup).join('');
      const display  = ordinary + packages || '<span class="muted">Rincian item tidak tersedia.</span>';
      const time = s.sold_at ? new Date(s.sold_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '—';
      return `<tr>
        <td>${time}</td>
        <td>${esc(s.transaction_code || String(s.id).slice(0, 8))}</td>
        <td>${paymentLabel(s.payment_method)}</td>
        <td><div class="report-transaction-items">${display}</div></td>
        <td><b>${money(s.total)}</b></td>
      </tr>`;
    }).join('') || '<tr><td colspan="5">Belum ada transaksi pada sesi ini.</td></tr>';

    const damageTotal = movements
      .filter(m => ['damaged', 'sale_damage'].includes(m.movement_type))
      .reduce((a, m) => a + Math.abs(Number(m.quantity || 0)), 0);

    $('sessionReportTitle').textContent = `Laporan penutup toko · ${date}`;

    content.innerHTML = `
      <div class="session-report-meta">
        <span class="status ${session.status === 'closed' ? 'good' : 'warn'}">
          ${session.status === 'closed' ? 'Sesi sudah ditutup' : 'Sesi masih berjalan'}
        </span>
        <span>${session.opened_at ? 'Buka ' + new Date(session.opened_at).toLocaleString('id-ID') : 'Waktu buka —'}</span>
        <span>${session.closed_at ? 'Tutup ' + new Date(session.closed_at).toLocaleString('id-ID') : 'Belum ditutup'}</span>
      </div>

      <div class="session-kpis">
        <div><small>Total omzet</small><b>${money(revenue)}</b></div>
        <div><small>Transaksi / keranjang</small><b>${num(sales.length)}</b></div>
        <div><small>Item terjual</small><b>${num(totalItems)}</b></div>
        <div><small>Estimasi laba setelah biaya</small><b>${money(netProfit)}</b></div>
      </div>

      <div class="report-section">
        <h3>1. Ringkasan sesi dan hasil keuangan</h3>
        <div class="finance-lines">
          <div><span>Tanggal operasional</span><b>${esc(date || '—')}</b></div>
          <div><span>Target penjualan</span><b>${money(session.daily_target)} · ${revenue >= Number(session.daily_target || 0) ? 'Tercapai' : 'Belum tercapai'}</b></div>
          <div><span>Modal awal / kas pembuka</span><b>${money(session.opening_cash)}</b></div>
          <div><span>Omzet penjualan</span><b>${money(revenue)}</b></div>
          <div><span>HPP / modal barang terjual</span><b>− ${money(cogs)}</b></div>
          <div><span>Estimasi laba kotor</span><b>${money(grossProfit)}</b></div>
          <div><span>Biaya operasional</span><b>− ${money(expenseTotal)}</b></div>
          <div><span>Belanja bahan (informasi)</span><b>${money(purchaseTotal)}</b></div>
          <div><span>Bonus gratis tercatat</span><b>${num(bonusQty)} unit</b></div>
          <div><span>Estimasi modal bonus di luar paket</span><b>− ${money(bonusCost)}</b></div>
          <div class="total"><span>Estimasi laba setelah biaya &amp; bonus manual</span><b>${money(netProfit)}</b></div>
        </div>
        <p class="muted small">Belanja bahan ditampilkan sebagai catatan arus uang dan tidak dikurangkan lagi dari laba. Bonus paket tidak dihitung sebagai bonus manual karena sudah termasuk dalam HPP paket yang tersimpan.</p>
      </div>

      <div class="report-section">
        <h3>2. Ringkasan pembayaran</h3>
        <div class="finance-lines">${paymentLines}</div>
      </div>

      <div class="report-section">
        <h3>3. Penjualan per sesi 30 menit</h3>
        <div class="table-scroll"><table>
          <thead><tr><th>Waktu</th><th>Keranjang selesai</th><th>Item</th><th>Omzet</th></tr></thead>
          <tbody>${slots}</tbody>
        </table></div>
      </div>

      <div class="report-section">
        <h3>4. Penjualan per produk dan paket</h3>
        <div class="table-scroll"><table>
          <thead><tr><th>Produk / paket</th><th>Kategori</th><th>Terjual</th><th>Omzet</th><th>HPP</th><th>Laba kotor</th></tr></thead>
          <tbody>${productRows}</tbody>
        </table></div>
      </div>

      <div class="report-section">
        <h3>5. Rekap stok sesi ini</h3>
        <div class="table-scroll"><table>
          <thead><tr><th>Produk</th><th>Produksi</th><th>Jatah kasir</th><th>Terjual</th><th>Tambah</th><th>Kurangi</th><th>Rusak</th><th>Bonus</th><th>Estimasi sisa</th></tr></thead>
          <tbody>${stockHtml}</tbody>
        </table></div>
        <p class="muted small">Sisa kasir = jatah tersimpan dikurangi yang terjual/terpakai. Keranjang yang belum diselesaikan tidak tersimpan di Supabase.</p>
        <p class="muted small">Total makanan rusak/basi tercatat: <b>${num(damageTotal)} unit</b>.</p>
      </div>

      <div class="report-section">
        <h3>6. Produksi combo dan pemakaian bahan</h3>
        <div class="table-scroll"><table>
          <thead><tr><th>Jenis</th><th>Produk / bahan</th><th>Nama combo / catatan</th><th>Jumlah</th><th>Catatan</th></tr></thead>
          <tbody>${productionRows}</tbody>
        </table></div>
      </div>

      <div class="report-section">
        <h3>7. Rincian biaya operasional</h3>
        <div class="table-scroll"><table>
          <thead><tr><th>Kategori</th><th>Keterangan</th><th>Nominal</th></tr></thead>
          <tbody>${expenseRows}</tbody>
        </table></div>
        <div class="report-total-line"><span>Total biaya operasional</span><b>${money(expenseTotal)}</b></div>
      </div>

      <div class="report-section">
        <h3>8. Catatan belanja bahan</h3>
        <div class="table-scroll"><table>
          <thead><tr><th>Bahan</th><th>Kategori</th><th>Jumlah</th><th>Total belanja</th><th>Catatan</th></tr></thead>
          <tbody>${purchaseRows}</tbody>
        </table></div>
        <div class="report-total-line"><span>Total belanja bahan (informasi)</span><b>${money(purchaseTotal)}</b></div>
        <p class="muted small">Pembelian bahan tidak otomatis menambah/mengurangi stok master karena tabel pembelian belum terhubung dengan master bahan baku.</p>
      </div>

      <div class="report-section">
        <h3>9. Rincian transaksi pada sesi ini</h3>
        <div class="table-scroll"><table>
          <thead><tr><th>Jam</th><th>Kode transaksi</th><th>Metode</th><th>Barang yang dibeli / isi paket</th><th>Total</th></tr></thead>
          <tbody>${transactionRows}</tbody>
        </table></div>
      </div>

      ${session.notes ? `<div class="info-strip"><b>Catatan sesi:</b> ${esc(session.notes)}</div>` : ''}
    `;

    modal.showModal();
  }

  // ==========================================================================
  // APP (entry point)
  // ==========================================================================
  const state = {
    owner: null,
    range: { start: '', end: '' },
    master: { products: [], combos: [], comboItems: [], packages: [] },
    period: { sales: [], saleItems: [], movements: [], sessions: [], expenses: [], purchases: [] },
    currentView: 'overview'
  };

  let loadToken = 0;

  function setStatus(text, ok = false) {
    const el = $('connectionStatus');
    if (!el) return;
    el.textContent = '● ' + text;
    el.classList.toggle('is-ok', ok);
    el.classList.toggle('is-error', !ok);
  }

  function showAuth(message = '') {
    $('authGate').classList.add('is-visible');
    $('appShell').hidden = true;
    $('authMessage').textContent = message;
  }

  function showApp() {
    $('authGate').classList.remove('is-visible');
    $('appShell').hidden = false;
  }

  async function loadAll() {
    if (!state.owner) throw new Error('Sesi login tidak ditemukan.');
    const token = ++loadToken;

    const range = readRangeFromControls();
    state.range = range;

    setStatus('MEMUAT DATA');
    const [master, period, settings] = await Promise.all([
      fetchMaster(state.owner.id),
      fetchPeriod(state.owner.id, range),
      fetchStoreSettings(state.owner.id)
    ]);

    if (token !== loadToken) return;

    state.master = master;
    state.period = period;

    resetPaymentPage();
    renderAll(state);
    renderChartsForView(state.currentView, state);

    const storeName = settings?.store_name || 'KukusanBumi';
    $('footerStatus').textContent =
      `Data owner: ${storeName} · diperbarui ${new Date().toLocaleString('id-ID')}`;

    setStatus('TERHUBUNG', true);
    $('connectionStatus').title = 'Terhubung. Data laporan dibaca dari akun owner.';
  }

  function showView(viewName) {
    state.currentView = viewName;

    $$('.nav-link').forEach(b => b.classList.toggle('active', b.dataset.view === viewName));
    $$('.view').forEach(s => s.classList.toggle('active', s.id === 'view-' + viewName));

    const meta = VIEWS[viewName];
    if (meta) {
      $('pageTitle').textContent = meta[0];
      $('crumbTitle').textContent = meta[0];
      $('pageDesc').textContent = meta[1];
    }

    $('sidebar').classList.remove('open');
    window.scrollTo(0, 0);

    requestAnimationFrame(() => renderChartsForView(viewName, state));
  }

  async function handleLogin(event) {
    event.preventDefault();
    const btn = $('authSubmit');
    const msg = $('authMessage');

    btn.disabled = true;
    msg.textContent = 'Memeriksa akun…';

    try {
      const { data, error } = await supabase().auth.signInWithPassword({
        email: $('authEmail').value.trim(),
        password: $('authPassword').value
      });
      if (error) throw error;

      state.owner = data.user;
      showApp();
      await loadAll();
    } catch (err) {
      console.error(err);
      msg.textContent = 'Gagal masuk atau memuat laporan: ' + err.message;
      showAuth(msg.textContent);
    } finally {
      btn.disabled = false;
    }
  }

  async function boot() {
    $('anchorDate').value = isoToday();
    syncDateControls();

    if (!window.supabase) {
      showAuth('Konfigurasi Supabase tidak termuat.');
      return;
    }

    supabase().auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        state.owner = null;
        destroyAllCharts();
        showAuth('Sesi telah berakhir. Silakan masuk kembali.');
      }
    });

    try {
      const { data, error } = await supabase().auth.getSession();
      if (error) throw error;
      if (data.session) {
        state.owner = data.session.user;
        showApp();
        await loadAll();
      } else {
        showAuth();
      }
    } catch (err) {
      showAuth(err.message);
    }
  }

  // ---- Wire up static events ----
  $('authForm').addEventListener('submit', handleLogin);

  $('logoutBtn').addEventListener('click', async () => {
    await supabase().auth.signOut();
  });

  $('refreshBtn').addEventListener('click', async () => {
    const btn = $('refreshBtn');
    btn.disabled = true;
    btn.textContent = 'Memuat…';
    try {
      await loadAll();
      btn.textContent = '✓ Diperbarui';
    } catch (err) {
      setStatus('GAGAL MEMUAT');
      $('connectionStatus').title = err.message;
      toast('Gagal memuat data: ' + err.message, 'error');
      btn.textContent = 'Coba lagi';
    } finally {
      setTimeout(() => { btn.disabled = false; btn.textContent = '↻ Perbarui'; }, 1200);
    }
  });

  $('period').addEventListener('change', () => {
    syncDateControls();
    if (state.owner) loadAll().catch(err => toast(err.message, 'error'));
  });

  ['anchorDate', 'startDate', 'endDate'].forEach(id => {
    $(id).addEventListener('change', () => {
      if (state.owner) loadAll().catch(err => toast(err.message, 'error'));
    });
  });

  $$('.nav-link').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));
  $$('[data-goto]').forEach(b => b.addEventListener('click', () => showView(b.dataset.goto)));

  $('menuBtn').addEventListener('click', () => $('sidebar').classList.toggle('open'));

  $('paymentTxnRows').addEventListener('click', (event) => {
    const btn = event.target.closest('.txn-detail-btn');
    if (!btn) return;
    const row = $('txn-detail-' + btn.dataset.sale);
    if (row) row.hidden = !row.hidden;
  });

  $('paymentSearch').addEventListener('input', debounce((e) => {
    setPaymentState({ search: e.target.value.trim().toLowerCase() });
    resetPaymentPage();
    renderPaymentTransactions(state);
  }, 220));

  $('paymentMethodFilter').addEventListener('change', (e) => {
    setPaymentState({ method: e.target.value });
    resetPaymentPage();
    renderPaymentTransactions(state);
  });

  $('paymentPagination').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-page]');
    if (!btn || btn.disabled) return;
    setPaymentState({ page: Number(btn.dataset.page) || 1 });
    renderPaymentTransactions(state);
  });

  $('operationsRows').addEventListener('click', (e) => {
    const btn = e.target.closest('.session-report-btn');
    if (btn) openSessionReport(btn.dataset.session, state);
  });

  $('closeSessionReport').addEventListener('click', () => $('sessionReportModal').close());
  $('printSessionReport').addEventListener('click', () => window.print());

  ['productSearch', 'categorySearch', 'stockSearch'].forEach(id => {
    const input = $(id);
    if (!input) return;
    input.addEventListener('input', debounce((e) => {
      const target = id === 'productSearch' ? 'salesRows'
                   : id === 'categorySearch' ? 'categoryRows'
                   : 'stockRows';
      const query = e.target.value.toLowerCase();
      $$('#' + target + ' tr').forEach(tr => {
        tr.hidden = !!query && !tr.textContent.toLowerCase().includes(query);
      });
    }, 150));
  });

  boot();
})();