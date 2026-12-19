"""Reproducible export bundles.

A bundle freezes everything needed to re-derive a result offline: the dataset
snapshot, the filter document, the result set and its hash, plus a
dependency-free ``screen.py`` that re-applies the filter and fails loudly if
the recomputed hash does not match.
"""

from __future__ import annotations

import csv
import io
import json
import zipfile
from datetime import datetime, timezone

from . import admet, dataset
from .version import APP_VERSION, BUNDLE_SCHEMA, ENGINE_VERSION

CSV_COLUMNS = [
    "id",
    "name",
    "series",
    "source",
    "smiles",
    "formula",
    "mw",
    "logp",
    "tpsa",
    "hbd",
    "hba",
    "rotb",
    "rings",
    "aromatic_rings",
    "heavy_atoms",
    "frac_csp3",
    "mr",
    "qed",
    "logS",
    "caco2",
    "herg",
    "cyp3a4",
    "ppb",
    "ames",
    "bbb",
    "clearance",
    "half_life",
    "lipinski_violations",
    "veber",
    "ghose",
    "egan",
    "pains",
    "brenk",
    "alerts",
]


def csv_row(record: dict) -> dict:
    desc = record["descriptors"]
    adm = record["admet"]
    rules = record["rules"]
    return {
        "id": record["id"],
        "name": record["name"],
        "series": record["series"],
        "source": record["source"],
        "smiles": record["smiles"],
        "formula": record["formula"],
        "mw": desc["mw"],
        "logp": desc["logp"],
        "tpsa": desc["tpsa"],
        "hbd": desc["hbd"],
        "hba": desc["hba"],
        "rotb": desc["rotb"],
        "rings": desc["rings"],
        "aromatic_rings": desc["aromaticRings"],
        "heavy_atoms": desc["heavyAtoms"],
        "frac_csp3": desc["fracCsp3"],
        "mr": desc["mr"],
        "qed": desc["qed"],
        "logS": adm["logS"],
        "caco2": adm["caco2"],
        "herg": adm["herg"],
        "cyp3a4": adm["cyp3a4"],
        "ppb": adm["ppb"],
        "ames": adm["ames"],
        "bbb": adm["bbb"],
        "clearance": adm["clearance"],
        "half_life": adm["halfLife"],
        "lipinski_violations": rules["lipinskiViolations"],
        "veber": str(bool(rules["veber"])).lower(),
        "ghose": str(bool(rules["ghose"])).lower(),
        "egan": str(bool(rules["egan"])).lower(),
        "pains": rules["pains"],
        "brenk": rules["brenk"],
        "alerts": ";".join(record["alerts"]),
    }


def results_csv(records: list[dict]) -> str:
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=CSV_COLUMNS, lineterminator="\n")
    writer.writeheader()
    for record in records:
        writer.writerow(csv_row(record))
    return buffer.getvalue()


