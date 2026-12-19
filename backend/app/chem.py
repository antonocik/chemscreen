"""RDKit-backed descriptor and alert computation.

Everything here is deterministic for a given RDKit version. The dataset is
built once with :mod:`scripts.build_dataset` and committed, so the screening
engine never needs RDKit at query time except for structure search and
depictions.
"""

from __future__ import annotations

from functools import lru_cache

from rdkit import Chem, RDLogger
from rdkit.Chem import Crippen, Descriptors, FilterCatalog, QED, rdFingerprintGenerator, rdMolDescriptors

RDLogger.DisableLog("rdApp.*")

BASIC_AMINE_SMARTS = Chem.MolFromSmarts("[NX3;H2,H1,H0;!$(NC=O);!$(NS(=O)(=O));!$(N=*);!$(N#*);!$(N[N,O])]")
ARYL_AMINE_SMARTS = Chem.MolFromSmarts("[NX3;H2,H1,H0]-c")

# Structural alerts used for the Ames heuristic and the alert counter.
ALERT_SMARTS: list[tuple[str, str]] = [
    ("nitroaromatic", "[$([NX3](=O)=O),$([NX3+]([O-])=O)]-c"),
    ("aromatic_amine", "[NX3;H2,H1;!$(NC=O);!$(NS(=O)(=O));!$(N=*)]-c"),
    ("hydrazine", "[NX3][NX3]"),
    ("acyl_halide", "C(=O)[F,Cl,Br,I]"),
    ("michael_acceptor", "C=C[CX3]=O"),
    ("aldehyde", "[CX3H1](=O)[#6]"),
    ("nitrosamine", "[NX3]-[NX3]=O"),
    ("alkyl_halide", "[CX4][Cl,Br,I]"),
    ("thiol", "[SX2H]"),
    ("peroxide", "[OX2][OX2]"),
]

_ALERT_PATTERNS = [(name, Chem.MolFromSmarts(smarts)) for name, smarts in ALERT_SMARTS]

_pains_params = FilterCatalog.FilterCatalogParams()
_pains_params.AddCatalog(FilterCatalog.FilterCatalogParams.FilterCatalogs.PAINS)
PAINS_CATALOG = FilterCatalog.FilterCatalog(_pains_params)

_brenk_params = FilterCatalog.FilterCatalogParams()
_brenk_params.AddCatalog(FilterCatalog.FilterCatalogParams.FilterCatalogs.BRENK)
BRENK_CATALOG = FilterCatalog.FilterCatalog(_brenk_params)

_MORGAN = rdFingerprintGenerator.GetMorganGenerator(radius=2, fpSize=2048)


def mol_from_smiles(smiles: str) -> Chem.Mol | None:
    mol = Chem.MolFromSmiles(smiles)
    if mol is None:
        return None
    try:
        Chem.SanitizeMol(mol)
    except Exception:
        return None
    return mol


def has_basic_amine(mol: Chem.Mol) -> bool:
    if not mol.HasSubstructMatch(BASIC_AMINE_SMARTS):
        return False
    # Anilines and other N-aryl amines are weak bases; exclude them.
    for match in mol.GetSubstructMatches(BASIC_AMINE_SMARTS):
        atom = mol.GetAtomWithIdx(match[0])
        if not any(nb.GetSymbol() == "C" and not nb.GetIsAromatic() for nb in atom.GetNeighbors()):
            continue
        return True
    return False


AMES_ALERTS = {"nitroaromatic", "aromatic_amine", "epoxide", "aziridine", "hydrazine", "nitrosamine", "michael_acceptor"}

ALERT_ORDER = [name for name, _ in ALERT_SMARTS] + ["epoxide", "aziridine"]


def _three_membered_rings(mol: Chem.Mol) -> set[str]:
    found: set[str] = set()
    for ring in mol.GetRingInfo().AtomRings():
        if len(ring) != 3:
            continue
        symbols = [mol.GetAtomWithIdx(index).GetSymbol() for index in ring]
        if symbols.count("C") == 2 and symbols.count("O") == 1:
            found.add("epoxide")
        if symbols.count("C") == 2 and symbols.count("N") == 1:
            found.add("aziridine")
    return found


