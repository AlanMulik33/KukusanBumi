// ============================================================================
// js/views.js
// Setiap fungsi render membaca dari `state` dan menulis ke DOM.
// Semua fungsi murni terhadap state — tidak ada I/O, tidak ada event wiring.
// ============================================================================

import { $, money, num, esc, setText } from './utils.js';
import {
  revenueRowsFromItems,
  aggregateByKey,
  saleItemUnitCount,
  groupedSaleItems,
  saleItemsSearchText,
  packageDetailMarkup,
  buildRevenueBuckets
} from './analytics.js';
import { renderLineChart, renderBarChart } from './charts.js';

// ----------------------------------------------------------------------------
// Helper
// ----------------------------------------------------------------------------

// Guard: skip render kalau canvas-nya ada di view yang lagi `display:none`.
// Tanpa guard ini Chart.js akan mengukur 0×0 dan tooltip-nya meleset.
function canvasVisible(id) {
  const c = $(id);
  return !!c && c.offsetParent !== null;
}

function paymentLabel(method) {
  return ({ cash: 'Cash', qris: 'QRIS', online: 'Online' })[
    String(method || '').toLowerCase()
  ] || 'Tidak diketahui';
}

// ============================================================================
// Total aggregator — dipakai hampir semua view
// ============================================================================

export function computeTotals(state) {
  const { sales, saleItems, expenses, purchases } = state.period;

  const revenue = sales.reduce((a, s) => a + Number(s.total || 0), 0);
  const cogs = saleItems.reduce(
    (a, i) => a + Number(i.unit_cost || 0) * Number(i.quantity || 0),
    0
  );
  const expenseTotal = expenses.reduce((a, x) => a + Number(x.amount || 0), 0);
  const purchaseTotal = purchases.reduce((a, x) => a + Number(x.amount || 0), 0);
  const profit = revenue - cogs - expenseTotal;
  const qty = saleItemUnitCount(saleItems);
  const avg = sales.length ? revenue / sales.length : 0;

  return { revenue, cogs, expenseTotal, purchaseTotal, profit, qty, avg };
}

// ============================================================================
// Chart helpers
// ============================================================================

function renderRevenueTrend(state, canvasId) {
  if (!canvasVisible(canvasId)) return;

  const buckets = buildRevenueBuckets(
    state.period.sales,
    state.period.saleItems,
    state.range
  );

  const labels = buckets.map(b => b.label);
  const values = buckets.map(b => b.revenue);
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

export function renderHoursChart(state) {
  if (!canvasVisible('hourChart')) return;

  const bins = Array.from({ length: 18 }, (_, i) => ({
    hour: i + 5, count: 0, revenue: 0, items: 0
  }));

  // Pre-bucket sale items → O(1) lookup per transaksi.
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
      // Header paket tidak dihitung sebagai unit barang.
      if (String(it.product_name || '').startsWith('__KB_PACKAGE_HEADER__:')) continue;
      b.items += Number(it.quantity || 0);
    }
  }

  renderBarChart('hourChart', {
    labels: bins.map(b => (b.hour % 2 === 1 ? '' : String(b.hour).padStart(2, '0'))),
    values: bins.map(b => b.count),
    details: bins.map(b => ({
      title: `${String(b.hour).padStart(2, '0')}:00–${String(b.hour + 1).padStart(2, '0')}:00`,
      rows: [
        ['Transaksi', num(b.count)],
        ['Omzet', money(b.revenue)],
        ['Item terjual', num(b.items)]
      ]
    }))
  });
}

// ============================================================================
// Overview
// ============================================================================

