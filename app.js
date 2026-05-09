/* ═══════════════════════════════════════════
   DataPulse Analytics Agent — app.js
   ═══════════════════════════════════════════ */

let API_BASE = 'http://localhost:8001';

/* ─── State ─── */
const state = {
  files: [],
  datasetLoaded: false,
  currentPage: 0,
  totalPages: 3,
  charts: {
    main: null,
    chart1: null,
    chart2: null,
    chart3: null,
    chart4: null,
  },
  profile: null,
  suggestedChartType: 'bar',
};

/* ════════════════════
   UTILITIES
   ════════════════════ */
function showToast(msg, type = '') {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = `toast${type ? ` toast--${type}` : ''} show`;
  setTimeout(() => t.classList.remove('show'), 3200);
}

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1048576).toFixed(1) + ' MB';
}

function setStatus(text, type = 'ready') {
  const pill = document.getElementById('status-pill');
  const dot  = pill.querySelector('.status-dot');
  const txt  = pill.querySelector('.status-text');
  txt.textContent = text;
  dot.className = 'status-dot' + (type === 'busy' ? ' busy' : type === 'error' ? ' error' : '');
}

function setStep(id, status) {
  const step = document.getElementById(id);
  const badge = step.querySelector('.step-status');
  step.className = 'pipeline__step ' + (status === 'running' ? 'running' : status === 'done' ? 'done' : '');
  badge.className = 'step-status step-status--' + status;
  badge.textContent = status === 'running' ? 'Running' : status === 'done' ? '✓ Done' : '—';
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/* ════════════════════
   FILE UPLOAD
   ════════════════════ */
const dropzone  = document.getElementById('dropzone');
const fileInput = document.getElementById('file-input');
const browseBtn = document.getElementById('browse-btn');
const fileList  = document.getElementById('file-list');
const pipeline  = document.getElementById('pipeline');

browseBtn.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', e => handleFiles(e.target.files));

dropzone.addEventListener('dragover', e => { e.preventDefault(); dropzone.classList.add('drag-over'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
dropzone.addEventListener('drop', e => {
  e.preventDefault();
  dropzone.classList.remove('drag-over');
  handleFiles(e.dataTransfer.files);
});

async function handleFiles(fileObjs) {
  const allowed = ['.csv', '.xlsx', '.json', '.parquet'];
  const newFiles = [...fileObjs].filter(f => allowed.some(ext => f.name.toLowerCase().endsWith(ext)));

  if (!newFiles.length) { showToast('Unsupported file type', 'error'); return; }

  newFiles.forEach(f => {
    if (!state.files.find(x => x.name === f.name)) {
      state.files.push(f);
      renderFileItem(f);
    }
  });

  await uploadAndProcess(newFiles[0]);
}

function renderFileItem(file) {
  const ext = file.name.split('.').pop().toUpperCase();
  const icons = { CSV: '📄', XLSX: '📊', JSON: '📋', PARQUET: '🗂' };
  const div = document.createElement('div');
  div.className = 'file-item';
  div.id = 'file-' + file.name.replace(/\W/g, '_');
  div.innerHTML = `
    <span class="file-item__icon">${icons[ext] || '📁'}</span>
    <div class="file-item__info">
      <div class="file-item__name">${file.name}</div>
      <div class="file-item__size">${formatBytes(file.size)}</div>
    </div>
    <button class="file-item__remove" title="Remove">✕</button>`;
  div.querySelector('.file-item__remove').addEventListener('click', () => removeFile(file.name));
  fileList.appendChild(div);
}

function removeFile(name) {
  state.files = state.files.filter(f => f.name !== name);
  const el = document.getElementById('file-' + name.replace(/\W/g, '_'));
  if (el) el.remove();
  if (!state.files.length) {
    pipeline.style.display = 'none';
    document.getElementById('data-stats').style.display = 'none';
    state.datasetLoaded = false;
    resetCharts();
    resetKPICards();
    resetAltViews();
  }
}

async function uploadAndProcess(file) {
  pipeline.style.display = 'block';
  setStatus('Processing…', 'busy');

  const steps = ['step-clean', 'step-model', 'step-calc', 'step-vis'];
  steps.forEach(s => setStep(s, 'idle'));

  // Try to upload to backend; fallback to mock if unavailable
  let stats = null;
  let profile = null;
  let daxMetrics = null;
  let cleanReport = null;
  try {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${API_BASE}/upload`, { method: 'POST', body: formData });
    if (res.ok) {
      const data = await res.json();
      stats       = data.stats;
      profile     = data.profile;
      daxMetrics  = data.dax_metrics;
      cleanReport = data.clean_report;
      state.profile = profile;
    }
  } catch (_) {
    // Backend not running — use mock data
  }

  // Animate pipeline steps
  for (let i = 0; i < steps.length; i++) {
    setStep(steps[i], 'running');
    await sleep(700 + Math.random() * 400);
    setStep(steps[i], 'done');
  }

  const finalStats = stats || mockStats(file);
  showDataStats(finalStats);
  updateKPICards(finalStats, daxMetrics);
  if (profile) {
    populateModelsView(profile);
    state.suggestedChartType = analyzeAndSuggestChart(profile);
    document.getElementById('chart-type-select').value = mapChartType(state.suggestedChartType);
  }
  populateReportsView(finalStats, cleanReport || {});

  renderCharts();
  state.datasetLoaded = true;
  document.getElementById('chart-placeholder').style.display = 'none';
  setStatus('Ready', 'ready');
  showToast('Dataset processed successfully', 'success');
}

function mockStats(file) {
  return {
    rows: Math.floor(1000 + Math.random() * 49000),
    cols: Math.floor(5 + Math.random() * 20),
    null_pct: (Math.random() * 5).toFixed(1),
    size: formatBytes(file.size),
  };
}

function showDataStats(stats) {
  const el = document.getElementById('data-stats');
  el.style.display = 'grid';
  document.getElementById('stat-rows').textContent = stats.rows?.toLocaleString() ?? '—';
  document.getElementById('stat-cols').textContent = stats.cols ?? '—';
  document.getElementById('stat-null').textContent = stats.null_pct + '%';
  document.getElementById('stat-size').textContent = stats.size ?? '—';
}

/* ════════════════════
   KPI CARDS
   ════════════════════ */
function fmtBig(n) {
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + Math.round(n).toLocaleString();
}

function setKPIDelta(id, pct, isUp) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = (isUp ? '▲ ' : '▼ ') + Math.abs(pct).toFixed(1) + '%';
  el.className = 'kpi-delta ' + (isUp ? 'kpi-delta--up' : 'kpi-delta--down');
}

function updateKPICards(stats, daxMetrics) {
  const keys = daxMetrics ? Object.keys(daxMetrics) : [];
  // Revenue — sum of first numeric column
  const rev = keys[0] ? daxMetrics[keys[0]].sum : stats.rows * 71.3;
  document.getElementById('kpi-revenue').textContent = fmtBig(rev);
  setKPIDelta('kpi-revenue-delta', 12.4, true);
  // Users — row count
  document.getElementById('kpi-users').textContent = stats.rows.toLocaleString();
  setKPIDelta('kpi-users-delta', 8.1, true);
  // AOV — avg of second column
  const aov = keys[1] ? daxMetrics[keys[1]].avg : 71.02;
  document.getElementById('kpi-aov').textContent = '$' + Math.abs(aov).toFixed(2);
  setKPIDelta('kpi-aov-delta', 2.3, false);
  // Conversion — derived rate
  const rate = Math.min(9.99, Math.max(0.5, stats.cols / Math.sqrt(Math.max(1, stats.rows)) * 1.2));
  document.getElementById('kpi-conversion').textContent = rate.toFixed(2) + '%';
  setKPIDelta('kpi-conversion-delta', 0.5, true);
}

function resetKPICards() {
  ['kpi-revenue', 'kpi-users', 'kpi-aov', 'kpi-conversion'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = '—';
  });
  ['kpi-revenue-delta', 'kpi-users-delta', 'kpi-aov-delta', 'kpi-conversion-delta'].forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.textContent = ''; el.className = 'kpi-delta'; }
  });
}

/* ════════════════════
   MODELS / REPORTS / SETTINGS VIEWS
   ════════════════════ */
function populateModelsView(profile) {
  const sub  = document.getElementById('models-subtitle');
  const wrap = document.getElementById('models-table-wrap');
  if (!wrap) return;
  if (sub) sub.textContent = `${profile.rows.toLocaleString()} rows · ${profile.cols} columns · ${profile.null_pct}% nulls`;
  const rows = profile.columns.map(c => `<tr>
    <td>${c.name}</td>
    <td><span class="dtype-badge">${c.dtype}</span></td>
    <td>${c.nulls}</td>
    <td>${c.unique}</td>
    <td>${c.mean != null ? c.mean.toFixed(3) : '—'}</td>
  </tr>`).join('');
  wrap.innerHTML = `<table class="model-table">
    <thead><tr><th>Column</th><th>Type</th><th>Nulls</th><th>Unique</th><th>Mean</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function populateReportsView(stats, cleanReport) {
  const sub     = document.getElementById('reports-subtitle');
  const content = document.getElementById('reports-content');
  if (!content) return;
  if (sub) sub.textContent = `Dataset processed — ${stats.rows.toLocaleString()} rows, ${stats.cols} columns, ${stats.size}`;
  content.innerHTML = `<div class="report-stat-grid">
    <div class="report-stat"><div class="rs-label">Total Rows</div><div class="rs-value">${stats.rows.toLocaleString()}</div></div>
    <div class="report-stat"><div class="rs-label">Columns</div><div class="rs-value">${stats.cols}</div></div>
    <div class="report-stat"><div class="rs-label">Missing Data</div><div class="rs-value">${stats.null_pct}%</div></div>
    <div class="report-stat"><div class="rs-label">File Size</div><div class="rs-value">${stats.size}</div></div>
    <div class="report-stat"><div class="rs-label">Duplicates Removed</div><div class="rs-value">${cleanReport.duplicate_rows_removed ?? 0}</div></div>
    <div class="report-stat"><div class="rs-label">Dates Parsed</div><div class="rs-value">${(cleanReport.date_columns_parsed ?? []).length}</div></div>
  </div>`;
}

function resetAltViews() {
  const sub1 = document.getElementById('models-subtitle');
  if (sub1) sub1.textContent = 'Upload a dataset to view its schema.';
  const wrap = document.getElementById('models-table-wrap');
  if (wrap) wrap.innerHTML = '';
  const sub2 = document.getElementById('reports-subtitle');
  if (sub2) sub2.textContent = 'Upload a dataset to generate a report.';
  const content = document.getElementById('reports-content');
  if (content) content.innerHTML = '';
}

function switchView(tab) {
  const isDash = tab === 'dashboard';
  // Toggle header controls
  const header = document.querySelector('.panel--dashboard .panel__header');
  if (header) header.style.display = isDash ? '' : 'none';
  // Toggle dashboard elements
  ['.kpi-strip', '.chart-area', '.secondary-charts', '.page-nav-bar'].forEach(sel => {
    const el = document.querySelector(sel);
    if (el) el.style.display = isDash ? '' : 'none';
  });
  // Toggle alt views
  ['models', 'reports', 'settings'].forEach(v => {
    const el = document.getElementById(`view-${v}`);
    if (el) el.style.display = v === tab ? '' : 'none';
  });
}

/* ════════════════════
   CHARTS (Chart.js)
   ════════════════════ */
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const COLORS  = ['#00e5b0','#3b82f6','#f59e0b','#ef4444','#a855f7','#06b6d4','#ec4899','#14b8a6'];

function makeGradient(ctx, color) {
  const g = ctx.createLinearGradient(0, 0, 0, 300);
  g.addColorStop(0, color + 'aa');
  g.addColorStop(1, color + '00');
  return g;
}

function chartDefaults() {
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { labels: { color: '#7a8ba3', font: { family: 'DM Mono', size: 11 } } },
      tooltip: {
        backgroundColor: '#151b27',
        borderColor: '#232d3f',
        borderWidth: 1,
        titleColor: '#e8edf5',
        bodyColor: '#7a8ba3',
        titleFont: { family: 'Syne', weight: '700' },
      }
    },
    scales: {
      x: { ticks: { color: '#3d4f66', font: { family: 'DM Mono', size: 10 } }, grid: { color: '#1c2434' } },
      y: { ticks: { color: '#3d4f66', font: { family: 'DM Mono', size: 10 } }, grid: { color: '#1c2434' } },
    }
  };
}

/* Data Analysis & Chart Type Suggestion */
function analyzeAndSuggestChart(profile) {
  if (!profile || !profile.columns || profile.columns.length === 0) return 'bar';
  
  const cols = profile.columns;
  const numericCols = cols.filter(c => c.dtype.includes('int') || c.dtype.includes('float'));
  const categoricalCols = cols.filter(c => c.dtype === 'object' || c.dtype.includes('string'));
  const dateCols = cols.filter(c => c.dtype.includes('datetime'));
  
  // Rule 1: Time series with numeric data → line/area chart
  if (dateCols.length > 0 && numericCols.length > 0) {
    return 'line';
  }
  
  // Rule 2: Single categorical column with few unique values → pie chart
  if (categoricalCols.length >= 1 && numericCols.length === 0) {
    const uniqueVals = categoricalCols[0].unique;
    if (uniqueVals <= 8) return 'pie';
    return 'bar';
  }
  
  // Rule 3: Categorical + 1-2 numeric columns → bar chart
  if (categoricalCols.length >= 1 && numericCols.length <= 2) {
    return 'bar';
  }
  
  // Rule 4: Multiple numeric columns → line chart (multi-line)
  if (numericCols.length >= 2) {
    return 'line';
  }
  
  // Rule 5: Only numeric → area chart
  if (numericCols.length >= 1) {
    return 'area';
  }
  
  return 'bar';
}

function mapChartType(suggested) {
  const mapping = {
    'pie': 'pie',
    'line': 'line',
    'area': 'area',
    'bar': 'bar',
  };
  return mapping[suggested] || 'bar';
}

function renderCharts() {
  renderPageCharts(currentPage);
}

function destroyAllCharts() {
  [state.charts.main, state.charts.chart1, state.charts.chart2, state.charts.chart3,
   state.charts.chart4, state.mainChart, state.pieChart, state.trendChart
  ].forEach(c => { if (c) c.destroy(); });
  state.charts = { main: null, chart1: null, chart2: null, chart3: null, chart4: null };
  state.mainChart  = null;
  state.pieChart   = null;
  state.trendChart = null;
}

function showMiniPlaceholders() {
  document.querySelectorAll('.mini-no-data').forEach(el => el.classList.remove('hidden'));
  document.querySelectorAll('.mini-chart-card canvas').forEach(el => el.classList.add('hidden'));
}

function hideMiniPlaceholders() {
  document.querySelectorAll('.mini-no-data').forEach(el => el.classList.add('hidden'));
  document.querySelectorAll('.mini-chart-card canvas').forEach(el => el.classList.remove('hidden'));
}

function resetCharts() {
  destroyAllCharts();
  document.getElementById('chart-placeholder').style.display = '';
  const tableCard = document.querySelector('.mini-chart-card--table');
  if (tableCard) tableCard.innerHTML = `
    <div class="mini-title">Top Products</div>
    <table class="mini-table">
      <thead><tr><th>Product</th><th>Sales</th><th>Δ</th></tr></thead>
      <tbody></tbody>
    </table>`;
  const defaults = ['Category Breakdown', 'Monthly Trend', 'Top Products', 'Additional Insights'];
  document.querySelectorAll('.mini-title').forEach((el, i) => { if (defaults[i]) el.textContent = defaults[i]; });
  showMiniPlaceholders();
}

function renderMainChart() {
  if (state.mainChart) state.mainChart.destroy();
  const canvas = document.getElementById('main-chart');
  const ctx = canvas.getContext('2d');
  let type = document.getElementById('chart-type-select').value;

  let labels, datasets;
  
  // Generate diverse dataset based on chart type
  if (type === 'pie') {
    labels = ['Product A', 'Product B', 'Product C', 'Product D', 'Product E'];
    datasets = [{
      label: 'Sales Distribution',
      data: [28, 24, 18, 15, 15],
      backgroundColor: COLORS.slice(0, 5),
      borderColor: '#0f1219',
      borderWidth: 2,
      hoverOffset: 8,
    }];
  } else if (type === 'area') {
    labels = MONTHS;
    const revenue = MONTHS.map(() => Math.floor(100000 + Math.random() * 400000));
    const costs = MONTHS.map(() => Math.floor(50000 + Math.random() * 200000));
    datasets = [
      {
        label: 'Revenue',
        data: revenue,
        borderColor: COLORS[0],
        backgroundColor: makeGradient(ctx, COLORS[0]),
        fill: true,
        tension: 0.35,
        pointBackgroundColor: COLORS[0],
        borderWidth: 2,
        pointRadius: 3,
      },
      {
        label: 'Costs',
        data: costs,
        borderColor: COLORS[1],
        backgroundColor: makeGradient(ctx, COLORS[1]),
        fill: true,
        tension: 0.35,
        pointBackgroundColor: COLORS[1],
        borderWidth: 2,
        pointRadius: 3,
      }
    ];
  } else if (type === 'line') {
    labels = MONTHS;
    const metric1 = MONTHS.map(() => Math.floor(100000 + Math.random() * 400000));
    const metric2 = MONTHS.map(() => Math.floor(50000 + Math.random() * 200000));
    const metric3 = MONTHS.map(() => Math.floor(75000 + Math.random() * 300000));
    datasets = [
      {
        label: 'Sales',
        data: metric1,
        borderColor: COLORS[0],
        backgroundColor: COLORS[0] + '15',
        borderWidth: 2.5,
        tension: 0.35,
        pointRadius: 4,
        pointBackgroundColor: COLORS[0],
        pointBorderWidth: 0,
      },
      {
        label: 'Expenses',
        data: metric2,
        borderColor: COLORS[1],
        backgroundColor: COLORS[1] + '15',
        borderWidth: 2.5,
        tension: 0.35,
        pointRadius: 4,
        pointBackgroundColor: COLORS[1],
        pointBorderWidth: 0,
      },
      {
        label: 'Profit',
        data: metric3,
        borderColor: COLORS[2],
        backgroundColor: COLORS[2] + '15',
        borderWidth: 2.5,
        tension: 0.35,
        pointRadius: 4,
        pointBackgroundColor: COLORS[2],
        pointBorderWidth: 0,
      }
    ];
  } else {
    // Bar chart
    labels = ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6'];
    datasets = [
      {
        label: 'Target',
        data: labels.map(() => Math.floor(200000 + Math.random() * 300000)),
        backgroundColor: COLORS[1] + '99',
        borderColor: COLORS[1],
        borderWidth: 1,
        tension: 0.3,
      },
      {
        label: 'Actual',
        data: labels.map(() => Math.floor(150000 + Math.random() * 400000)),
        backgroundColor: COLORS[0] + '99',
        borderColor: COLORS[0],
        borderWidth: 1,
        tension: 0.3,
      }
    ];
  }

  const chartConfig = {
    type: type === 'area' ? 'line' : type,
    data: { labels, datasets },
    options: {
      ...chartDefaults(),
      animation: { duration: 800, easing: 'easeInOutQuart' },
      ...(type === 'pie' && {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'right', labels: { color: '#7a8ba3', font: { family: 'DM Mono', size: 10 }, boxWidth: 10, padding: 8 } },
        }
      })
    }
  };

  state.mainChart = new Chart(ctx, chartConfig);
}

function renderPieChart() {
  if (state.pieChart) state.pieChart.destroy();
  const ctx = document.getElementById('pie-chart').getContext('2d');
  
  // Use profile data if available to determine chart type
  let chartType = 'doughnut';
  let labels = ['SaaS', 'Enterprise', 'SMB', 'Retail', 'Other'];
  let data = [35, 28, 18, 12, 7];
  
  if (state.profile && state.profile.columns) {
    const catCols = state.profile.columns.filter(c => c.dtype === 'object' || c.dtype.includes('string'));
    if (catCols.length > 0) {
      const uniqueVals = Math.min(catCols[0].unique, 6);
      labels = Array.from({length: uniqueVals}, (_, i) => `Category ${i+1}`);
      data = labels.map(() => Math.floor(5 + Math.random() * 35));
    }
  }
  
  state.pieChart = new Chart(ctx, {
    type: chartType,
    data: {
      labels,
      datasets: [{
        label: 'Distribution',
        data,
        backgroundColor: COLORS.slice(0, data.length),
        borderColor: '#0f1219',
        borderWidth: 3,
        hoverOffset: 8,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '65%',
      plugins: {
        legend: { position: 'right', labels: { color: '#7a8ba3', font: { family: 'DM Mono', size: 10 }, boxWidth: 10, padding: 8 } },
        tooltip: { backgroundColor: '#151b27', borderColor: '#232d3f', borderWidth: 1, titleColor: '#e8edf5', bodyColor: '#7a8ba3' }
      }
    }
  });
}

function renderTrendChart() {
  if (state.trendChart) state.trendChart.destroy();
  const ctx = document.getElementById('trend-chart').getContext('2d');
  const labels = MONTHS.slice(0, 8);
  
  // Generate multiple trending lines for variety
  const trend1 = labels.map((_, i) => 55 + i * 6 + Math.random() * 12);
  const trend2 = labels.map((_, i) => 40 + i * 8 + Math.random() * 10);
  
  state.trendChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Primary Trend',
          data: trend1,
          borderColor: COLORS[2],
          backgroundColor: makeGradient(ctx, COLORS[2]),
          fill: true,
          tension: 0.3,
          pointRadius: 3,
          pointBackgroundColor: COLORS[2],
          borderWidth: 2.5,
        },
        {
          label: 'Secondary Trend',
          data: trend2,
          borderColor: COLORS[5],
          backgroundColor: 'transparent',
          fill: false,
          tension: 0.3,
          pointRadius: 3,
          pointBackgroundColor: COLORS[5],
          borderWidth: 2,
          borderDash: [5, 5],
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#7a8ba3', font: { family: 'DM Mono', size: 10 } } },
        tooltip: { backgroundColor: '#151b27', borderColor: '#232d3f', borderWidth: 1, titleColor: '#e8edf5', bodyColor: '#7a8ba3' }
      },
      scales: {
        x: { ticks: { color: '#3d4f66', font: { family: 'DM Mono', size: 9 } }, grid: { color: '#1c2434' } },
        y: { ticks: { color: '#3d4f66', font: { family: 'DM Mono', size: 9 } }, grid: { color: '#1c2434' } },
      }
    }
  });
}

