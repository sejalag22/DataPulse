"""
DataPulse Analytics Agent — Python Backend
==========================================
FastAPI server that handles:
  - File upload & parsing (CSV, XLSX, JSON, Parquet)
  - Automatic data cleaning & profiling
  - Basic DAX-style calculations
  - Q&A endpoint (simple NLP + pandas queries)

Run:
    pip install fastapi uvicorn pandas openpyxl pyarrow python-multipart
    python server.py
"""

from __future__ import annotations

import io
import json
import re
import traceback
from pathlib import Path
from typing import Any

import pandas as pd
import uvicorn
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

# ──────────────────────────────────────────────
# App setup
# ──────────────────────────────────────────────
app = FastAPI(
    title="DataPulse Analytics Agent",
    description="Backend API for the DataPulse Analytics Agent UI",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],       # In production, restrict to your frontend origin
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# In-memory store (use a DB / file system for production)
DATASETS: dict[str, pd.DataFrame] = {}
CURRENT_DATASET: str | None = None


# ──────────────────────────────────────────────
# Helpers
# ──────────────────────────────────────────────

def read_file(filename: str, content: bytes) -> pd.DataFrame:
    """Read an uploaded file into a pandas DataFrame."""
    suffix = Path(filename).suffix.lower()
    if suffix == ".csv":
        return pd.read_csv(io.BytesIO(content))
    if suffix in (".xlsx", ".xls"):
        return pd.read_excel(io.BytesIO(content))
    if suffix == ".json":
        return pd.read_json(io.BytesIO(content))
    if suffix == ".parquet":
        return pd.read_parquet(io.BytesIO(content))
    raise ValueError(f"Unsupported file type: {suffix}")


def clean_dataframe(df: pd.DataFrame) -> tuple[pd.DataFrame, dict[str, Any]]:
    """
    Automatic data cleaning:
      1. Strip whitespace from string columns
      2. Parse date columns heuristically
      3. Drop fully-duplicate rows
      4. Report cleaning summary
    """
    original_shape = df.shape
    report: dict[str, Any] = {}

    # 1. Strip whitespace
    str_cols = df.select_dtypes(include="object").columns
    df[str_cols] = df[str_cols].apply(lambda c: c.str.strip() if c.dtype == "object" else c)

    # 2. Heuristic date parsing
    date_cols: list[str] = []
    for col in str_cols:
        try:
            parsed = pd.to_datetime(df[col], infer_datetime_format=True, errors="coerce")
            if parsed.notna().mean() > 0.7:
                df[col] = parsed
                date_cols.append(col)
        except Exception:
            pass
    report["date_columns_parsed"] = date_cols

    # 3. Drop duplicate rows
    dupes = int(df.duplicated().sum())
    df = df.drop_duplicates()
    report["duplicate_rows_removed"] = dupes

    report["rows_before"] = original_shape[0]
    report["rows_after"] = len(df)

    return df, report


def profile_dataframe(df: pd.DataFrame) -> dict[str, Any]:
    """Return a statistical profile of the DataFrame."""
    null_counts = df.isnull().sum()
    total_cells = len(df) * len(df.columns) or 1
    null_pct = round(null_counts.sum() / total_cells * 100, 2)

    numeric_df = df.select_dtypes(include="number")

    profile: dict[str, Any] = {
        "rows": len(df),
        "cols": len(df.columns),
        "null_pct": null_pct,
        "size": f"{df.memory_usage(deep=True).sum() / 1024:.1f} KB",
        "columns": [],
    }

    for col in df.columns:
        col_info: dict[str, Any] = {
            "name": col,
            "dtype": str(df[col].dtype),
            "nulls": int(null_counts[col]),
            "unique": int(df[col].nunique()),
        }
        if col in numeric_df.columns:
            col_info.update({
                "min": float(df[col].min()),
                "max": float(df[col].max()),
                "mean": round(float(df[col].mean()), 4),
                "std": round(float(df[col].std()), 4),
            })
        profile["columns"].append(col_info)

    return profile


def compute_dax_metrics(df: pd.DataFrame) -> dict[str, Any]:
    """
    Compute Power-BI-style DAX calculations automatically
    for any numeric columns found in the DataFrame.
    """
    numeric_cols = df.select_dtypes(include="number").columns.tolist()
    metrics: dict[str, Any] = {}

    for col in numeric_cols[:5]:  # Cap at 5 columns
        series = df[col].dropna()
        metrics[col] = {
            "sum":    round(float(series.sum()), 2),
            "avg":    round(float(series.mean()), 4),
            "count":  int(series.count()),
            "min":    round(float(series.min()), 4),
            "max":    round(float(series.max()), 4),
            "median": round(float(series.median()), 4),
            "q25":    round(float(series.quantile(0.25)), 4),
            "q75":    round(float(series.quantile(0.75)), 4),
        }

    return metrics


# ──────────────────────────────────────────────
# Q&A helpers
# ──────────────────────────────────────────────

