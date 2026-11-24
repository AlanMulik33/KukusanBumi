import { $, money, num, esc } from './utils.js';
import {
  revenueRowsFromItems, saleItemUnitCount, groupedSaleItems,
  packageDetailMarkup
} from './analytics.js';

export function openSessionReport(sessionId, state) {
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

  // Financials
  const revenue       = sales.reduce((a, s) => a + Number(s.total || 0), 0);
  const cogs          = items.reduce((a, i) => a + Number(i.unit_cost || 0) * Number(i.quantity || 0), 0);
  const grossProfit   = revenue - cogs;
  const expenseTotal  = expenses.reduce((a, x) => a + Number(x.amount || 0), 0);
  const purchaseTotal = purchases.reduce((a, x) => a + Number(x.amount || 0), 0);

  // Manual bonus cost = bonus movements not tied to a package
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

  // Payment breakdown
  const paymentRows = ['cash', 'qris', 'online'].map(method => {
    const list = sales.filter(s => String(s.payment_method || '').toLowerCase() === method);
    return { method, count: list.length, total: list.reduce((a, s) => a + Number(s.total || 0), 0) };
  });

  // 30-minute slots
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

  // Per product
  const perProduct = {};
  for (const r of revenueRowsFromItems(items, products)) {
    const x = perProduct[r.key] || (perProduct[r.key] = { name: r.name, category: r.category, qty: 0, revenue: 0, cost: 0 });
    x.qty += r.qty; x.revenue += r.revenue; x.cost += r.cost;
  }

  // Stock recap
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

  // Production movement groups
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
        qty: 0,
        count: 0
      });
    }
    const x = movementGroups.get(key);
    x.qty += Math.abs(Number(m.quantity || 0));
    x.count++;
  }

  // ---- HTML rows ----
  const paymentLines = paymentRows
    .map(x => `<div><span>${paymentLabel(x.method)} <small class="report-muted">${num(x.count)} transaksi</small></span><b>${money(x.total)}</b></div>`)
    .join('');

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

function paymentLabel(method) {
  return ({ cash: 'Cash', qris: 'QRIS', online: 'Online' })[String(method || '').toLowerCase()] || 'Tidak diketahui';
}