export function renderOverview(state) {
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
      <div class="rank-name">
        <b>${esc(x.name)}</b>
        <small>${num(x.qty)} unit/paket terjual</small>
      </div>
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

// ============================================================================
// Payment state — disimpan di modul ini karena hanya view Payments yang pakai.
// `app.js` cuma butuh reset & setter.
// ============================================================================

const paymentState = { page: 1, pageSize: 20, method: 'all', search: '' };

export function getPaymentState()      { return paymentState; }
export function setPaymentState(patch) { Object.assign(paymentState, patch); }
export function resetPaymentPage()     { paymentState.page = 1; }

// Donut komposisi pembayaran — CSS conic-gradient, tanpa canvas.
// Dipakai di view Overview (data-donut="overview") dan Payments (data-donut="payments").
export function renderPaymentDonut(state, key) {
  const { sales } = state.period;

  const sum = (m) => sales
    .filter(s => String(s.payment_method || '').toLowerCase() === m)
    .reduce((a, s) => a + Number(s.total || 0), 0);

  const cash = sum('cash');
  const qris = sum('qris');
  const online = sum('online');
  const total = cash + qris + online;

  const donutEl = document.querySelector(`[data-donut="${key}"]`);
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

// ============================================================================
// Sales view
// ============================================================================

export function renderSalesView(state) {
  const t = computeTotals(state);
  setText('salesRevenue', money(t.revenue));
  setText('salesCount', num(state.period.sales.length));
  setText('avgTransaction', money(t.avg));
  setText('itemsSold', num(t.qty));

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

// ============================================================================
// Products view
// ============================================================================

export function renderProductsView(state) {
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

  // ---- Category bars ----
  const categoryRev = {};
  for (const r of rows) categoryRev[r.category] = (categoryRev[r.category] || 0) + r.revenue;
  const catSorted = Object.entries(categoryRev).sort((a, b) => b[1] - a[1]);

  const catEl = $('categoryBars');
  if (catEl) {
    catEl.innerHTML = catSorted.map(([name, v]) => `
      <div class="hbar-row" title="${esc(name)} · ${money(v)} omzet">
        <b>${esc(name)}</b>
        <div class="hbar-track">
          <div class="hbar-fill" style="width:${totalRev ? (v / totalRev * 100) : 0}%"></div>
        </div>
        <strong>${totalRev ? (v / totalRev * 100).toFixed(1) : 0}%</strong>
      </div>`).join('')
      || '<p class="muted small">Belum ada penjualan.</p>';
  }

  // ---- Profit leaders ----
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

  // ---- Full detail table ----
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

// ============================================================================
// Inventory view
// ============================================================================

export function renderInventoryView(state) {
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

// ============================================================================
// Production view
// ============================================================================

export function renderProductionView(state) {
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

  // ---- Combo sales bars ----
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
        <div class="hbar-track">
          <div class="hbar-fill" style="width:${Math.max(1, x.revenue / maxRev * 100)}%"></div>
        </div>
        <strong>${num(x.qty)}</strong>
      </div>`).join('')
      || '<p class="muted small">Belum ada resep combo.</p>';
  }

  // ---- Recipe list (normalized combo_items → fallback combos.ingredients) ----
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

      return `<div>
        <b>${esc(c.name)}</b><span>→</span><strong>${esc(outputName)}</strong>
      </div>
      <small>${parts || 'Resep belum terbaca'}</small>`;
    }).join('')
      || '<p class="muted small">Belum ada resep combo.</p>';
  }
}

// ============================================================================
// Finance view
// ============================================================================

export function renderFinanceView(state) {
  const t = computeTotals(state);
  setText('financeRevenue', money(t.revenue));
  setText('financeCOGS', money(t.cogs));
  setText('financeExpenses', money(t.expenseTotal));
  setText('financeProfit', money(t.profit));
  setText('purchaseTotal', money(t.purchaseTotal));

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
      .map(([k, v]) => `<div><span>${esc(k)}</span><b>${money(v)}</b></div>`)
      .join('');
    expEl.innerHTML = (lines || '<div><span>Belum ada biaya</span><b>Rp0</b></div>')
      + `<div class="total"><span>Total biaya operasional</span><b>${money(t.expenseTotal)}</b></div>`;
  }

  const purEl = $('purchaseBreakdown');
  if (purEl) {
    const groups = groupBy(state.period.purchases, 'category');
    const lines = Object.entries(groups)
      .map(([k, v]) => `<div><span>${esc(k)}</span><b>${money(v)}</b></div>`)
      .join('');
    purEl.innerHTML = (lines || '<div><span>Belum ada pembelian</span><b>Rp0</b></div>')
      + `<div class="total"><span>Total pembelian bahan</span><b>${money(t.purchaseTotal)}</b></div>`;
  }
}

// ============================================================================
// Accounting view
// ============================================================================

export function renderAccountingView(state) {
  const t = computeTotals(state);

  setText('accountingRevenueKpi', money(t.revenue));
  setText('accountingGrossKpi', money(t.revenue - t.cogs));
  setText('accountingExpensesKpi', money(t.expenseTotal));
  setText('accountingProfitKpi', money(t.profit));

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

// ============================================================================
// Payments view
// ============================================================================

export function renderPaymentsView(state) {
  const { sales } = state.period;

  const sum = (m) => sales
    .filter(s => String(s.payment_method || '').toLowerCase() === m)
    .reduce((a, s) => a + Number(s.total || 0), 0);

  const cash = sum('cash');
  const qris = sum('qris');
  const online = sum('online');
  const total = cash + qris + online;

  setText('paymentTotal', money(total));
  setText('paymentTxnCount', num(sales.length) + ' transaksi');
  setText('cashTotal', money(cash));
  setText('qrisTotal', money(qris));
  setText('onlineTotal', money(online));
  setText('onlineTxnCount', num(
    sales.filter(s => String(s.payment_method || '').toLowerCase() === 'online').length
  ) + ' transaksi');

  renderPaymentDonut(state, 'payments');

  // ---- Cash session summary ----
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

export function renderPaymentTransactions(state) {
  const tbody = $('paymentTxnRows');
  if (!tbody) return;

  const { sales, saleItems } = state.period;

  // Bucket sale items by sale_id sekali untuk lookup O(1) di loop utama.
  const itemsBySale = new Map();
  for (const it of saleItems) {
    const k = String(it.sale_id);
    if (!itemsBySale.has(k)) itemsBySale.set(k, []);
    itemsBySale.get(k).push(it);
  }

  const filtered = sales.slice()
    .sort((a, b) => String(b.sold_at).localeCompare(String(a.sold_at)))
    .filter(s =>
      paymentState.method === 'all' ||
      String(s.payment_method || '').toLowerCase() === paymentState.method
    )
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

// ============================================================================
// Operations view
// ============================================================================

export function renderOperationsView(state) {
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

  // ---- Daily aggregates ----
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

  const openDays = dailyTotals.size;
  const targetDays = [...dailyTotals.values()].filter(x => x.achieved).length;
  const dailyRev = [...dailyTotals.values()].reduce((a, x) => a + x.revenue, 0);
  const waste = movements
    .filter(m => ['damaged', 'sale_damage'].includes(m.movement_type))
    .reduce((a, m) => a + Math.abs(Number(m.quantity || 0)), 0);

  setText('openDaysKpi', num(openDays) + ' hari');
  setText('targetDaysKpi', num(targetDays) + ' hari');
  setText('dailyAverageKpi', money(openDays ? dailyRev / openDays : 0));
  setText('wasteKpi', num(waste) + ' item');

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
      <td>
        ${esc(date)}
        <small class="muted" style="display:block;font-size:8px;margin-top:3px">${esc(status)}</small>
      </td>
      <td>${esc(opened)}</td>
      <td>${esc(closed)}</td>
      <td>${target > 0 ? money(target) : '—'}</td>
      <td>
        <b>${money(revenue)}</b>
        <small class="muted" style="display:block;font-size:8px;margin-top:3px">${num(own.length)} transaksi</small>
      </td>
      <td>${esc(result)}</td>
      <td><button type="button" class="text-btn session-report-btn" data-session="${esc(session.id)}">Lihat laporan</button></td>
    </tr>`;
  }).join('') || '<tr><td colspan="7">Belum ada sesi buka-tutup toko pada periode ini.</td></tr>';
}

// ============================================================================
// Dispatcher
// ============================================================================

// Render semua view. Aman dipanggil berulang kali — setiap view menulis
// innerHTML-nya sendiri, dan Chart.js di-guard oleh canvasVisible().
export function renderAll(state) {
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

// Dipanggil setiap kali view berubah. Chart hanya dirender kalau canvas-nya
// benar-benar visible. Aman dipanggil berulang kali — Chart.js di-destroy &
// dibuat ulang oleh renderLineChart / renderBarChart.
export function renderChartsForView(viewName, state) {
  if (viewName === 'overview') {
    renderRevenueTrend(state, 'revenueChart');
  } else if (viewName === 'sales') {
    renderRevenueTrend(state, 'salesChart');
    renderHoursChart(state);
  }
}