STANDALONE_SCREEN = '''#!/usr/bin/env python3
"""Re-apply a ChemScreen filter to the frozen dataset snapshot.

Only the Python standard library is required. If the run used a structure
search, RDKit is needed for a true re-derivation; without RDKit the script
falls back to the resolved id list stored in the manifest and says so.

Usage:  python screen.py [--out results_reproduced.csv]
Exit:   0 = reproduced hash matches, 1 = mismatch or error.
"""

import argparse
import csv
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
DESCRIPTOR_KEYS = {
    "mw", "logp", "tpsa", "hbd", "hba", "rotb", "rings",
    "aromaticRings", "heavyAtoms", "fracCsp3", "mr", "qed", "heteroatoms",
}


def canonical(payload):
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def sha256_text(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def value_of(record, key):
    return record["descriptors"][key] if key in DESCRIPTOR_KEYS else record["admet"][key]


def resolve_search(records, search):
    mode = search.get("mode", "none")
    if mode == "none":
        return None
    try:
        from rdkit import Chem, DataStructs
        from rdkit.Chem import rdFingerprintGenerator
    except ImportError:
        resolved = search.get("resolvedIds")
        if resolved is None:
            raise SystemExit("structure search needs RDKit and no resolved ids were stored")
        print("[warn] RDKit not installed: using the resolved id list from the manifest")
        return set(resolved)
    gen = rdFingerprintGenerator.GetMorganGenerator(radius=2, fpSize=2048)
    if mode == "substructure":
        pattern = Chem.MolFromSmarts(search["query"])
        if pattern is None:
            pattern = Chem.MolFromSmiles(search["query"])
        if pattern is None:
            raise SystemExit("invalid substructure query")
        return {r["id"] for r in records if (m := Chem.MolFromSmiles(r["smiles"])) is not None and m.HasSubstructMatch(pattern)}
    probe = Chem.MolFromSmiles(search["query"])
    if probe is None:
        raise SystemExit("invalid similarity query")
    probe_fp = gen.GetFingerprint(probe)
    threshold = float(search.get("threshold", 0.7))
    hits = set()
    for record in records:
        mol = Chem.MolFromSmiles(record["smiles"])
        if mol is not None and DataStructs.TanimotoSimilarity(probe_fp, gen.GetFingerprint(mol)) >= threshold:
            hits.add(record["id"])
    return hits


def matches(record, spec, search_ids):
    if search_ids is not None and record["id"] not in search_ids:
        return False
    query = (spec.get("query") or "").strip().lower()
    if query:
        haystack = " ".join([record["id"], record["name"], record["series"], record["smiles"]]).lower()
        if query not in haystack:
            return False
    for key, bounds in (spec.get("ranges") or {}).items():
        value = value_of(record, key)
        lo, hi = bounds.get("min"), bounds.get("max")
        if lo is not None and value < lo:
            return False
        if hi is not None and value > hi:
            return False
    rules = record["rules"]
    limits = [
        ("maxLipinskiViolations", "lipinskiViolations"),
        ("maxPains", "pains"),
        ("maxBrenk", "brenk"),
        ("maxAlerts", "alertCount"),
    ]
    for spec_key, rule_key in limits:
        limit = spec.get(spec_key)
        if limit is not None and rules[rule_key] > limit:
            return False
    toggles = spec.get("rules") or {}
    for name in ("veber", "ghose", "egan"):
        if toggles.get(name) and not rules[name]:
            return False
    return True


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default="results_reproduced.csv")
    args = parser.parse_args()

    manifest = json.loads((HERE / "manifest.json").read_text())
    records = json.loads((HERE / "compounds.json").read_text())

    digest = sha256_text(canonical(records))
    if digest != manifest["dataset"]["sha256"]:
        raise SystemExit("dataset hash mismatch: snapshot was modified")
    print(f"dataset ok  {digest[:16]}  ({len(records)} compounds)")

    spec = manifest["filter"]
    search_ids = resolve_search(records, manifest.get("search") or {})
    matched = [r for r in records if matches(r, spec, search_ids)]
    ids = sorted(r["id"] for r in matched)
    reproduced = sha256_text("\\n".join(ids))
    expected = manifest["result"]["hash"]

    print(f"matched     {len(ids)} compounds")
    print(f"reproduced  {reproduced}")
    print(f"expected    {expected}")
    if reproduced != expected:
        print("RESULT MISMATCH - the bundle does not reproduce the saved run", file=sys.stderr)
        return 1

    columns = manifest["columns"]
    with open(args.out, "w", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=columns, lineterminator="\\n")
        writer.writeheader()
        for record in sorted(matched, key=lambda r: r["id"]):
            row = dict(record["descriptors"])
            row.update(record["admet"])
            row.update(
                id=record["id"],
                name=record["name"],
                series=record["series"],
                source=record["source"],
                smiles=record["smiles"],
                formula=record["formula"],
                lipinski_violations=record["rules"]["lipinskiViolations"],
                veber=record["rules"]["veber"],
                ghose=record["rules"]["ghose"],
                egan=record["rules"]["egan"],
                pains=record["rules"]["pains"],
                brenk=record["rules"]["brenk"],
                alerts=";".join(record["alerts"]),
            )
            writer.writerow({key: row.get(key) for key in columns})

    print(f"wrote       {args.out}")
    print("REPRODUCED  hash matches the saved run")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
'''


