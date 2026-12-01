import { $, money, num, esc } from './util.js';
import { totals, unitCount, groupedItems, saleMeta } from './data.js';

export function openSessionReport(sessionId, data) {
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