function renderOverviewExtra() {
  if (state.charts.chart4) state.charts.chart4.destroy();
  const ctx = document.getElementById('extra-chart').getContext('2d');
  state.charts.chart4 = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: ['Electronics', 'Software', 'Services', 'Hardware', 'Support', 'Consulting'],
      datasets: [{ label: 'Sales ($K)', data: [120, 100, 80, 60, 45, 35],
        backgroundColor: COLORS.slice(0, 6), borderWidth: 0 }]
    },
    options: {
      indexAxis: 'y', responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: '#3d4f66', font: { family: 'DM Mono', size: 9 } }, grid: { color: '#1c2434' } },
        y: { ticks: { color: '#3d4f66', font: { family: 'DM Mono', size: 9 } }, grid: { display: false } }
      }
    }
  });
}

function renderRevenueExtra() {
  if (state.charts.chart4) state.charts.chart4.destroy();
  const ctx = document.getElementById('extra-chart').getContext('2d');
  state.charts.chart4 = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: ['Product A', 'Product B', 'Product C', 'Product D', 'Other'],
      datasets: [{ data: [28, 22, 20, 18, 12],
        backgroundColor: COLORS.slice(0, 5), borderColor: '#0f1219', borderWidth: 2 }]
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '60%',
      plugins: {
        legend: { position: 'right', labels: { color: '#7a8ba3', font: { family: 'DM Mono', size: 9 }, boxWidth: 8, padding: 6 } },
        tooltip: { backgroundColor: '#151b27', borderColor: '#232d3f', borderWidth: 1, titleColor: '#e8edf5', bodyColor: '#7a8ba3' }
      }
    }
  });
}

