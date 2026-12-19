"""Emit the static payload that powers the GitHub Pages build.

The Pages deployment has no Python runtime, so everything the browser needs is
precomputed here: descriptors, depictions, Morgan fingerprints and the match
sets for a curated fragment library. Screening itself runs in the browser with
the same primitives as ``app.engine``; the hashes are re-implemented in
``frontend/src/lib/hash.ts`` and checked against ``hash-fixtures.json``.
"""

from __future__ import annotations

import base64
import json
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

from app import bundle, chem, dataset, engine  # noqa: E402
from app.version import APP_VERSION, BUNDLE_SCHEMA, DATASET_VERSION, ENGINE_VERSION  # noqa: E402

OUT = BACKEND.parent / "frontend" / "public" / "data"

FRAGMENTS: list[tuple[str, str]] = [
    ("Pyridine", "c1ccncc1"),
    ("Piperazine", "N1CCNCC1"),
    ("Morpholine", "O1CCNCC1"),
    ("Piperidine", "N1CCCCC1"),
    ("Pyrrolidine", "N1CCCC1"),
    ("Benzamide", "c1ccccc1C(=O)N"),
    ("Sulfonamide", "S(=O)(=O)N"),
    ("Indole", "c1ccc2[nH]ccc2c1"),
    ("Quinoline", "c1ccc2ncccc2c1"),
    ("Benzimidazole", "c1ccc2[nH]cnc2c1"),
    ("Naphthalene", "c1ccc2ccccc2c1"),
    ("Biphenyl", "c1ccccc1-c1ccccc1"),
    ("Urea", "NC(=O)N"),
    ("Nitrile", "C#N"),
    ("Carboxylic acid", "C(=O)[OH]"),
    ("Primary amine", "[NX3;H2;!$(NC=O)]"),
    ("Tertiary amine", "[NX3;H0;!$(NC=O);!$(N=*)]"),
    ("Amide", "C(=O)N"),
    ("Ester", "C(=O)O[#6]"),
    ("Ether", "[OD2]([#6])[#6]"),
    ("Trifluoromethyl", "C(F)(F)F"),
    ("Fluoro", "[F]"),
    ("Chloro", "[Cl]"),
    ("Bromo", "[Br]"),
    ("Phenol", "Oc1ccccc1"),
    ("Aniline", "Nc1ccccc1"),
    ("Aldehyde", "[CX3H1](=O)"),
    ("Nitro", "[N+](=O)[O-]"),
    ("Thiophene", "c1ccsc1"),
    ("Imidazole", "c1c[nH]cn1"),
    ("Pyrazole", "c1cc[nH]n1"),
    ("Acetyl", "CC(=O)"),
]


def write(name: str, payload: str) -> None:
    (OUT / name).write_text(payload)


def fingerprint_b64(mol) -> str:
    bits = chem.morgan_fp(mol).ToBitString()
    return base64.b64encode(int(bits, 2).to_bytes(len(bits) // 8, "big")).decode()


def fragment_hits(records: list[dict], smarts: str) -> list[str]:
    from rdkit import Chem

    pattern = Chem.MolFromSmarts(smarts)
    if pattern is None:
        raise SystemExit(f"bad fragment SMARTS: {smarts}")
    hits = []
    for record in records:
        mol = chem.mol_from_smiles(record["smiles"])
        if mol is not None and mol.HasSubstructMatch(pattern):
            hits.append(record["id"])
    return hits


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "structures").mkdir(exist_ok=True)

    records, digest = dataset.load()
    meta = dataset.meta()
    series: dict[str, int] = {}
    sources: dict[str, int] = {}
    for record in records:
        series[record["series"]] = series.get(record["series"], 0) + 1
        sources[record["source"]] = sources.get(record["source"], 0) + 1
    meta["series"] = sorted(
        [{"name": name, "count": count} for name, count in series.items()],
        key=lambda item: (-item["count"], item["name"]),
    )
    meta["sources"] = sources

    write("compounds.json", json.dumps(records, separators=(",", ":")))
    write("meta.json", json.dumps(meta, separators=(",", ":")))
    write(
        "constants.json",
        json.dumps(
            {
                "appVersion": APP_VERSION,
                "engineVersion": ENGINE_VERSION,
                "admetModel": meta["admetModel"],
                "bundleSchema": BUNDLE_SCHEMA,
                "datasetVersion": DATASET_VERSION,
                "datasetHash": digest,
                "datasetCount": len(records),
            },
            indent=1,
        ),
    )
    write("columns.json", json.dumps(bundle.CSV_COLUMNS))
    write("screen.py.txt", bundle.STANDALONE_SCREEN)

    fragments = []
    for label, smarts in FRAGMENTS:
        ids = fragment_hits(records, smarts)
        if ids:
            fragments.append({"label": label, "query": smarts, "count": len(ids), "ids": ids})
    fragments.sort(key=lambda item: (-item["count"], item["label"]))
    write("fragments.json", json.dumps(fragments, separators=(",", ":")))

    fps = {}
    for record in records:
        mol = chem.mol_from_smiles(record["smiles"])
        if mol is not None:
            fps[record["id"]] = fingerprint_b64(mol)
    write("fingerprints.json", json.dumps({"bits": 2048, "data": fps}, separators=(",", ":")))

    references = []
    for record in records:
        if record["source"] != "reference":
            continue
        mol = chem.mol_from_smiles(record["smiles"])
        if mol is None:
            continue
        references.append(
            {
                "id": record["id"],
                "name": record["name"],
                "smiles": record["smiles"],
                "fp": fingerprint_b64(mol),
            }
        )
    write("references.json", json.dumps(references, separators=(",", ":")))

    svg_dir = OUT / "structures"
    for record in records:
        svg = chem.depict_svg(record["smiles"], 360, 230)
        if svg is None:
            raise SystemExit(f"could not depict {record['id']}")
        (svg_dir / f"{record['id']}.svg").write_text(svg)

    fixtures = []
    for payload in [
        {},
        {"ranges": {"mw": {"min": 200, "max": 450}, "herg": {"max": 0.4}}},
        {"rules": {"veber": True}, "maxPains": 0},
        {"query": "benzamide"},
        {"search": {"mode": "substructure", "query": "c1ccncc1", "threshold": 0.7}},
        {"search": {"mode": "similarity", "query": "CC(=O)Oc1ccccc1C(=O)O", "threshold": 0.35}},
    ]:
        spec = engine.FilterSpec.model_validate(payload)
        result = engine.evaluate(records, spec)
        fixtures.append(
            {
                "filter": json.loads(spec.model_dump_json()),
                "filtersHash": result["filtersHash"],
                "resultHash": result["resultHash"],
                "count": result["count"],
                "ids": result["ids"],
            }
        )
    write("hash-fixtures.json", json.dumps(fixtures, indent=1))

    print(
        f"static payload: {len(records)} compounds, {len(fragments)} fragments, "
        f"{len(references)} references, {len(list(svg_dir.iterdir()))} structures -> {OUT}"
    )


if __name__ == "__main__":
    main()
