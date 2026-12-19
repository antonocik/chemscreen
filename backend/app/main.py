"""FastAPI application: screening API + static frontend."""

from __future__ import annotations

import re
from pathlib import Path

from fastapi import FastAPI, HTTPException, Response
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import bundle, chem, dataset, db, engine
from .version import APP_VERSION

app = FastAPI(title="ChemScreen", version=APP_VERSION, docs_url="/api/docs", openapi_url="/api/openapi.json")
app.add_middleware(GZipMiddleware, minimum_size=1024)

DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"

db.init()


class FilterBody(BaseModel):
    filter: engine.FilterSpec = Field(default_factory=engine.FilterSpec)


class SearchBody(engine.SearchSpec):
    pass


class SaveRunBody(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    note: str = Field(default="", max_length=2000)
    filter: engine.FilterSpec = Field(default_factory=engine.FilterSpec)


class ExportBody(BaseModel):
    name: str = Field(default="Ad-hoc screening", min_length=1, max_length=120)
    note: str = Field(default="", max_length=2000)
    filter: engine.FilterSpec = Field(default_factory=engine.FilterSpec)


class CompareBody(BaseModel):
    a: str
    b: str


def _public_run(run: dict) -> dict:
    trimmed = {key: value for key, value in run.items() if key != "resultIds"}
    return trimmed


def _slug(text: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9]+", "-", text.strip()).strip("-").lower()
    return cleaned or "screening"


@app.get("/api/health")
def health() -> dict:
    records, digest = dataset.load()
    return {"ok": True, "compounds": len(records), "datasetHash": digest, "version": APP_VERSION}


@app.get("/api/meta")
def meta() -> dict:
    records, _ = dataset.load()
    payload = dataset.meta()
    series: dict[str, int] = {}
    sources: dict[str, int] = {}
    for record in records:
        series[record["series"]] = series.get(record["series"], 0) + 1
        sources[record["source"]] = sources.get(record["source"], 0) + 1
    payload["series"] = sorted(
        [{"name": name, "count": count} for name, count in series.items()],
        key=lambda item: (-item["count"], item["name"]),
    )
    payload["sources"] = sources
    return payload


@app.get("/api/compounds")
def compounds() -> JSONResponse:
    records, digest = dataset.load()
    return JSONResponse({"dataset": dataset.meta()["dataset"], "records": records, "hash": digest})


@app.get("/api/compounds/{compound_id}")
def compound(compound_id: str) -> dict:
    record = dataset.by_id().get(compound_id)
    if record is None:
        raise HTTPException(status_code=404, detail="compound not found")
    return record


@app.get("/api/compounds/{compound_id}/depict.svg")
def depict(compound_id: str, width: int = 220, height: int = 150) -> Response:
    record = dataset.by_id().get(compound_id)
    if record is None:
        raise HTTPException(status_code=404, detail="compound not found")
    width = max(60, min(600, width))
    height = max(40, min(400, height))
    svg = chem.depict_svg(record["smiles"], width, height)
    if svg is None:
        raise HTTPException(status_code=500, detail="could not render structure")
    return Response(svg, media_type="image/svg+xml", headers={"Cache-Control": "public, max-age=86400"})


@app.post("/api/search")
def search(body: SearchBody) -> dict:
    records, _ = dataset.load()
    try:
        ids = engine.resolve_search(records, body)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ids": sorted(ids or []), "count": len(ids or [])}


@app.post("/api/screen")
def screen(body: FilterBody) -> dict:
    records, _ = dataset.load()
    try:
        result = engine.evaluate(records, body.filter)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return result


@app.get("/api/runs")
def runs() -> dict:
    return {"runs": [_public_run(run) for run in db.list_runs()]}


@app.post("/api/runs")
def create_run(body: SaveRunBody) -> dict:
    records, digest = dataset.load()
    try:
        result = engine.evaluate(records, body.filter)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    meta_payload = dataset.meta()
    run = db.create_run(
        name=body.name.strip(),
        note=body.note.strip(),
        filter_spec=body.filter.model_dump(mode="json"),
        filters_hash=result["filtersHash"],
        result_ids=result["ids"],
        result_hash=result["resultHash"],
        stats=result["stats"],
        dataset_version=meta_payload["dataset"]["version"],
        dataset_hash=digest,
        engine_version=meta_payload["engineVersion"],
        app_version=APP_VERSION,
    )
    return _public_run(run)


@app.get("/api/runs/{run_id}")
def get_run(run_id: str) -> dict:
    run = db.get_run(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="run not found")
    return run


@app.delete("/api/runs/{run_id}")
def delete_run(run_id: str) -> dict:
    if not db.delete_run(run_id):
        raise HTTPException(status_code=404, detail="run not found")
    return {"deleted": run_id}


@app.post("/api/runs/{run_id}/verify")
def verify_run(run_id: str) -> dict:
    run = db.get_run(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="run not found")
    records, digest = dataset.load()
    if digest != run["datasetHash"]:
        return {
            "ok": False,
            "reason": "dataset has changed since this run was saved",
            "storedDatasetHash": run["datasetHash"],
            "currentDatasetHash": digest,
        }
    spec = engine.FilterSpec.model_validate(run["filter"])
    result = engine.evaluate(records, spec)
    ok = result["resultHash"] == run["resultHash"] and result["filtersHash"] == run["filtersHash"]
    return {
        "ok": ok,
        "reason": "recomputed result matches the stored hash" if ok else "recomputed result differs",
        "storedHash": run["resultHash"],
        "recomputedHash": result["resultHash"],
        "storedCount": run["resultCount"],
        "recomputedCount": result["count"],
        "filtersHash": result["filtersHash"],
    }


@app.post("/api/runs/{run_id}/duplicate")
def duplicate_run(run_id: str) -> dict:
    run = db.get_run(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="run not found")
    records, digest = dataset.load()
    spec = engine.FilterSpec.model_validate(run["filter"])
    result = engine.evaluate(records, spec)
    copy = db.create_run(
        name=f"{run['name']} (copy)",
        note=run["note"],
        filter_spec=spec.model_dump(mode="json"),
        filters_hash=result["filtersHash"],
        result_ids=result["ids"],
        result_hash=result["resultHash"],
        stats=result["stats"],
        dataset_version=dataset.meta()["dataset"]["version"],
        dataset_hash=digest,
        engine_version=dataset.meta()["engineVersion"],
        app_version=APP_VERSION,
    )
    return _public_run(copy)


@app.post("/api/compare")
def compare(body: CompareBody) -> dict:
    left = db.get_run(body.a)
    right = db.get_run(body.b)
    if left is None or right is None:
        raise HTTPException(status_code=404, detail="run not found")
    left_ids = set(left["resultIds"])
    right_ids = set(right["resultIds"])
    return {
        "a": _public_run(left),
        "b": _public_run(right),
        "kept": sorted(left_ids & right_ids),
        "onlyA": sorted(left_ids - right_ids),
        "onlyB": sorted(right_ids - left_ids),
        "counts": {"kept": len(left_ids & right_ids), "onlyA": len(left_ids - right_ids), "onlyB": len(right_ids - left_ids)},
    }


def _bundle_response(payload: bytes, name: str) -> Response:
    filename = f"chemscreen-{_slug(name)}.zip"
    return Response(
        payload,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.post("/api/exports/bundle")
def export_bundle(body: ExportBody) -> Response:
    records, _ = dataset.load()
    try:
        result = engine.evaluate(records, body.filter)
        resolved = engine.resolve_search(records, body.filter.search)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    payload = bundle.build_bundle(
        name=body.name,
        note=body.note,
        filter_spec=body.filter.model_dump(mode="json"),
        filters_hash=result["filtersHash"],
        search_resolved=sorted(resolved) if resolved is not None else None,
        result=result,
        records=records,
    )
    return _bundle_response(payload, body.name)


@app.get("/api/runs/{run_id}/bundle")
def run_bundle(run_id: str) -> Response:
    run = db.get_run(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="run not found")
    records, _ = dataset.load()
    spec = engine.FilterSpec.model_validate(run["filter"])
    result = engine.evaluate(records, spec)
    if result["resultHash"] != run["resultHash"]:
        raise HTTPException(status_code=409, detail="run no longer reproduces against the current dataset")
    resolved = engine.resolve_search(records, spec.search)
    payload = bundle.build_bundle(
        name=run["name"],
        note=run["note"],
        filter_spec=run["filter"],
        filters_hash=run["filtersHash"],
        search_resolved=sorted(resolved) if resolved is not None else None,
        result=result,
        records=records,
        created_at=run["createdAt"],
        run_id=run["id"],
    )
    return _bundle_response(payload, run["name"])


@app.get("/api/runs/{run_id}/results.csv")
def run_csv(run_id: str) -> Response:
    run = db.get_run(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="run not found")
    records_by_id = dataset.by_id()
    selected = [records_by_id[i] for i in run["resultIds"] if i in records_by_id]
    body = bundle.results_csv(selected)
    return Response(
        body,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="chemscreen-{_slug(run["name"])}.csv"'},
    )


@app.get("/api/runs/{run_id}/manifest")
def run_manifest(run_id: str) -> JSONResponse:
    run = db.get_run(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="run not found")
    records, _ = dataset.load()
    spec = engine.FilterSpec.model_validate(run["filter"])
    result = engine.evaluate(records, spec)
    resolved = engine.resolve_search(records, spec.search)
    manifest = bundle.build_manifest(
        name=run["name"],
        note=run["note"],
        filter_spec=run["filter"],
        filters_hash=run["filtersHash"],
        search_resolved=sorted(resolved) if resolved is not None else None,
        result=result,
        created_at=run["createdAt"],
        run_id=run["id"],
    )
    return JSONResponse(manifest)


if DIST.exists():
    assets = DIST / "assets"
    if assets.exists():
        app.mount("/assets", StaticFiles(directory=assets), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str) -> FileResponse:
        candidate = DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(DIST / "index.html")
