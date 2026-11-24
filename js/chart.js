// Thin wrappers around Chart.js with sane defaults for the dashboard look.
import { compactAxis } from './utils.js';

const FONT_FAMILY = "'Plus Jakarta Sans', system-ui, sans-serif";
const ORANGE = '#d9783d';
const BLUE   = '#5488c7';

const registry = new Map(); // canvasId -> Chart instance (destroyed on re-render)

function destroy(canvasId) {
  const prev = registry.get(canvasId);
  if (prev) { try { prev.destroy(); } catch {} }
  registry.delete(canvasId);
}

export function renderLineChart(canvasId, { labels, values, details = [], isMoney = false }) {
  const c = document.getElementById(canvasId);
  if (!c || !window.Chart) return;
  destroy(canvasId);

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
        fill: true,
        tension: 0.4,
        borderWidth: 2.5,
        pointRadius: 3,
        pointHoverRadius: 6,
        pointBackgroundColor: '#fff',
        pointBorderColor: ORANGE,
        pointBorderWidth: 2,
        pointHoverBorderWidth: 3,
        pointHoverBackgroundColor: '#fff'
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'nearest', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: 'rgba(255,255,255,.98)',
          titleColor: '#2f382e',
          bodyColor: '#586054',
          borderColor: '#e8e4dc',
          borderWidth: 1,
          padding: 11,
          cornerRadius: 10,
          displayColors: false,
          titleFont: { family: FONT_FAMILY, size: 11, weight: '600' },
          bodyFont:  { family: FONT_FAMILY, size: 10 },
          callbacks: {
            title: (items) => {
              const i = items[0].dataIndex;
              return details[i]?.title || labels[i];
            },
            label: (item) => {
              const d = details[item.dataIndex];
              if (!d) return `${item.formattedValue}`;
              return d.rows.map(([k, v]) => `${k}: ${v}`);
            }
          }
        }
      },
      scales: {
        y: {
          beginAtZero: true,
          ticks: {
            color: '#92998f', font: { family: FONT_FAMILY, size: 10 },
            callback: (v) => compactAxis(v, isMoney)
          },
          grid: { color: '#edf0eb', drawBorder: false }
        },
        x: {
          ticks: { color: '#92998f', font: { family: FONT_FAMILY, size: 10 }, autoSkip: true, maxRotation: 0 },
          grid: { display: false }
        }
      }
    }
  });
  registry.set(canvasId, chart);
}

export function renderBarChart(canvasId, { labels, values, details = [], isMoney = false }) {
  const c = document.getElementById(canvasId);
  if (!c || !window.Chart) return;
  destroy(canvasId);

  const chart = new window.Chart(c, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Transaksi',
        data: values,
        backgroundColor: BLUE,
        hoverBackgroundColor: '#3f6ea8',
        borderRadius: 6,
        maxBarThickness: 22
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: 'rgba(255,255,255,.98)',
          titleColor: '#2f382e',
          bodyColor: '#586054',
          borderColor: '#e8e4dc',
          borderWidth: 1,
          padding: 11,
          cornerRadius: 10,
          displayColors: false,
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
        y: {
          beginAtZero: true,
          ticks: {
            color: '#92998f', font: { family: FONT_FAMILY, size: 10 },
            callback: (v) => compactAxis(v, isMoney)
          },
          grid: { color: '#edf0eb', drawBorder: false }
        },
        x: {
          ticks: { color: '#92998f', font: { family: FONT_FAMILY, size: 10 } },
          grid: { display: false }
        }
      }
    }
  });
  registry.set(canvasId, chart);
}

export function destroyAll() {
  for (const id of [...registry.keys()]) destroy(id);
}