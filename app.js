/* ═══════════════════════════════════════════
   DataPulse Analytics Agent — app.js
   ═══════════════════════════════════════════ */

const API_BASE = 'http://localhost:8000';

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
  try {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${API_BASE}/upload`, { method: 'POST', body: formData });
    if (res.ok) {
      const data = await res.json();
      stats = data.stats;
      profile = data.profile;
      state.profile = profile;
    }
  } catch (_) {
    // Backend not running — use mock data
    stats = null;
    profile = null;
  }

  // Animate pipeline steps
  for (let i = 0; i < steps.length; i++) {
    setStep(steps[i], 'running');
    await sleep(700 + Math.random() * 400);
    setStep(steps[i], 'done');
  }

  showDataStats(stats || mockStats(file));
  
  // Analyze data and suggest chart type
  if (profile) {
    state.suggestedChartType = analyzeAndSuggestChart(profile);
    document.getElementById('chart-type-select').value = mapChartType(state.suggestedChartType);
  }
  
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

function resetCharts() {
  if (state.charts.main) { state.charts.main.destroy(); state.charts.main = null; }
  if (state.charts.chart1) { state.charts.chart1.destroy(); state.charts.chart1 = null; }
  if (state.charts.chart2) { state.charts.chart2.destroy(); state.charts.chart2 = null; }
  if (state.charts.chart3) { state.charts.chart3.destroy(); state.charts.chart3 = null; }
  document.getElementById('chart-placeholder').style.display = '';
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

/* Page-specific Chart Rendering */

// Helper: List of available chart types and their renderers
const CHART_TYPE_RENDERERS = {
  bar: {
    main: renderMainChart,
    chart1: renderChart1Overview,
    chart2: renderChart2Overview,
    chart3: renderChart3Overview,
  },
  line: {
    main: renderMainAreaChart,
    chart1: renderTrendChart,
    chart2: renderRevenueLineChart,
    chart3: renderPerformanceLine,
  },
  pie: {
    main: renderPieChart,
    chart1: renderRevenueDoughnut,
    chart2: renderChart3Overview,
    chart3: renderPieChart,
  },
  doughnut: {
    main: renderRevenueDoughnut,
    chart1: renderPieChart,
    chart2: renderChart3Overview,
    chart3: renderRevenueDoughnut,
  },
  area: {
    main: renderMainAreaChart,
    chart1: renderMainAreaChart,
    chart2: renderMainAreaChart,
    chart3: renderMainAreaChart,
  },
  scatter: {
    main: renderRevenueScatter,
    chart1: renderRevenueScatter,
    chart2: renderRevenueScatter,
    chart3: renderRevenueScatter,
  },
  radar: {
    main: renderPerformanceRadar,
    chart1: renderPerformanceRadar,
    chart2: renderPerformanceRadar,
    chart3: renderPerformanceRadar,
  },
  bubble: {
    main: renderPerformanceBubble,
    chart1: renderPerformanceBubble,
    chart2: renderPerformanceBubble,
    chart3: renderPerformanceBubble,
  },
};

// Helper: Get unique chart types for a page
function getUniqueChartTypesForPage(page) {
  // Define unique sets for each page (can be randomized or rotated for more variety)
  const chartTypeSets = [
    ['bar', 'line', 'pie', 'area'],
    ['doughnut', 'scatter', 'line', 'bar'],
    ['radar', 'bubble', 'bar', 'line'],
  ];
  return chartTypeSets[page % chartTypeSets.length];
}

function renderPageCharts(page) {
  // Always guarantee 4 unique chart types per page
  const chartTypes = getUniqueChartTypesForPage(page);
  // Slot order: main, chart1, chart2, chart3
  const slots = ['main', 'chart1', 'chart2', 'chart3'];

  // Destroy all charts first
  resetCharts();

  for (let i = 0; i < 4; i++) {
    const chartType = chartTypes[i];
    const slot = slots[i];
    // Find a renderer for this chart type and slot
    const renderer = CHART_TYPE_RENDERERS[chartType]?.[slot];
    if (typeof renderer === 'function') {
      renderer();
    }
  }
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

document.getElementById('add-page-btn').addEventListener('click', () => {
  const name = prompt('Page name:', `Page ${state.totalPages + 1}`);
  if (!name) return;
  state.totalPages++;
  const tabs = document.getElementById('page-tabs');
  const addBtn = document.getElementById('add-page-btn');
  const btn = document.createElement('button');
  btn.className = 'page-tab';
  btn.dataset.page = state.totalPages - 1;
  btn.textContent = name;
  btn.addEventListener('click', () => {
    currentPage = state.totalPages - 1;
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
    if (btn.dataset.tab !== 'dashboard') showToast(`${btn.textContent} — coming soon`, '');
  });
});

/* ════════════════════
   INIT
   ════════════════════ */
updatePageIndicator();