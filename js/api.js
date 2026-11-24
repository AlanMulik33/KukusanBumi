// Data access layer. All reads filter by user_id; where possible the range
// is pushed to the server to keep payloads small on large accounts.
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config.js';

let client = null;
export function supabase() {
  if (!client) {
    if (!window.supabase) throw new Error('Supabase library belum termuat.');
    client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: window.localStorage }
    });
  }
  return client;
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

export async function fetchMaster(userId) {
  const [products, combos, comboItems, packages] = await Promise.all([
    fetchPaged(() => supabase().from('products').select('*').eq('user_id', userId)),
    fetchPaged(() => supabase().from('combos').select('*').eq('user_id', userId)),
    fetchPaged(() => supabase().from('combo_items').select('*').eq('user_id', userId)).catch(() => []),
    fetchPaged(() => supabase().from('packages').select('*').eq('user_id', userId)).catch(() => [])
  ]);
  return { products, combos, comboItems, packages };
}

export async function fetchStoreSettings(userId) {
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

// Fetches sales & related rows bounded by the given range (+1 day buffer for
// timezone edge cases). Filtering by exact local date still happens client-side.
export async function fetchPeriod(userId, range) {
  const bufStart = addDaysLocal(range.start, -1);
  const bufEnd   = addDaysLocal(range.end,   1);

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

// Try a server-join; fall back to loading sale_items for the given sales only.
async function fetchSaleItemsInRange(userId, sales, range) {
  const saleIds = new Set(sales.map(s => String(s.id)));
  if (!saleIds.size) return [];

  // Attempt 1: PostgREST embed join with date range (fast when supported).
  try {
    const bufStart = addDaysLocal(range.start, -1);
    const bufEnd   = addDaysLocal(range.end,   1);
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

  // Fallback: fetch all user's sale_items once, filter by the sales we need.
  const all = await fetchPaged(() => supabase()
    .from('sale_items').select('*').eq('user_id', userId));
  return all.filter(i => saleIds.has(String(i.sale_id)));
}

// Small local day helper (avoid circular import with utils).
function addDaysLocal(iso, days) {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}