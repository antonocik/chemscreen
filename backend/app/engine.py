"""Screening engine.

A filter is a plain JSON document. Both the browser (live preview) and this
module (authoritative evaluation) apply the same primitives:

* inclusive numeric ranges on descriptors / ADMET estimates
* Lipinski violation ceiling and structural-alert ceilings
* boolean drug-likeness rules (Veber, Ghose, Egan)
* case-insensitive text query over id, name, series and SMILES
* an optional structure-search result set (substructure or similarity)

Keeping the primitive set this small is what makes a saved run reproducible
from the filter document and the dataset snapshot alone.
"""

from __future__ import annotations

import statistics
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator
from rdkit import Chem, DataStructs

from . import chem
from .dataset import DESCRIPTOR_KEYS, canonical_json, sha256_text
from .version import ENGINE_VERSION

ADMET_KEYS = [
    "logS",
    "caco2",
    "herg",
    "cyp3a4",
    "ppb",
    "ames",
    "bbb",
    "clearance",
    "halfLife",
]
RANGE_KEYS = DESCRIPTOR_KEYS + ADMET_KEYS


class RangeSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")
    min: float | None = None
    max: float | None = None


class RuleSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")
    veber: bool = False
    ghose: bool = False
    egan: bool = False


class SearchSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Literal["none", "substructure", "similarity"] = "none"
    query: str = ""
    threshold: float = Field(default=0.7, ge=0.0, le=1.0)


class FilterSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str = ""
    ranges: dict[str, RangeSpec] = Field(default_factory=dict)
    maxLipinskiViolations: int | None = None
    maxPains: int | None = None
    maxBrenk: int | None = None
    maxAlerts: int | None = None
    rules: RuleSpec = Field(default_factory=RuleSpec)
    search: SearchSpec = Field(default_factory=SearchSpec)

    @field_validator("ranges")
    @classmethod
    def _known_range_keys(cls, value: dict[str, RangeSpec]) -> dict[str, RangeSpec]:
        unknown = set(value) - set(RANGE_KEYS)
        if unknown:
            raise ValueError(f"unknown range keys: {sorted(unknown)}")
        return value


def value_of(record: dict, key: str) -> float:
    if key in DESCRIPTOR_KEYS:
        return record["descriptors"][key]
    return record["admet"][key]


def filter_hash(spec: FilterSpec) -> str:
    return sha256_text(canonical_json(spec.model_dump(mode="json")))


def result_hash(ids: list[str]) -> str:
    return sha256_text("\n".join(sorted(ids)))


def resolve_search(records: list[dict], spec: SearchSpec) -> set[str] | None:
    """Resolve a structure search to a set of compound ids."""
    if spec.mode == "none":
        return None
    query = spec.query.strip()
    if not query:
        raise ValueError("structure search needs a query")

    if spec.mode == "substructure":
        pattern = Chem.MolFromSmarts(query)
        if pattern is None:
            mol = chem.mol_from_smiles(query)
            if mol is None:
                raise ValueError("query is neither valid SMARTS nor valid SMILES")
            pattern = mol
        hits = set()
        for record in records:
            mol = chem.mol_from_smiles(record["smiles"])
            if mol is not None and mol.HasSubstructMatch(pattern):
                hits.add(record["id"])
        return hits

    probe = chem.mol_from_smiles(query)
    if probe is None:
        raise ValueError("query is not valid SMILES")
    probe_fp = chem.morgan_fp(probe)
    hits = set()
    for record in records:
        mol = chem.mol_from_smiles(record["smiles"])
        if mol is None:
            continue
        score = DataStructs.TanimotoSimilarity(probe_fp, chem.morgan_fp(mol))
        if score >= spec.threshold:
            hits.add(record["id"])
    return hits


def matches(record: dict, spec: FilterSpec, search_ids: set[str] | None) -> bool:
    if search_ids is not None and record["id"] not in search_ids:
        return False

    query = spec.query.strip().lower()
    if query:
        haystack = " ".join(
            [record["id"], record["name"], record["series"], record["smiles"]]
        ).lower()
        if query not in haystack:
            return False

    for key, bounds in spec.ranges.items():
        value = value_of(record, key)
        if bounds.min is not None and value < bounds.min:
            return False
        if bounds.max is not None and value > bounds.max:
            return False

    rules = record["rules"]
    if spec.maxLipinskiViolations is not None and rules["lipinskiViolations"] > spec.maxLipinskiViolations:
        return False
    if spec.maxPains is not None and rules["pains"] > spec.maxPains:
        return False
    if spec.maxBrenk is not None and rules["brenk"] > spec.maxBrenk:
        return False
    if spec.maxAlerts is not None and rules["alertCount"] > spec.maxAlerts:
        return False
    if spec.rules.veber and not rules["veber"]:
        return False
    if spec.rules.ghose and not rules["ghose"]:
        return False
    if spec.rules.egan and not rules["egan"]:
        return False
    return True


def screen(records: list[dict], spec: FilterSpec) -> list[dict]:
    search_ids = resolve_search(records, spec.search)
    return [record for record in records if matches(record, spec, search_ids)]


def _median(values: list[float], digits: int = 2) -> float | None:
    if not values:
        return None
    return round(statistics.median(values), digits)


def stats(matched: list[dict], total: int) -> dict:
    count = len(matched)
    return {
        "count": count,
        "total": total,
        "passRate": round(count / total, 4) if total else 0.0,
        "median": {
            "mw": _median([r["descriptors"]["mw"] for r in matched], 1),
            "logp": _median([r["descriptors"]["logp"] for r in matched]),
            "tpsa": _median([r["descriptors"]["tpsa"] for r in matched], 1),
            "qed": _median([r["descriptors"]["qed"] for r in matched], 3),
            "logS": _median([r["admet"]["logS"] for r in matched]),
            "caco2": _median([r["admet"]["caco2"] for r in matched]),
            "herg": _median([r["admet"]["herg"] for r in matched], 3),
            "ppb": _median([r["admet"]["ppb"] for r in matched], 1),
        },
        "clean": {
            "ro5": sum(r["rules"]["lipinskiViolations"] == 0 for r in matched),
            "veber": sum(bool(r["rules"]["veber"]) for r in matched),
            "egan": sum(bool(r["rules"]["egan"]) for r in matched),
            "ghose": sum(bool(r["rules"]["ghose"]) for r in matched),
            "painsFree": sum(r["rules"]["pains"] == 0 for r in matched),
            "brenkFree": sum(r["rules"]["brenk"] == 0 for r in matched),
            "alertFree": sum(r["rules"]["alertCount"] == 0 for r in matched),
            "hergSafe": sum(r["admet"]["herg"] <= 0.3 for r in matched),
            "amesClean": sum(r["admet"]["ames"] <= 0.1 for r in matched),
        },
    }


def evaluate(records: list[dict], spec: FilterSpec) -> dict:
    matched = screen(records, spec)
    ids = [record["id"] for record in matched]
    return {
        "ids": ids,
        "count": len(ids),
        "resultHash": result_hash(ids),
        "filtersHash": filter_hash(spec),
        "engineVersion": ENGINE_VERSION,
        "stats": stats(matched, len(records)),
    }
