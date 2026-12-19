"""SQLite persistence for saved screening runs."""

from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path

DB_PATH = Path(__file__).resolve().parents[1] / "var" / "runs.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    dataset_version TEXT NOT NULL,
    dataset_hash TEXT NOT NULL,
    engine_version TEXT NOT NULL,
    app_version TEXT NOT NULL,
    filter_json TEXT NOT NULL,
    filters_hash TEXT NOT NULL,
    result_ids_json TEXT NOT NULL,
    result_hash TEXT NOT NULL,
    result_count INTEGER NOT NULL,
    stats_json TEXT NOT NULL
);
"""


def _connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def _run(statement: str, params: tuple = ()) -> list[sqlite3.Row]:
    conn = _connect()
    try:
        rows = conn.execute(statement, params).fetchall()
        conn.commit()
        return rows
    finally:
        conn.close()


def init() -> None:
    conn = _connect()
    try:
        conn.executescript(SCHEMA)
        conn.commit()
    finally:
        conn.close()


def _row_to_run(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "note": row["note"],
        "createdAt": row["created_at"],
        "datasetVersion": row["dataset_version"],
        "datasetHash": row["dataset_hash"],
        "engineVersion": row["engine_version"],
        "appVersion": row["app_version"],
        "filter": json.loads(row["filter_json"]),
        "filtersHash": row["filters_hash"],
        "resultIds": json.loads(row["result_ids_json"]),
        "resultHash": row["result_hash"],
        "resultCount": row["result_count"],
        "stats": json.loads(row["stats_json"]),
    }


def create_run(
    *,
    name: str,
    note: str,
    filter_spec: dict,
    filters_hash: str,
    result_ids: list[str],
    result_hash: str,
    stats: dict,
    dataset_version: str,
    dataset_hash: str,
    engine_version: str,
    app_version: str,
) -> dict:
    run_id = f"run_{uuid.uuid4().hex[:12]}"
    created_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    _run(
        "INSERT INTO runs (id, name, note, created_at, dataset_version, dataset_hash,"
        " engine_version, app_version, filter_json, filters_hash, result_ids_json,"
        " result_hash, result_count, stats_json)"
        " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (
            run_id,
            name,
            note,
            created_at,
            dataset_version,
            dataset_hash,
            engine_version,
            app_version,
            json.dumps(filter_spec, sort_keys=True, separators=(",", ":")),
            filters_hash,
            json.dumps(result_ids),
            result_hash,
            len(result_ids),
            json.dumps(stats, sort_keys=True),
        ),
    )
    return _row_to_run(_run("SELECT * FROM runs WHERE id = ?", (run_id,))[0])


def list_runs() -> list[dict]:
    rows = _run("SELECT * FROM runs ORDER BY created_at DESC")
    return [_row_to_run(row) for row in rows]


def get_run(run_id: str) -> dict | None:
    rows = _run("SELECT * FROM runs WHERE id = ?", (run_id,))
    return _row_to_run(rows[0]) if rows else None


def delete_run(run_id: str) -> bool:
    conn = _connect()
    try:
        cursor = conn.execute("DELETE FROM runs WHERE id = ?", (run_id,))
        conn.commit()
        return cursor.rowcount > 0
    finally:
        conn.close()