class NLQueryEngine:
    """
    Simple rule-based NL → pandas query engine.
    In production, replace with an LLM-backed tool-call.
    """

    def __init__(self, df: pd.DataFrame) -> None:
        self.df = df
        self.numeric_cols = df.select_dtypes(include="number").columns.tolist()
        self.cat_cols     = df.select_dtypes(include="object").columns.tolist()

    def answer(self, question: str) -> str:
        q = question.lower()

        if re.search(r'\b(summar|overview|describe|info)\b', q):
            return self._summary()

        if re.search(r'\b(top|best|highest|largest|biggest)\b', q):
            return self._top_n()

        if re.search(r'\b(trend|over time|monthly|weekly|time series)\b', q):
            return self._trend()

        if re.search(r'\b(outlier|anomal|unusual|spike)\b', q):
            return self._outliers()

        if re.search(r'\b(null|missing|empty)\b', q):
            return self._missing()

        if re.search(r'\b(correlat|relationship|relation)\b', q):
            return self._correlations()

        if re.search(r'\b(forecast|predict|next|future)\b', q):
            return self._forecast()

        # Column-specific query
        for col in self.numeric_cols:
            if col.lower() in q:
                return self._col_stats(col)

        return (
            "I can answer questions about this dataset such as: "
            "summaries, top values, trends, outliers, correlations, "
            "missing data, or specific column statistics. What would you like to explore?"
        )

    def _summary(self) -> str:
        df = self.df
        lines = [
            f"The dataset has **{len(df):,} rows** and **{len(df.columns)} columns**.",
            f"Numeric columns: {', '.join(self.numeric_cols) or 'none'}.",
            f"Categorical columns: {', '.join(self.cat_cols) or 'none'}.",
        ]
        null_pct = round(df.isnull().sum().sum() / max(df.size, 1) * 100, 1)
        lines.append(f"Overall null rate: {null_pct}%.")
        if self.numeric_cols:
            col = self.numeric_cols[0]
            lines.append(
                f"First numeric column '{col}': "
                f"sum = {df[col].sum():,.2f}, mean = {df[col].mean():,.4f}."
            )
        return " ".join(lines)

    def _top_n(self, n: int = 5) -> str:
        if not self.numeric_cols:
            return "No numeric columns found to rank."
        col = self.numeric_cols[0]
        top = self.df.nlargest(n, col)
        rows = "\n".join(
            f"  {i+1}. {row.to_dict()}" for i, row in top.iterrows()
        )
        return f"Top {n} rows by '{col}':\n{rows}"

    def _trend(self) -> str:
        date_cols = self.df.select_dtypes(include=["datetime64"]).columns.tolist()
        if not date_cols or not self.numeric_cols:
            return ("No datetime column detected. "
                    "Ensure your data includes a date/time column for trend analysis.")
        date_col = date_cols[0]
        val_col  = self.numeric_cols[0]
        monthly = (
            self.df.set_index(date_col)[val_col]
            .resample("ME").sum()
        )
        trend_dir = "upward" if monthly.iloc[-1] > monthly.iloc[0] else "downward"
        change    = round((monthly.iloc[-1] / max(monthly.iloc[0], 1) - 1) * 100, 1)
        return (
            f"Monthly trend for '{val_col}': {trend_dir} overall "
            f"({change:+.1f}% from start to end across {len(monthly)} periods). "
            f"Peak month: {monthly.idxmax().strftime('%b %Y')} "
            f"({monthly.max():,.2f})."
        )

    def _outliers(self) -> str:
        if not self.numeric_cols:
            return "No numeric columns to check for outliers."
        results = []
        for col in self.numeric_cols[:3]:
            s = self.df[col].dropna()
            q1, q3 = s.quantile(0.25), s.quantile(0.75)
            iqr = q3 - q1
            low, high = q1 - 1.5 * iqr, q3 + 1.5 * iqr
            n_out = int(((s < low) | (s > high)).sum())
            pct = round(n_out / len(s) * 100, 1)
            results.append(f"'{col}': {n_out} outliers ({pct}%)")
        return "Outlier analysis (IQR method): " + "; ".join(results) + "."

    def _missing(self) -> str:
        null_counts = self.df.isnull().sum()
        missing = null_counts[null_counts > 0]
        if missing.empty:
            return "Great news — no missing values found in this dataset!"
        parts = [f"'{c}': {v} ({round(v/len(self.df)*100,1)}%)"
                 for c, v in missing.items()]
        return "Missing values found in: " + ", ".join(parts) + "."

    def _correlations(self) -> str:
        if len(self.numeric_cols) < 2:
            return "Need at least 2 numeric columns to compute correlations."
        corr = self.df[self.numeric_cols].corr()
        pairs = []
        seen = set()
        for c1 in self.numeric_cols:
            for c2 in self.numeric_cols:
                if c1 != c2 and (c2, c1) not in seen:
                    seen.add((c1, c2))
                    pairs.append((abs(corr.loc[c1, c2]), c1, c2, corr.loc[c1, c2]))
        pairs.sort(reverse=True)
        top = pairs[:3]
        lines = [f"'{a}' ↔ '{b}': r = {r:.3f}" for _, a, b, r in top]
        return "Top correlations: " + "; ".join(lines) + "."

    def _forecast(self) -> str:
        if not self.numeric_cols:
            return "No numeric columns available for forecasting."
        col = self.numeric_cols[0]
        s = self.df[col].dropna()
        mean, std = s.mean(), s.std()
        lo = round(mean + std * 0.5, 2)
        hi = round(mean + std * 1.5, 2)
        return (
            f"Simple forecast for '{col}': "
            f"based on historical mean ({mean:,.4f}) and volatility ({std:,.4f}), "
            f"the next period estimate is in the range [{lo:,.2f} – {hi:,.2f}]. "
            "For a proper forecast, consider integrating a time-series model (ARIMA, Prophet)."
        )

    def _col_stats(self, col: str) -> str:
        s = self.df[col].dropna()
        return (
            f"Stats for '{col}': "
            f"count={len(s):,}, "
            f"min={s.min():,.4f}, "
            f"max={s.max():,.4f}, "
            f"mean={s.mean():,.4f}, "
            f"median={s.median():,.4f}, "
            f"std={s.std():,.4f}."
        )