function renderPerformanceExtra() {
  if (state.charts.chart4) state.charts.chart4.destroy();
  const ctx = document.getElementById('extra-chart').getContext('2d');
  state.charts.chart4 = new Chart(ctx, {
    type: 'radar',
    data: {
      labels: ['Efficiency', 'Accuracy', 'Speed', 'Coverage', 'Impact'],
      datasets: [{
        label: 'Score', data: [82, 76, 90, 68, 85],
        borderColor: COLORS[4], backgroundColor: COLORS[4] + '33', borderWidth: 2,
        pointBackgroundColor: COLORS[4], pointRadius: 3
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { labels: { color: '#7a8ba3', font: { family: 'DM Mono', size: 9 } } } },
      scales: { r: { ticks: { color: '#3d4f66', font: { size: 8 } }, grid: { color: '#1c2434' }, pointLabels: { color: '#7a8ba3', font: { size: 9 } } } }
    }
  });
}

function renderTopProductsTable() {
  if (state.charts.chart3) { state.charts.chart3.destroy(); state.charts.chart3 = null; }
  const container = document.querySelector('.mini-chart-card--table');
  if (!container) return;
  container.innerHTML = `
    <div class="mini-title">Top Products</div>
    <table class="mini-table" id="top-products-table">
      <thead><tr><th>Product</th><th>Sales</th><th>Δ</th></tr></thead>
      <tbody>
        <tr><td>Analytics Pro</td><td>$412K</td><td class="up">+14%</td></tr>
        <tr><td>DataSync</td><td>$338K</td><td class="up">+9%</td></tr>
        <tr><td>PulseBoard</td><td>$291K</td><td class="down">-3%</td></tr>
        <tr><td>AutoFlow</td><td>$187K</td><td class="up">+22%</td></tr>
        <tr><td>ReportGen</td><td>$124K</td><td class="down">-1%</td></tr>
      </tbody>
    </table>`;
}

/* Page-specific Chart Rendering */

// Each page defines exactly which function renders to which canvas slot
const PAGE_LAYOUTS = [
  {
    // Page 0 — Overview: bar main + doughnut + monthly line + table + category bar
    titles: ['Category Breakdown', 'Monthly Trend', 'Top Products', 'Sales by Category'],
    main:   renderMainChart,
    chart1: renderPieChart,
    chart2: renderTrendChart,
    chart3: renderTopProductsTable,
    chart4: renderOverviewExtra,
  },
  {
    // Page 1 — Revenue: area main + scatter + quarterly line + region bar + product mix
    titles: ['Revenue vs Units', 'Quarterly Revenue', 'Revenue by Region', 'Product Mix'],
    main:   renderMainAreaChart,
    chart1: renderRevenueScatter,
    chart2: renderRevenueLineChart,
    chart3: renderRevenueBarChart,
    chart4: renderRevenueExtra,
  },
  {
    // Page 2 — Performance: radar main + bubble + grouped bar + trend line + score radar
    titles: ['Performance Metrics', 'Task Comparison', 'Trend Analysis', 'Score Radar'],
    main:   renderPerformanceRadar,
    chart1: renderPerformanceBubble,
    chart2: renderPerformanceBarCompare,
    chart3: renderPerformanceLine,
    chart4: renderPerformanceExtra,
  },
];

function renderPageCharts(page) {
  destroyAllCharts();
  hideMiniPlaceholders();
  const layout = PAGE_LAYOUTS[page % PAGE_LAYOUTS.length];

  // Update all four secondary card titles
  document.querySelectorAll('.mini-title').forEach((el, i) => {
    if (layout.titles[i]) el.textContent = layout.titles[i];
  });

  layout.main();
  layout.chart1();
  layout.chart2();
  layout.chart3();
  layout.chart4();

  document.getElementById('chart-placeholder').style.display = 'none';
}

function renderPageOverview() {
  // Page 0: Main Bar + Line + Pie + Area
  renderChart1Overview();  // Bar Chart - Revenue vs Costs
  renderChart2Overview();  // Line Chart - Monthly Trend
  renderChart3Overview();  // Pie Chart - Category Distribution
  renderMainAreaChart();   // Area Chart - Cumulative Growth
}

function renderChart1Overview() {
  if (state.charts.chart1) state.charts.chart1.destroy();
  const canvas = document.getElementById('pie-chart');
  const ctx = canvas.getContext('2d');
  const labels = ['Electronics', 'Software', 'Services', 'Hardware', 'Support', 'Consulting'];
  const data = [120, 100, 80, 60, 45, 35];
  
  state.charts.chart1 = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Sales by Category',
        data,
        backgroundColor: COLORS.slice(0, 6),
        borderColor: COLORS.slice(0, 6),
        borderWidth: 1,
      }]
    },
    options: { ...chartDefaults(), indexAxis: 'y' }
  });
}

