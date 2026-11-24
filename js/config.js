// Supabase project config. Publishable key is safe for the browser (RLS protects rows).
export const SUPABASE_URL = 'https://vhfuwqfqbcbqeksjruzu.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_P26tMwkoTtxUUeq9tZ-DOQ_Ga-TjnHc';

export const ALL_TABLES = [
  'products','sales','sale_items','stock_movements','store_sessions',
  'expenses','material_purchases','combos','combo_items','packages','store_settings'
];

export const VIEWS = {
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