# ──────────────────────────────────────────────
# Request / Response Models
# ──────────────────────────────────────────────

class AskRequest(BaseModel):
    question: str
    dataset_key: str | None = None
    has_data: bool = False


class AskResponse(BaseModel):
    answer: str
    dataset_key: str | None = None


# ──────────────────────────────────────────────
# Routes
# ──────────────────────────────────────────────

@app.get("/health")
def health_check() -> dict:
    return {"status": "ok", "datasets_loaded": len(DATASETS)}


@app.post("/upload")
async def upload_file(file: UploadFile = File(...)) -> JSONResponse:
    """
    Upload a data file, clean it, profile it, and compute DAX metrics.
    Returns dataset statistics for the frontend.
    """
    global CURRENT_DATASET

    try:
        content = await file.read()
        df = read_file(file.filename or "upload", content)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not parse file: {exc}") from exc

    # Step 1 — Clean
    df, clean_report = clean_dataframe(df)

    # Step 2 — Profile
    profile = profile_dataframe(df)

    # Step 3 — DAX-style metrics
    dax = compute_dax_metrics(df)

    # Store in memory
    key = Path(file.filename or "data").stem
    DATASETS[key] = df
    CURRENT_DATASET = key

    return JSONResponse({
        "status": "ok",
        "dataset_key": key,
        "stats": {
            "rows":     profile["rows"],
            "cols":     profile["cols"],
            "null_pct": profile["null_pct"],
            "size":     profile["size"],
        },
        "profile":      profile,
        "dax_metrics":  dax,
        "clean_report": clean_report,
    })


@app.get("/datasets")
def list_datasets() -> dict:
    return {"datasets": list(DATASETS.keys()), "current": CURRENT_DATASET}


@app.get("/dataset/{key}/profile")
def get_profile(key: str) -> dict:
    if key not in DATASETS:
        raise HTTPException(status_code=404, detail="Dataset not found")
    return profile_dataframe(DATASETS[key])


@app.get("/dataset/{key}/metrics")
def get_metrics(key: str) -> dict:
    if key not in DATASETS:
        raise HTTPException(status_code=404, detail="Dataset not found")
    return compute_dax_metrics(DATASETS[key])


@app.get("/dataset/{key}/sample")
def get_sample(key: str, n: int = 20) -> dict:
    if key not in DATASETS:
        raise HTTPException(status_code=404, detail="Dataset not found")
    df = DATASETS[key]
    sample = df.head(n).fillna("").to_dict(orient="records")
    return {"columns": df.columns.tolist(), "data": sample}


@app.post("/ask", response_model=AskResponse)
def ask_question(body: AskRequest) -> AskResponse:
    """
    Answer a natural-language question about the loaded dataset.
    """
    key = body.dataset_key or CURRENT_DATASET

    if not key or key not in DATASETS:
        return AskResponse(
            answer=(
                "No dataset is currently loaded. "
                "Please upload a CSV, Excel, JSON, or Parquet file first."
            )
        )

    df = DATASETS[key]
    engine = NLQueryEngine(df)
    answer = engine.answer(body.question)
    return AskResponse(answer=answer, dataset_key=key)


@app.delete("/dataset/{key}")
def delete_dataset(key: str) -> dict:
    global CURRENT_DATASET
    if key not in DATASETS:
        raise HTTPException(status_code=404, detail="Dataset not found")
    del DATASETS[key]
    if CURRENT_DATASET == key:
        CURRENT_DATASET = next(iter(DATASETS), None)
    return {"status": "deleted", "key": key}


# ──────────────────────────────────────────────
# Entry point
# ──────────────────────────────────────────────
if __name__ == "__main__":
    uvicorn.run("server:app", host="0.0.0.0", port=8000, reload=True)