def build_manifest(
    *,
    name: str,
    note: str,
    filter_spec: dict,
    filters_hash: str,
    search_resolved: list[str] | None,
    result: dict,
    created_at: str | None = None,
    run_id: str | None = None,
) -> dict:
    records, digest = dataset.load()
    return {
        "schema": BUNDLE_SCHEMA,
        "createdAt": created_at or datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "appVersion": APP_VERSION,
        "engineVersion": ENGINE_VERSION,
        "admetModel": admet.MODEL_VERSION,
        "run": {"id": run_id, "name": name, "note": note},
        "dataset": {"version": dataset.meta()["dataset"]["version"], "sha256": digest, "count": len(records)},
        "filter": filter_spec,
        "filtersHash": filters_hash,
        "search": {
            "mode": filter_spec.get("search", {}).get("mode", "none"),
            "query": filter_spec.get("search", {}).get("query", ""),
            "threshold": filter_spec.get("search", {}).get("threshold", 0.7),
            "resolvedIds": search_resolved,
        },
        "result": {"count": result["count"], "hash": result["resultHash"], "ids": result["ids"]},
        "stats": result["stats"],
        "columns": CSV_COLUMNS,
    }


def build_readme(manifest: dict) -> str:
    run = manifest["run"]
    lines = [
        f"# ChemScreen bundle - {run['name']}",
        "",
        f"Saved: {manifest['createdAt']}",
        f"Run id: {run['id'] or 'unsaved screening'}",
        "",
        "## Reproduce",
        "",
        "```bash",
        "python screen.py",
        "```",
        "",
        "The script re-applies `manifest.json` -> `filter` to `compounds.json`,",
        "compares the result hash and writes `results_reproduced.csv`.",
        "It exits non-zero if the hash does not match.",
        "",
        "## Contents",
        "",
        "| file | description |",
        "| --- | --- |",
        "| `manifest.json` | filter document, dataset hash, result hash, model versions |",
        "| `compounds.json` | frozen dataset snapshot |",
        "| `results.csv` | compounds matched by this run |",
        "| `results.json` | matched ids and per-run statistics |",
        "| `screen.py` | dependency-free reproduction script |",
        "",
        "## Provenance",
        "",
        f"- app {manifest['appVersion']}",
        f"- engine {manifest['engineVersion']}",
        f"- ADMET model {manifest['admetModel']}",
        f"- dataset {manifest['dataset']['version']} ({manifest['dataset']['count']} compounds)",
        f"- dataset sha256 `{manifest['dataset']['sha256']}`",
        f"- filter sha256 `{manifest['filtersHash']}`",
        f"- result sha256 `{manifest['result']['hash']}`",
        "",
        "ADMET values are transparent heuristics for triage, not experimental data.",
        "See the Method page for the full equations.",
        "",
    ]
    return "\n".join(lines)


def build_bundle(
    *,
    name: str,
    note: str,
    filter_spec: dict,
    filters_hash: str,
    search_resolved: list[str] | None,
    result: dict,
    records: list[dict],
    created_at: str | None = None,
    run_id: str | None = None,
) -> bytes:
    manifest = build_manifest(
        name=name,
        note=note,
        filter_spec=filter_spec,
        filters_hash=filters_hash,
        search_resolved=search_resolved,
        result=result,
        created_at=created_at,
        run_id=run_id,
    )
    matched = {record["id"]: record for record in records}
    selected = [matched[i] for i in sorted(result["ids"]) if i in matched]

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        def write(path: str, content: str) -> None:
            info = zipfile.ZipInfo(path, date_time=(2024, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, content)

        write("manifest.json", json.dumps(manifest, indent=2, sort_keys=True) + "\n")
        write("compounds.json", json.dumps(records, indent=1, sort_keys=True) + "\n")
        write("results.csv", results_csv(selected))
        write(
            "results.json",
            json.dumps(
                {"count": result["count"], "hash": result["resultHash"], "ids": sorted(result["ids"]), "stats": result["stats"]},
                indent=2,
                sort_keys=True,
            )
            + "\n",
        )
        write("screen.py", STANDALONE_SCREEN)
        write("README.md", build_readme(manifest))
    return buffer.getvalue()
