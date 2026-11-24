import { $, $$, toast, readRangeFromControls, syncDateControls, isoToday, debounce } from './utils.js';
import {
  supabase, fetchMaster, fetchPeriod, fetchStoreSettings
} from './api.js';
import {
  renderAll, renderChartsForView, renderPaymentTransactions,
  getPaymentState, setPaymentState, resetPaymentPage
} from './views.js';
import { openSessionReport } from './session-report.js';
import { VIEWS } from './config.js';
import { destroyAll as destroyAllCharts } from './charts.js';

// ---------- Application state ----------
const state = {
  owner: null,
  range: { start: '', end: '' },
  master: { products: [], combos: [], comboItems: [], packages: [] },
  period: { sales: [], saleItems: [], movements: [], sessions: [], expenses: [], purchases: [] },
  currentView: 'overview'
};

// Stale-request guard: abort older loads when a new one starts.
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

// ---------- Data loading ----------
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

  if (token !== loadToken) return; // A newer load has started; drop results.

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

// ---------- View switching ----------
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

  // Chart.js measures on visible canvases only; render on activation.
  requestAnimationFrame(() => renderChartsForView(viewName, state));
}

// ---------- Auth ----------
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

// ---------- Boot ----------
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

// ---------- Wire up static events (all once) ----------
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

// Payment table interactions (event delegation — bound once)
$('paymentTxnRows').addEventListener('click', (event) => {
  const btn = event.target.closest('.txn-detail-btn');
  if (!btn) return;
  const row = $('txn-detail-' + btn.dataset.sale);
  if (row) row.hidden = !row.hidden;
});

// Debounce search so fast typing doesn't re-render on every keystroke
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

// Session report buttons (delegated)
$('operationsRows').addEventListener('click', (e) => {
  const btn = e.target.closest('.session-report-btn');
  if (btn) openSessionReport(btn.dataset.session, state);
});

$('closeSessionReport').addEventListener('click', () => $('sessionReportModal').close());
$('printSessionReport').addEventListener('click', () => window.print());

// Search inputs on other tables (simple client-side row filter)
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