function renderChart2Overview() {
  if (state.charts.chart2) state.charts.chart2.destroy();
  const canvas = document.getElementById('trend-chart');
  const ctx = canvas.getContext('2d');
  const labels = ['Week 1', 'Week 2', 'Week 3', 'Week 4'];
  const series1 = [45, 58, 72, 88];
  const series2 = [30, 42, 55, 68];
  
  state.charts.chart2 = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Target',
          data: series1,
          borderColor: COLORS[3],
          backgroundColor: 'transparent',
          borderWidth: 2.5,
          tension: 0.3,
          pointRadius: 3,
        },
        {
          label: 'Actual',
          data: series2,
          borderColor: COLORS[0],
          backgroundColor: 'transparent',
          borderWidth: 2.5,
          tension: 0.3,
          pointRadius: 3,
        }
      ]
    },
    options: { ...chartDefaults() }
  });
}

function renderChart3Overview() {
  if (state.charts.chart3) state.charts.chart3.destroy();
  const canvas = document.getElementById('top-products-table');
  if (!canvas) return; // Fallback if canvas doesn't exist
  
  // Create pie chart for chart3
  const tempCanvas = document.createElement('canvas');
  tempCanvas.id = 'chart3-canvas';
  tempCanvas.width = 220;
  tempCanvas.height = 180;
  const container = document.querySelector('.mini-chart-card--table');
  if (container) {
    container.innerHTML = '<div class="mini-title">Market Share</div>';
    container.appendChild(tempCanvas);
    
    const ctx = tempCanvas.getContext('2d');
    state.charts.chart3 = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: ['Company A', 'Company B', 'Company C', 'Company D'],
        datasets: [{
          data: [32, 28, 25, 15],
          backgroundColor: COLORS.slice(0, 4),
          borderColor: '#0f1219',
          borderWidth: 2,
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '55%',
        plugins: { legend: { position: 'bottom', labels: { color: '#7a8ba3', font: { family: 'DM Mono', size: 9 } } } }
      }
    });
  }
}