def structural_alerts(mol: Chem.Mol) -> list[str]:
    found = {name for name, pattern in _ALERT_PATTERNS if pattern is not None and mol.HasSubstructMatch(pattern)}
    found |= _three_membered_rings(mol)
    return [name for name in ALERT_ORDER if name in found]


def ames_alert(mol: Chem.Mol) -> bool:
    return bool(AMES_ALERTS.intersection(structural_alerts(mol)))


def catalog_matches(catalog: FilterCatalog.FilterCatalog, mol: Chem.Mol) -> list[str]:
    return sorted({entry.GetDescription() for entry in catalog.GetMatches(mol)})


def descriptors(mol: Chem.Mol) -> dict:
    heavy = mol.GetNumHeavyAtoms()
    aromatic_atoms = sum(1 for atom in mol.GetAtoms() if atom.GetIsAromatic())
    return {
        "mw": round(Descriptors.MolWt(mol), 2),
        "logp": round(Crippen.MolLogP(mol), 2),
        "tpsa": round(rdMolDescriptors.CalcTPSA(mol), 2),
        "hbd": rdMolDescriptors.CalcNumHBD(mol),
        "hba": rdMolDescriptors.CalcNumHBA(mol),
        "rotb": rdMolDescriptors.CalcNumRotatableBonds(mol),
        "rings": rdMolDescriptors.CalcNumRings(mol),
        "aromaticRings": rdMolDescriptors.CalcNumAromaticRings(mol),
        "aromaticAtoms": aromatic_atoms,
        "heavyAtoms": heavy,
        "fracCsp3": round(rdMolDescriptors.CalcFractionCSP3(mol), 3),
        "mr": round(Crippen.MolMR(mol), 2),
        "qed": round(QED.qed(mol), 3),
        "heteroatoms": rdMolDescriptors.CalcNumHeteroatoms(mol),
    }


def rule_flags(desc: dict) -> dict:
    violations = 0
    violations += desc["mw"] > 500
    violations += desc["logp"] > 5
    violations += desc["hbd"] > 5
    violations += desc["hba"] > 10
    veber = desc["rotb"] <= 10 and desc["tpsa"] <= 140
    ghose = (
        160 <= desc["mw"] <= 480
        and -0.4 <= desc["logp"] <= 5.6
        and 40 <= desc["mr"] <= 130
        and 20 <= desc["heavyAtoms"] <= 70
    )
    egan = desc["logp"] <= 5.88 and desc["tpsa"] <= 131.6
    return {
        "lipinskiViolations": int(violations),
        "veber": bool(veber),
        "ghose": bool(ghose),
        "egan": bool(egan),
    }


def formula(mol: Chem.Mol) -> str:
    return rdMolDescriptors.CalcMolFormula(mol)


def morgan_fp(mol: Chem.Mol):
    return _MORGAN.GetFingerprint(mol)


@lru_cache(maxsize=2048)
def depict_svg(smiles: str, width: int = 180, height: int = 120) -> str | None:
    mol = mol_from_smiles(smiles)
    if mol is None:
        return None
    from rdkit.Chem.Draw import rdMolDraw2D

    drawer = rdMolDraw2D.MolDraw2DSVG(width, height)
    opts = drawer.drawOptions()
    opts.clearBackground = False
    opts.bondLineWidth = 1.6
    opts.padding = 0.06
    opts.fixedFontSize = -1
    opts.minFontSize = 10
    opts.maxFontSize = 16
    rdMolDraw2D.PrepareAndDrawMolecule(drawer, mol)
    drawer.FinishDrawing()
    return drawer.GetDrawingText()


def svg_bytes(svg: str) -> bytes:
    return svg.encode("utf-8")


def png_bytes(smiles: str, width: int = 220, height: int = 150) -> bytes | None:
    mol = mol_from_smiles(smiles)
    if mol is None:
        return None
    from rdkit.Chem.Draw import rdMolDraw2D

    drawer = rdMolDraw2D.MolDraw2DCairo(width, height)
    opts = drawer.drawOptions()
    opts.clearBackground = True
    opts.bondLineWidth = 2
    rdMolDraw2D.PrepareAndDrawMolecule(drawer, mol)
    drawer.FinishDrawing()
    return drawer.GetDrawingText()
