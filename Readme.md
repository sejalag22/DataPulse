# DataPulse Analytics Agent

A professional 3-panel Data Analytics Agent UI — inspired by Power BI Desktop — with a Python FastAPI backend.

---

## Architecture

```
┌─────────────────┬──────────────────────────┬─────────────────┐
│  LEFT PANEL     │     CENTER DASHBOARD      │   RIGHT PANEL   │
│  Data Upload    │  KPIs · Charts · Tables   │  Q&A Chat       │
│  File list      │  Page tabs · Navigation   │  AI Agent       │
│  Pipeline       │  Multi-chart layout       │  Suggested Q's  │
└─────────────────┴──────────────────────────┴─────────────────┘
```

---

## Quick Start

### 1 — Backend (Python)

```bash
# Install dependencies
pip install -r requirements.txt

# Start the API server
python server.py
# → Listening on http://localhost:8000
```

API docs are auto-generated at **http://localhost:8000/docs**

### 2 — Frontend (HTML/CSS/JS)

Open `index.html` directly in your browser, or serve it with any static server:

```bash
# Python built-in server
python -m http.server 3000
# → http://localhost:3000
```

---

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET    | `/health` | Health check |
| POST   | `/upload` | Upload & process a data file |
| GET    | `/datasets` | List loaded datasets |
| GET    | `/dataset/{key}/profile` | Full statistical profile |
| GET    | `/dataset/{key}/metrics` | DAX-style aggregate metrics |
| GET    | `/dataset/{key}/sample` | First N rows |
| POST   | `/ask` | Natural language Q&A |
| DELETE | `/dataset/{key}` | Remove a dataset |

### Upload a file

```bash
curl -X POST http://localhost:8000/upload \
  -F "file=@sales.csv"
```

### Ask a question

```bash
curl -X POST http://localhost:8000/ask \
  -H "Content-Type: application/json" \
  -d '{"question": "What are the top trends?"}'
```

---

## Supported File Types

| Extension | Library |
|-----------|---------|
| `.csv`    | pandas |
| `.xlsx`   | pandas + openpyxl |
| `.json`   | pandas |
| `.parquet`| pandas + pyarrow |

---

## Features

**Frontend**
- Drag-and-drop file upload with type validation
- Animated processing pipeline (Clean → Model → DAX → Visualize)
- KPI strip with key metrics
- Switchable chart types (Bar, Line, Area, Pie) via Chart.js
- Multi-page dashboard with page tabs and bottom navigation
- Export chart as PNG
- Suggested prompt chips
- Dark luxury UI with Syne + DM Mono fonts

**Backend**
- Automatic data cleaning (whitespace, date parsing, deduplication)
- Statistical profiling for every column
- DAX-style aggregate metrics (sum, avg, min, max, median, quartiles)
- Rule-based NL Q&A engine covering: summaries, trends, outliers, correlations, forecasts
- CORS-enabled for local development
- In-memory dataset store (swap to SQLite/S3 for production)

---

## File Structure

```
data_analytics_agent/
├── index.html        # Main HTML shell
├── style.css         # All styles (CSS variables + layout)
├── app.js            # Frontend logic, Chart.js, API calls
├── server.py         # FastAPI backend
├── requirements.txt  # Python dependencies
└── README.md         # This file
```