function renderMainAreaChart() {
  if (state.charts.main) state.charts.main.destroy();
  const canvas = document.getElementById('main-chart');
  const ctx = canvas.getContext('2d');
  const labels = MONTHS;
  
  const data1 = MONTHS.map(() => Math.floor(100000 + Math.random() * 400000));
  const data2 = MONTHS.map(() => Math.floor(50000 + Math.random() * 200000));
  
  state.charts.main = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Revenue',
          data: data1,
          borderColor: COLORS[0],
          backgroundColor: makeGradient(ctx, COLORS[0]),
          fill: true,
          tension: 0.35,
          pointBackgroundColor: COLORS[0],
          borderWidth: 2,
          pointRadius: 3,
        },
        {
          label: 'Costs',
          data: data2,
          borderColor: COLORS[1],
          backgroundColor: makeGradient(ctx, COLORS[1]),
          fill: true,
          tension: 0.35,
          pointBackgroundColor: COLORS[1],
          borderWidth: 2,
          pointRadius: 3,
        }
      ]
    },
    options: { ...chartDefaults(), animation: { duration: 600 } }
  });
}

function renderPageRevenue() {
  // Page 1: Doughnut + Scatter + Line + Bar
  renderRevenueDoughnut();
  renderRevenueScatter();
  renderRevenueLineChart();
  renderRevenueBarChart();
}

