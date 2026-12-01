import { $, $$, readRange, syncDateControls, isoToday, localDay, debounce, toast } from './util.js';
import { supabase, loadAll, computeInsights } from './data.js';
import {
  renderHero, renderInsights, renderOverview, renderSales, renderProducts,
  renderInventory, renderProduction, renderFinance, renderAccounting, renderPayments,
  renderOperations, renderChartsForView, renderDonut, renderPaymentTable,
  setPaymentFilter, resetPaymentPage, destroyAllCharts
} from './render.js';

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

const state = {
  owner: null,
  data: null,
  view: 'overview'
};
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

// ---------- Load ----------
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

// ---------- Navigation ----------
function showView(name) {
  state.view = name;
  $$('.rail__link[data-view]').forEach(b => b.classList.toggle('is-active', b.dataset.view === name));
  $$('.view').forEach(v => v.classList.toggle('is-active', v.id === 'view-' + name));
  $('crumbTitle').textContent = VIEWS[name] || name;
  $('rail').classList.remove('is-open');
  $('scroll').scrollTop = 0;
  requestAnimationFrame(() => renderChartsForView(name, state.data));
}

// ---------- Auth ----------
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

// ---------- Theme ----------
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

// ---------- Command palette ----------
let cmdkItems = [];
function openCmdk() {
  $('cmdk').hidden = false;
  $('cmdkInput').value = '';
  $('cmdkInput').focus();
  renderCmdk('');
}
function closeCmdk() {
  $('cmdk').hidden = true;
}
function renderCmdk(q) {
  cmdkItems = Object.entries(VIEWS)
    .filter(([k, v]) => v.toLowerCase().includes(q.toLowerCase()));
  const active = 0;
  $('cmdkList').innerHTML = cmdkItems.map(([k, v], i) => `
    <li class="cmdk__item ${i === active ? 'is-active' : ''}" data-view="${k}">${v}</li>
  `).join('') || '<li class="cmdk__item">Tidak ada hasil</li>';
}

// ---------- Boot ----------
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

// ---------- Wire events ----------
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

// Payment table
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

// Search tables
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

// Session dialog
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

// Session report from operations
import('./session-report.js').catch(() => null).then(m => {
  if (m?.openSessionReport) {
    $('operationsRows').addEventListener('click', e => {
      const btn = e.target.closest('[data-session]');
      if (btn) m.openSessionReport(btn.dataset.session, state.data);
    });
  }
});

boot();