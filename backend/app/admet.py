"""Transparent, deterministic ADMET triage models.

These are *heuristic* estimates for early-stage triage only. They are not
experimental measurements and must not be used for regulatory decisions.
Every equation below is published in the app's Method page and embedded in
exported bundles, so a screening result can be recomputed from the dataset
snapshot alone.

The only literature-derived equation is ESOL aqueous solubility (Delaney,
J. Chem. Inf. Comput. Sci. 2004, 44, 1000-1005). The remaining endpoints are
coefficient-fitted heuristics calibrated to produce plausible ranges on
drug-like chemistry.
"""

from __future__ import annotations

import math

MODEL_VERSION = "admet-heuristic/1.0.0"

FEATURE_DOCS = [
    {
        "key": "logS",
        "label": "Aqueous solubility (ESOL)",
        "unit": "log mol/L",
        "higherIsBetter": True,
        "domain": [-9.0, 0.5],
        "equation": "logS = 0.16 - 0.63*logP - 0.0062*MW + 0.066*RotB - 0.74*AP",
        "note": "Delaney (2004) ESOL model. AP = aromatic atoms / heavy atoms.",
    },
    {
        "key": "caco2",
        "label": "Caco-2 permeability",
        "unit": "10^-6 cm/s",
        "higherIsBetter": True,
        "domain": [0.05, 100.0],
        "equation": "log10(Papp) = -5.15 + 0.22*logP - 0.010*TPSA - 0.18*HBD, Papp = 10^(log10(Papp)+6)",
        "note": "Heuristic fitted to passive-diffusion trends; clamped to 10^-7.2 .. 10^-4.0 cm/s.",
    },
    {
        "key": "herg",
        "label": "hERG inhibition risk",
        "unit": "probability",
        "higherIsBetter": False,
        "domain": [0.0, 1.0],
        "equation": "sigmoid(-5.2 + 0.55*logP + 2.2*basicAmine + 0.003*MW + 0.25*aromaticRings - 0.010*TPSA)",
        "note": "Basic amine and lipophilicity dominate hERG liability.",
    },
    {
        "key": "cyp3a4",
        "label": "CYP3A4 inhibition",
        "unit": "probability",
        "higherIsBetter": False,
        "domain": [0.0, 1.0],
        "equation": "sigmoid(-3.4 + 0.45*logP + 0.30*aromaticRings + 0.0015*MW - 0.006*TPSA)",
        "note": "Heuristic; does not distinguish competitive vs. mechanism-based inhibition.",
    },
    {
        "key": "ppb",
        "label": "Plasma protein binding",
        "unit": "% bound",
        "higherIsBetter": False,
        "domain": [0.0, 100.0],
        "equation": "100 * sigmoid(0.95*logP - 0.2 + 0.0022*MW), clamped to 5 .. 99.9",
        "note": "Lipophilicity-driven heuristic for albumin binding.",
    },
    {
        "key": "ames",
        "label": "Ames mutagenicity",
        "unit": "probability",
        "higherIsBetter": False,
        "domain": [0.0, 1.0],
        "equation": "min(0.95, 0.04 + 0.45*amesAlert + 0.02*max(0, logP-3))",
        "note": "Driven by structural alerts (nitroaromatic, aromatic amine, epoxide, ...).",
    },
    {
        "key": "bbb",
        "label": "Blood-brain barrier penetration",
        "unit": "probability",
        "higherIsBetter": True,
        "domain": [0.0, 1.0],
        "equation": "sigmoid(1.6 + 0.42*logP - 0.025*TPSA - 0.55*HBD - 0.004*MW + 0.6*basicAmine)",
        "note": "Neutral preference: high is desirable for CNS programs, low for peripherally restricted drugs.",
    },
    {
        "key": "clearance",
        "label": "Predicted clearance",
        "unit": "mL/min/kg",
        "higherIsBetter": False,
        "domain": [0.3, 60.0],
        "equation": "clamp(1.5 + 1.6*logP + 0.5*aromaticRings + 0.9*basicAmine - 0.010*TPSA, 0.3, 60)",
        "note": "Hepatic clearance proxy; not a metabolic stability assay.",
    },
    {
        "key": "halfLife",
        "label": "Predicted half-life",
        "unit": "h",
        "higherIsBetter": True,
        "domain": [0.3, 72.0],
        "equation": "clamp(29.1 / clearance, 0.3, 72)",
        "note": "Derived from clearance with an assumed 0.7 L/kg volume of distribution.",
    },
]


def _sigmoid(z: float) -> float:
    if z >= 0:
        return 1.0 / (1.0 + math.exp(-z))
    e = math.exp(z)
    return e / (1.0 + e)


def predict(desc: dict, has_basic_amine: bool, ames_alert: bool) -> dict:
    """Return ADMET estimates for one compound.

    ``desc`` carries the RDKit descriptors computed in :mod:`app.chem`; the
    function is pure so the same inputs always produce the same outputs.
    """
    logp = desc["logp"]
    mw = desc["mw"]
    tpsa = desc["tpsa"]
    hbd = desc["hbd"]
    rotb = desc["rotb"]
    aromatic_rings = desc["aromaticRings"]
    aromatic_atoms = desc["aromaticAtoms"]
    heavy_atoms = desc["heavyAtoms"]
    basic = 1.0 if has_basic_amine else 0.0

    ap = aromatic_atoms / heavy_atoms if heavy_atoms else 0.0
    log_s = 0.16 - 0.63 * logp - 0.0062 * mw + 0.066 * rotb - 0.74 * ap

    log_papp = -5.15 + 0.22 * logp - 0.010 * tpsa - 0.18 * hbd
    log_papp = max(-7.2, min(-4.0, log_papp))
    caco2 = 10 ** (log_papp + 6)

    herg = _sigmoid(-5.2 + 0.55 * logp + 2.2 * basic + 0.003 * mw + 0.25 * aromatic_rings - 0.010 * tpsa)
    cyp3a4 = _sigmoid(-3.4 + 0.45 * logp + 0.30 * aromatic_rings + 0.0015 * mw - 0.006 * tpsa)
    ppb = 100.0 * _sigmoid(0.95 * logp - 0.2 + 0.0022 * mw)
    ppb = max(5.0, min(99.9, ppb))
    ames = min(0.95, 0.04 + (0.45 if ames_alert else 0.0) + 0.02 * max(0.0, logp - 3.0))
    bbb = _sigmoid(1.6 + 0.42 * logp - 0.025 * tpsa - 0.55 * hbd - 0.004 * mw + 0.6 * basic)
    clearance = 1.5 + 1.6 * logp + 0.5 * aromatic_rings + 0.9 * basic - 0.010 * tpsa
    clearance = max(0.3, min(60.0, clearance))
    half_life = max(0.3, min(72.0, 29.1 / clearance))

    return {
        "logS": round(log_s, 2),
        "caco2": round(caco2, 2),
        "herg": round(herg, 3),
        "cyp3a4": round(cyp3a4, 3),
        "ppb": round(ppb, 1),
        "ames": round(ames, 3),
        "bbb": round(bbb, 3),
        "clearance": round(clearance, 2),
        "halfLife": round(half_life, 2),
    }