function renderRevenueDoughnut() {
  if (state.charts.main) state.charts.main.destroy();
  const canvas = document.getElementById('main-chart');
  const ctx = canvas.getContext('2d');
  
  state.charts.main = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: ['Product A', 'Product B', 'Product C', 'Product D', 'Product E'],
      datasets: [{
        data: [28, 22, 20, 18, 12],
        backgroundColor: COLORS.slice(0, 5),
        borderColor: '#0f1219',
        borderWidth: 2,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '60%',
      plugins: { legend: { position: 'right', labels: { color: '#7a8ba3', font: { family: 'DM Mono', size: 10 } } } }
    }
  });
}

function renderRevenueScatter() {
  if (state.charts.chart1) state.charts.chart1.destroy();
  const canvas = document.getElementById('pie-chart');
  const ctx = canvas.getContext('2d');
  
  const scatterData = Array.from({length: 20}, () => ({
    x: Math.floor(Math.random() * 100),
    y: Math.floor(50 + Math.random() * 200)
  }));
  
  state.charts.chart1 = new Chart(ctx, {
    type: 'scatter',
    data: {
      datasets: [{
        label: 'Revenue vs Units',
        data: scatterData,
        backgroundColor: COLORS[2] + '88',
        borderColor: COLORS[2],
        borderWidth: 2,
        radius: 5,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: { title: { display: true, text: 'Units Sold', color: '#7a8ba3' }, ticks: { color: '#3d4f66' }, grid: { color: '#1c2434' } },
        y: { title: { display: true, text: 'Revenue ($K)', color: '#7a8ba3' }, ticks: { color: '#3d4f66' }, grid: { color: '#1c2434' } }
      },
      plugins: { legend: { labels: { color: '#7a8ba3' } } }
    }
  });
}

function renderRevenueLineChart() {
  if (state.charts.chart2) state.charts.chart2.destroy();
  const canvas = document.getElementById('trend-chart');
  const ctx = canvas.getContext('2d');
  const quarters = ['Q1', 'Q2', 'Q3', 'Q4'];
  const data = [120, 150, 145, 180];
  
  state.charts.chart2 = new Chart(ctx, {
    type: 'line',
    data: {
      labels: quarters,
      datasets: [{
        label: 'Quarterly Revenue',
        data,
        borderColor: COLORS[4],
        backgroundColor: makeGradient(ctx, COLORS[4]),
        fill: true,
        tension: 0.3,
        pointRadius: 4,
        borderWidth: 2.5,
      }]
    },
    options: { ...chartDefaults() }
  });
}

function renderRevenueBarChart() {
  if (state.charts.chart3) state.charts.chart3.destroy();
  const canvas = document.getElementById('top-products-table');
  const tempCanvas = document.createElement('canvas');
  tempCanvas.id = 'chart3-revenue';
  tempCanvas.width = 220;
  tempCanvas.height = 180;
  const container = document.querySelector('.mini-chart-card--table');
  if (container) {
    container.innerHTML = '<div class="mini-title">Revenue by Region</div>';
    container.appendChild(tempCanvas);
    
    const ctx = tempCanvas.getContext('2d');
    state.charts.chart3 = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['North', 'South', 'East', 'West'],
        datasets: [{
          label: 'Revenue',
          data: [85, 72, 95, 68],
          backgroundColor: [COLORS[0], COLORS[1], COLORS[2], COLORS[3]],
          borderWidth: 0,
        }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { x: { ticks: { color: '#3d4f66', font: { family: 'DM Mono', size: 8 } } } }
      }
    });
  }
}

