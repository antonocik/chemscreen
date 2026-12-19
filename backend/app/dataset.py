"""Dataset loading and content hashing."""

from __future__ import annotations

import hashlib
import json
from functools import lru_cache
from pathlib import Path

from . import admet
from .version import APP_VERSION, DATASET_VERSION, ENGINE_VERSION

DATA_PATH = Path(__file__).resolve().parents[1] / "data" / "compounds.json"


def canonical_json(payload) -> str:
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


@lru_cache(maxsize=1)
def load() -> tuple[list[dict], str]:
    """Return ``(records, sha256)`` for the committed dataset."""
    records = json.loads(DATA_PATH.read_text())
    digest = sha256_text(canonical_json(records))
    return records, digest


def by_id() -> dict[str, dict]:
    records, _ = load()
    return {record["id"]: record for record in records}


DESCRIPTOR_KEYS = [
    "mw",
    "logp",
    "tpsa",
    "hbd",
    "hba",
    "rotb",
    "rings",
    "aromaticRings",
    "heavyAtoms",
    "fracCsp3",
    "mr",
    "qed",
    "heteroatoms",
]


def meta() -> dict:
    records, digest = load()
    return {
        "appVersion": APP_VERSION,
        "engineVersion": ENGINE_VERSION,
        "admetModel": admet.MODEL_VERSION,
        "dataset": {
            "version": DATASET_VERSION,
            "sha256": digest,
            "count": len(records),
        },
        "models": admet.FEATURE_DOCS,
        "descriptorKeys": DESCRIPTOR_KEYS,
        "admetKeys": [doc["key"] for doc in admet.FEATURE_DOCS],
    }
