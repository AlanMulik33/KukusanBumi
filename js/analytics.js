// Shared analytics helpers. All pure functions over raw rows.
import { localDay } from './utils.js';

const PKG_PREFIX = {
  '__KB_PACKAGE_HEADER__:':    'package-header',
  '__KB_PACKAGE_COMPONENT__:': 'package-component',
  '__KB_PACKAGE_BONUS__:':     'package-bonus'
};

export function saleItemMeta(rowOrValue) {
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

export function saleItemKind(row) { return saleItemMeta(row).kind; }

export function saleItemUnitCount(items) {
  return (items || []).reduce(
    (sum, r) => sum + (saleItemKind(r) === 'package-header' ? 0 : Number(r.quantity || 0)),
    0
  );
}

export function readableSaleItemName(value) {
  const m = saleItemMeta(value);
  if (m.kind === 'package-header')    return m.packageName || 'Paket';
  if (m.kind === 'package-component') return m.productName || 'Komponen paket';
  if (m.kind === 'package-bonus')     return 'Bonus: ' + (m.productName || 'Produk bonus');
  return m.productName || 'Produk';
}

export function groupedSaleItems(rows) {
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

// Collapse sale_items into per-product rows ready for tables/charts.
// Packages aggregate by package name; components & bonuses are excluded.
export function revenueRowsFromItems(items, products) {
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

export function aggregateByKey(rows) {
  const out = {};
  for (const row of rows) {
    const x = out[row.key] || (out[row.key] = { ...row, qty: 0, revenue: 0, cost: 0 });
    x.qty     += row.qty;
    x.revenue += row.revenue;
    x.cost    += row.cost;
  }
  return Object.values(out);
}

export function findProductName(id, products) {
  return products.find(p => String(p.id) === String(id))?.name || 'Produk dihapus / tidak diketahui';
}

export function packageDetailMarkup(group) {
  const header = group.header;
  const packageQty   = Number(header?.quantity   || 0);
  const packagePrice = Number(header?.line_total || 0);

  const components = group.components.map(({ row, meta }) => {
    const qty = Number(row.quantity || 0);
    const per = packageQty > 0 ? qty / packageQty : qty;
    return `<li><span>Isi paket · ${escHtml(meta.productName)}</span><b>×${numId(per)} per paket <small>(${numId(qty)} total)</small></b></li>`;
  }).join('');

  const bonuses = group.bonuses.map(({ row, meta }) => {
    const qty = Number(row.quantity || 0);
    const per = packageQty > 0 ? qty / packageQty : qty;
    return `<li class="package-bonus-line"><span>Bonus gratis · ${escHtml(meta.productName)}</span><b>×${numId(per)} per paket <small>(${numId(qty)} total)</small></b></li>`;
  }).join('');

  return `<div class="txn-package-group">
    <div class="txn-package-heading">
      <strong>${escHtml(group.name)}</strong>
      <span>${packageQty ? numId(packageQty) + ' paket' : 'Paket'}${header ? ' · ' + moneyId(packagePrice) : ''}</span>
    </div>
    <ul>${components || '<li><span>Isi paket</span><b>Rincian komponen belum terbaca</b></li>'}${bonuses}</ul>
  </div>`;
}

export function saleItemsSearchText(items) {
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

// Buckets for revenue trend over an arbitrary range.
export function buildRevenueBuckets(sales, saleItems, range) {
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

  // Group sale items by sale_id once for O(1) lookups.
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

// Local esc/num/money to keep this module import-light
function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}
function numId(n)   { return (Number(n) || 0).toLocaleString('id-ID'); }
function moneyId(n) { return 'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID'); }