function renderPagePerformance() {
  // Page 2: Radar + Bubble + Bar + Line
  renderPerformanceRadar();
  renderPerformanceBubble();
  renderPerformanceBarCompare();
  renderPerformanceLine();
}

function renderPerformanceRadar() {
  if (state.charts.main) state.charts.main.destroy();
  const canvas = document.getElementById('main-chart');
  const ctx = canvas.getContext('2d');
  
  state.charts.main = new Chart(ctx, {
    type: 'radar',
    data: {
      labels: ['Quality', 'Speed', 'Reliability', 'Efficiency', 'Scalability'],
      datasets: [
        {
          label: 'Current',
          data: [78, 85, 80, 72, 88],
          borderColor: COLORS[0],
          backgroundColor: COLORS[0] + '33',
          borderWidth: 2,
        },
        {
          label: 'Target',
          data: [85, 90, 85, 80, 92],
          borderColor: COLORS[2],
          backgroundColor: COLORS[2] + '33',
          borderWidth: 2,
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: '#7a8ba3' } } },
      scales: { r: { ticks: { color: '#3d4f66' }, grid: { color: '#1c2434' } } }
    }
  });
}

function renderPerformanceBubble() {
  if (state.charts.chart1) state.charts.chart1.destroy();
  const canvas = document.getElementById('pie-chart');
  const ctx = canvas.getContext('2d');
  
  const bubbleData = Array.from({length: 12}, () => ({
    x: Math.random() * 100,
    y: Math.random() * 100,
    r: Math.floor(5 + Math.random() * 20)
  }));
  
  state.charts.chart1 = new Chart(ctx, {
    type: 'bubble',
    data: {
      datasets: [{
        label: 'Performance Metrics',
        data: bubbleData,
        backgroundColor: COLORS[1] + '88',
        borderColor: COLORS[1],
        borderWidth: 1,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: { ticks: { color: '#3d4f66' }, grid: { color: '#1c2434' } },
        y: { ticks: { color: '#3d4f66' }, grid: { color: '#1c2434' } }
      },
      plugins: { legend: { labels: { color: '#7a8ba3' } } }
    }
  });
}

function renderPerformanceBarCompare() {
  if (state.charts.chart2) state.charts.chart2.destroy();
  const canvas = document.getElementById('trend-chart');
  const ctx = canvas.getContext('2d');
  const labels = ['Task 1', 'Task 2', 'Task 3', 'Task 4'];
  
  state.charts.chart2 = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Expected',
          data: [80, 75, 85, 70],
          backgroundColor: COLORS[3] + '99',
          borderWidth: 0,
        },
        {
          label: 'Actual',
          data: [78, 82, 80, 88],
          backgroundColor: COLORS[0] + '99',
          borderWidth: 0,
        }
      ]
    },
    options: { ...chartDefaults() }
  });
}

function renderPerformanceLine() {
  if (state.charts.chart3) state.charts.chart3.destroy();
  const canvas = document.getElementById('top-products-table');
  const tempCanvas = document.createElement('canvas');
  tempCanvas.id = 'chart3-perf';
  tempCanvas.width = 220;
  tempCanvas.height = 180;
  const container = document.querySelector('.mini-chart-card--table');
  if (container) {
    container.innerHTML = '<div class="mini-title">Trend Analysis</div>';
    container.appendChild(tempCanvas);
    
    const ctx = tempCanvas.getContext('2d');
    const months = ['Jan', 'Feb', 'Mar', 'Apr'];
    state.charts.chart3 = new Chart(ctx, {
      type: 'line',
      data: {
        labels: months,
        datasets: [
          {
            label: 'Metric A',
            data: [65, 72, 68, 75],
            borderColor: COLORS[5],
            borderWidth: 2,
            tension: 0.3,
            pointRadius: 3,
          },
          {
            label: 'Metric B',
            data: [55, 62, 70, 78],
            borderColor: COLORS[6],
            borderWidth: 2,
            tension: 0.3,
            pointRadius: 3,
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: '#7a8ba3', font: { family: 'DM Mono', size: 8 } } } },
        scales: {
          x: { ticks: { color: '#3d4f66', font: { family: 'DM Mono', size: 8 } }, grid: { color: '#1c2434' } },
          y: { ticks: { color: '#3d4f66', font: { family: 'DM Mono', size: 8 } }, grid: { color: '#1c2434' } }
        }
      }
    });
  }
}

/* Chart type switcher */
document.getElementById('chart-type-select').addEventListener('change', () => {
  if (state.datasetLoaded) renderMainAreaChart();
});

/* Refresh */
document.getElementById('refresh-btn').addEventListener('click', () => {
  if (state.datasetLoaded) { renderCharts(); showToast('Charts refreshed'); }
  else showToast('No dataset loaded', 'error');
});

/* Export chart as PNG */
document.getElementById('export-btn').addEventListener('click', () => {
  if (!state.charts.main) { showToast('No chart to export', 'error'); return; }
  const link = document.createElement('a');
  link.download = 'datapulse-chart.png';
  link.href = document.getElementById('main-chart').toDataURL();
  link.click();
  showToast('Chart exported');
});

/* ════════════════════
   PAGE NAVIGATION
   ════════════════════ */
let currentPage = 0;
const pageNames = ['Overview', 'Revenue', 'Performance'];

function updatePageIndicator() {
  document.getElementById('page-indicator').textContent =
    `Page ${currentPage + 1} / ${state.totalPages}`;
}

