import { localDay, addDays } from './util.js';

const SUPABASE_URL = 'https://vhfuwqfqbcbqeksjruzu.supabase.co';
const SUPABASE_KEY = 'sb_publishable_P26tMwkoTtxUUeq9tZ-DOQ_Ga-TjnHc';

let _client = null;
export function supabase() {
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

  // sale_items: try server-side join first, fallback to full fetch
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

// Filter fetched data to the exact requested range (buffer trims).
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

export async function loadAll(userId, range) {
  const prev = await previousRangeAsync(range);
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

async function previousRangeAsync(r) {
  const { previousRange } = await import('./util.js');
  return previousRange(r);
}

// ---------- Sale item meta parsing ----------
const PKG = {
  '__KB_PACKAGE_HEADER__:': 'header',
  '__KB_PACKAGE_COMPONENT__:': 'component',
  '__KB_PACKAGE_BONUS__:': 'bonus'
};
export function saleMeta(row) {
  const raw = typeof row === 'string' ? row : String(row?.product_name || '');
  for (const [prefix, kind] of Object.entries(PKG)) {
    if (raw.startsWith(prefix)) {
      try { return { kind, ...JSON.parse(raw.slice(prefix.length)) }; }
      catch { return { kind }; }
    }
  }
  return { kind: 'product', productName: raw };
}
export function saleKind(row) { return saleMeta(row).kind; }
export function unitCount(items) {
  return (items || []).reduce((s, r) => s + (saleKind(r) === 'header' ? 0 : Number(r.quantity || 0)), 0);
}

export function groupedItems(items) {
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

// ---------- Aggregators ----------
export function totals(period) {
  const revenue = period.sales.reduce((a, s) => a + Number(s.total || 0), 0);
  const cogs = period.saleItems.reduce((a, i) => a + Number(i.unit_cost || 0) * Number(i.quantity || 0), 0);
  const expense = period.expenses.reduce((a, x) => a + Number(x.amount || 0), 0);
  const purchase = period.purchases.reduce((a, x) => a + Number(x.amount || 0), 0);
  const profit = revenue - cogs - expense;
  const items = unitCount(period.saleItems);
  const avg = period.sales.length ? revenue / period.sales.length : 0;
  return { revenue, cogs, expense, purchase, profit, items, avg, txns: period.sales.length };
}

export function deltaPct(current, previous) {
  if (!previous) return current > 0 ? 100 : 0;
  return ((current - previous) / previous) * 100;
}

export function productRows(items, products) {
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
    const x = map.get(key) || { key, name, category: cat, qty: 0, revenue: 0, cost: 0, isPkg };
    x.qty += Number(row.quantity || 0);
    x.revenue += Number(row.line_total || 0);
    x.cost += Number(row.unit_cost || 0) * Number(row.quantity || 0);
    map.set(key, x);
  }
  return [...map.values()].sort((a, b) => b.revenue - a.revenue);
}

export function buckets(sales, items, range) {
  const days = [];
  const a = new Date(range.start + 'T12:00:00');
  const b = new Date(range.end + 'T12:00:00');
  for (let d = new Date(a); d <= b; d.setDate(d.getDate() + 1)) days.push(localDay(d));

  let buckets;
  if (days.length > 120) {
    const byMonth = new Map();
    days.forEach(day => {
      const k = day.slice(0, 7);
      if (!byMonth.has(k)) byMonth.set(k, []);
      byMonth.get(k).push(day);
    });
    buckets = [...byMonth.entries()].map(([k, ds]) => ({
      from: ds[0], to: ds[ds.length - 1],
      label: new Date(k + '-01T12:00:00').toLocaleDateString('id-ID', { month: 'short' })
    }));
  } else if (days.length > 45) {
    buckets = [];
    for (let i = 0; i < days.length; i += 7) {
      const ds = days.slice(i, i + 7);
      buckets.push({ from: ds[0], to: ds[ds.length - 1], label: ds[0].slice(8, 10) + '/' + ds[0].slice(5, 7) });
    }
  } else {
    buckets = days.map(d => ({ from: d, to: d, label: d.slice(8, 10) + '/' + d.slice(5, 7) }));
  }

  const itemsBySale = new Map();
  for (const it of items || []) {
    const k = String(it.sale_id);
    if (!itemsBySale.has(k)) itemsBySale.set(k, []);
    itemsBySale.get(k).push(it);
  }

  return buckets.map(bk => {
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

// ---------- Insights ----------
export function computeInsights(cur, prev) {
  const out = [];
  const t = totals(cur);
  const p = totals(prev);

  const revDelta = deltaPct(t.revenue, p.revenue);
  if (p.revenue > 0 && Math.abs(revDelta) >= 5) {
    const dir = revDelta > 0 ? 'pos' : 'neg';
    const arrow = revDelta > 0 ? '↑' : '↓';
    out.push({ kind: dir, text: `Omzet ${arrow} ${Math.abs(revDelta).toFixed(0)}% vs periode sebelumnya` });
  }

  // QRIS dominance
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

  // Damaged items
  const damaged = cur.movements
    .filter(m => ['damaged', 'sale_damage'].includes(m.movement_type))
    .reduce((a, m) => a + Math.abs(Number(m.quantity || 0)), 0);
  if (damaged > 0) out.push({ kind: 'warn', text: `${damaged} item tercatat rusak / basi` });

  // Open sessions
  const openSessions = cur.sessions.filter(s => s.status !== 'closed').length;
  if (openSessions > 0) out.push({ kind: 'warn', text: `${openSessions} sesi toko belum ditutup` });

  // Top product dominance
  const rows = productRows(cur.saleItems, []);
  if (rows.length && t.revenue > 0) {
    const top = rows[0];
    const pct = top.revenue / t.revenue * 100;
    if (pct >= 35) out.push({ kind: 'accent', text: `${top.name} menyumbang ${pct.toFixed(0)}% omzet` });
  }

  return out;
}