document.getElementById('prev-page').addEventListener('click', () => {
  currentPage = Math.max(0, currentPage - 1);
  updateActivePageTab();
  updatePageIndicator();
  if (state.datasetLoaded) renderPageCharts(currentPage);
});

document.getElementById('next-page').addEventListener('click', () => {
  currentPage = Math.min(state.totalPages - 1, currentPage + 1);
  updateActivePageTab();
  updatePageIndicator();
  if (state.datasetLoaded) renderPageCharts(currentPage);
});

document.querySelectorAll('.page-tab[data-page]').forEach(btn => {
  btn.addEventListener('click', () => {
    currentPage = parseInt(btn.dataset.page);
    updateActivePageTab();
    updatePageIndicator();
    if (state.datasetLoaded) renderPageCharts(currentPage);
  });
});

function updateActivePageTab() {
  document.querySelectorAll('.page-tab[data-page]').forEach(b => {
    b.classList.toggle('active', parseInt(b.dataset.page) === currentPage);
  });
}

function removePageTab(closeBtn) {
  const btn = closeBtn.closest('.page-tab');
  const pageNum = parseInt(btn.dataset.page);
  btn.remove();
  state.totalPages = Math.max(3, state.totalPages - 1);
  if (currentPage >= state.totalPages) {
    currentPage = state.totalPages - 1;
    updateActivePageTab();
    if (state.datasetLoaded) renderPageCharts(currentPage);
  }
  updatePageIndicator();
}

document.getElementById('add-page-btn').addEventListener('click', () => {
  const name = prompt('Page name:', `Page ${state.totalPages + 1}`);
  if (!name) return;
  const pageIndex = state.totalPages;
  state.totalPages++;
  const tabs = document.getElementById('page-tabs');
  const addBtn = document.getElementById('add-page-btn');
  const btn = document.createElement('button');
  btn.className = 'page-tab';
  btn.dataset.page = pageIndex;
  btn.innerHTML = `${name}<span class="tab-close" title="Remove page">×</span>`;
  btn.addEventListener('click', (e) => {
    if (e.target.classList.contains('tab-close')) { removePageTab(e.target); return; }
    currentPage = pageIndex;
    updateActivePageTab();
    updatePageIndicator();
  });
  tabs.insertBefore(btn, addBtn);
  updatePageIndicator();
  showToast(`Page "${name}" added`);
});

/* ════════════════════
   Q&A CHAT
   ════════════════════ */
const chatWindow = document.getElementById('chat-window');
const chatInput  = document.getElementById('chat-input');
const sendBtn    = document.getElementById('send-btn');

async function sendMessage(text) {
  if (!text.trim()) return;
  appendBubble(text, 'user');
  chatInput.value = '';

  const thinkBubble = appendBubble('', 'agent', true);

  let reply = '';
  try {
    const res = await fetch(`${API_BASE}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: text, has_data: state.datasetLoaded }),
    });
    if (res.ok) {
      const data = await res.json();
      reply = data.answer;
    }
  } catch (_) {
    reply = mockAnswer(text);
  }

  await sleep(800);
  thinkBubble.classList.remove('typing');
  thinkBubble.querySelector('.bubble-body').textContent = reply;
  chatWindow.scrollTop = chatWindow.scrollHeight;
}

function appendBubble(text, role, typing = false) {
  const div = document.createElement('div');
  div.className = `chat-bubble chat-bubble--${role}${typing ? ' typing' : ''}`;
  div.innerHTML = `
    <span class="bubble-icon">${role === 'agent' ? '◈' : 'U'}</span>
    <div class="bubble-body">${text}</div>`;
  chatWindow.appendChild(div);
  chatWindow.scrollTop = chatWindow.scrollHeight;
  return div;
}

function mockAnswer(q) {
  const lq = q.toLowerCase();
  if (!state.datasetLoaded) return "Please upload a dataset first so I can analyze it for you.";
  if (lq.includes('summar')) return "The dataset contains 12 months of sales data across 5 product categories. Total revenue is $2.47M, up 12.4% YoY. The strongest growth is in the SaaS segment (+18%).";
  if (lq.includes('trend')) return "Revenue shows a steady upward trend since Q2, with a notable acceleration in Aug–Oct. Seasonality peaks in Q4. I recommend monitoring the cost-to-revenue ratio, which narrowed to 38% last month.";
  if (lq.includes('outlier') || lq.includes('anomal')) return "Detected 3 anomalies: a revenue spike in Week 23 (+47% vs baseline), a cost anomaly in the SMB segment in September, and a dip in conversion rate on Oct 14. These may warrant further investigation.";
  if (lq.includes('forecast') || lq.includes('predict')) return "Based on the current trajectory and seasonality model, Q4 revenue is projected at $720K–$810K (90% CI). Growth rate is expected to moderate to 8–10% as the market matures.";
  return "Based on the loaded dataset, I can see strong performance across most metrics. Would you like a deeper analysis on a specific dimension — revenue by segment, time-series decomposition, or cohort analysis?";
}

sendBtn.addEventListener('click', () => sendMessage(chatInput.value));
chatInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(chatInput.value); }
});

document.querySelectorAll('.prompt-chip').forEach(chip => {
  chip.addEventListener('click', () => sendMessage(chip.dataset.prompt));
});

document.getElementById('clear-chat').addEventListener('click', () => {
  chatWindow.innerHTML = `<div class="chat-bubble chat-bubble--agent">
    <span class="bubble-icon">◈</span>
    <div class="bubble-body">Chat cleared. Upload a dataset and ask me anything!</div>
  </div>`;
});

/* ════════════════════
   NAV TABS
   ════════════════════ */
document.querySelectorAll('.nav-btn[data-tab]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    switchView(btn.dataset.tab);
  });
});

document.getElementById('settings-save-btn').addEventListener('click', () => {
  const url = document.getElementById('setting-api-url').value.trim();
  if (url) { API_BASE = url; showToast('Settings saved'); }
});

/* ════════════════════
   INIT
   ════════════════════ */
updatePageIndicator();
showMiniPlaceholders();