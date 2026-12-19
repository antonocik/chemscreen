"""Build the illustrative screening library.

Run from the repository root:

    python backend/scripts/build_dataset.py

The output (``backend/data/compounds.json``) is committed so screening runs
are reproducible without RDKit. Molecules are either reference drugs (with a
molecular-weight sanity check) or combinatorial analogs built from medicinal
chemistry cores and substituents.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from rdkit import Chem  # noqa: E402

from app import admet, chem  # noqa: E402

DATASET_VERSION = "1.0.0"
OUT = ROOT / "data" / "compounds.json"

CORES: list[tuple[str, str]] = [
    ("Phenyl", "c1ccc(cc1){R}"),
    ("Pyridyl", "c1ccc(nc1){R}"),
    ("Naphthyl", "c1ccc2ccccc2c1{R}"),
    ("Indole", "c1ccc2[nH]ccc2c1{R}"),
    ("Quinoline", "c1ccc2ncccc2c1{R}"),
    ("Benzamide", "O=C(Nc1ccccc1)c1ccc(cc1){R}"),
    ("Morpholide", "O=C(c1ccc(cc1){R})N1CCOCC1"),
    ("Sulfonamide", "O=S(=O)(c1ccc(cc1){R})N1CCN(C)CC1"),
    ("Benzylpiperazine", "c1ccc(cc1{R})CN1CCN(C)CC1"),
    ("Anisamide", "COc1ccc(cc1{R})C(=O)N(C)C"),
    ("Biaryl", "c1ccc(cc1{R})c1ccncc1"),
    ("Piperidide", "O=C(N1CCCCC1)c1ccc(cc1){R}"),
    ("Morpholinoethoxy", "c1ccc(cc1{R})OCCN1CCOCC1"),
    ("Urea", "c1ccc(cc1{R})NC(=O)NC1CCCCC1"),
    ("Nitrile", "N#Cc1ccc(cc1{R})N1CCCCC1"),
    ("Benzimidazole", "CCn3c({R})nc4ccccc34"),
    ("Fluorobenzamide", "O=C(c1ccc(cc1{R})F)Nc1ccncc1"),
    ("Aminopyridine", "O=C(Nc1ccc(nc1)C)c1ccc(cc1){R}"),
]

R_GROUPS: list[tuple[str, str]] = [
    ("F", "F"),
    ("Cl", "Cl"),
    ("Br", "Br"),
    ("Me", "C"),
    ("Et", "CC"),
    ("iPr", "C(C)C"),
    ("tBu", "C(C)(C)C"),
    ("OMe", "OC"),
    ("OEt", "OCC"),
    ("OH", "O"),
    ("NH2", "N"),
    ("NMe2", "N(C)C"),
    ("CN", "C#N"),
    ("CF3", "C(F)(F)F"),
    ("COOH", "C(=O)O"),
    ("CONH2", "C(=O)N"),
    ("CONMe2", "C(=O)N(C)C"),
    ("SO2Me", "S(=O)(=O)C"),
    ("SO2NH2", "S(=O)(=O)N"),
    ("Morpholino", "N1CCOCC1"),
    ("N-Me-piperazine", "N1CCN(C)CC1"),
    ("Pyridyl", "c1ccncc1"),
    ("F-phenyl", "c1ccc(F)cc1"),
    ("MeO-phenyl", "c1ccc(OC)cc1"),
    ("CH2OH", "CO"),
    ("OCH2CF3", "OCC(F)(F)F"),
    ("NHCOMe", "NC(=O)C"),
    ("COOMe", "C(=O)OC"),
    ("Cyclohexyl", "C1CCCCC1"),
    ("Cyclopentyl", "C1CCCC1"),
    ("Cyclopropyl", "C1CC1"),
    ("CH2-cyclohexyl", "CC1CCCCC1"),
    ("O-cyclohexyl", "OC1CCCCC1"),
    ("Tetrahydropyran", "C1CCOCC1"),
    ("Acetylpiperazine", "N1CCN(CC1)C(=O)C"),
    ("Benzyl", "Cc1ccccc1"),
    ("Phenoxy", "Oc1ccccc1"),
]

TWO_POINT_CORES: list[tuple[str, str]] = [
    ("Benzoic acid", "c1ccc(cc1{R1})C(=O)O"),
    ("Benzonitrile", "c1ccc(cc1{R1})C#N"),
    ("Phenol", "c1ccc(cc1{R1})O"),
    ("Aniline", "c1ccc(cc1{R1})N"),
    ("Benzylamine", "c1ccc(cc1{R1})CN"),
    ("Toluene", "c1ccc(cc1{R1})C"),
    ("Trifluoromethyl", "c1ccc(cc1{R1})C(F)(F)F"),
    ("Methoxy", "c1ccc(cc1{R1})OC"),
    ("Sulfonamide", "c1ccc(cc1{R1})S(=O)(=O)N"),
    ("Dimethylamino", "c1ccc(cc1{R1})N(C)C"),
]

BIG_CORES: list[tuple[str, str]] = [
    ("Diaryl ether", "c1ccc(cc1{R})Oc1ccc(cc1)C(=O)N2CCOCC2"),
    ("Acyl sulfonamide", "c1ccc(cc1{R})C(=O)Nc1ccc(cc1)S(=O)(=O)N2CCN(C)CC2"),
    ("Benzyl piperazine acid", "c1ccc(cc1{R})CN1CCN(CC1)c1ccc(cc1)C(=O)O"),
    ("Benzamide piperazine", "c1ccc(cc1{R})NC(=O)c1ccc(cc1)N1CCN(C)CC1"),
    ("Biphenyl acid", "c1ccc(cc1{R})c1ccc(cc1)C(=O)O"),
    ("Piperidine urea", "c1ccc(cc1{R})NC(=O)N1CCC(CC1)C(=O)O"),
    ("Sulfonamide piperidine", "c1ccc(cc1{R})S(=O)(=O)N1CCC(CC1)C(=O)O"),
    ("Phenylpiperazine ether", "c1ccc(cc1{R})OCCN1CCN(CC1)c1ccccc1"),
    ("Trifluoromethyl benzamide", "c1ccc(cc1{R})C(=O)Nc1ccc(cc1)C(F)(F)F"),
    ("Benzimidazole morpholine", "c3ccc4c(c3)nc({R})n4CCN1CCOCC1"),
    ("Pyrimidine piperazine", "O=C(Nc1ccc(cc1{R})C)N1CCN(CC1)c1ncccn1"),
    ("Chlorophenyl piperidine", "c1ccc(cc1{R})C(=O)N1CCC(CC1)c1ccc(Cl)cc1"),
    ("Pyrazolone", "c1ccc(cc1{R})C1=CC(=O)N(c2ccccc2)N1"),
    ("Phthalimide", "c1ccc(cc1{R})N1C(=O)c2ccccc2C1=O"),
    ("Boc piperazine", "c1ccc(cc1{R})C(=O)N1CCN(CC1)C(=O)OC(C)(C)C"),
    ("Morpholino ester", "c1ccc(cc1{R})C(=O)OCCN1CCOCC1"),
]

CHALLENGE_CORES: list[tuple[str, str]] = [
    ("Nitroaromatic", "O=[N+]([O-])c1ccc(cc1){R}"),
    ("Aniline", "Nc1ccc(cc1){R}"),
    ("Epoxide", "C1OC1c1ccc(cc1){R}"),
    ("Michael acceptor", "O=C(/C=C/c1ccccc1)c1ccc(cc1){R}"),
    ("Quinone", "O=C1C=CC(=O)C(=C1)c1ccc(cc1){R}"),
    ("Hydrazide", "NNC(=O)c1ccc(cc1){R}"),
    ("Azo dye", "c1ccc(cc1{R})N=Nc1ccccc1"),
    ("Aldehyde", "O=Cc1ccc(cc1){R}"),
    ("Catechol", "Oc1ccc(cc1{R})O"),
]

PEPTIDE_CORES: list[tuple[str, str]] = [
    ("Dipeptide acid", "CC(C)C[C@H](NC(=O)c1ccc(cc1{R})C(=O)N[C@@H](Cc1ccccc1)C(=O)O)C(=O)O"),
    ("Benzamide glutamate", "O=C(N[C@@H](CCC(=O)O)C(=O)O)c1ccc(cc1{R})C"),
    ("Sulfonamide dipeptide", "O=S(=O)(c1ccc(cc1{R})C)N[C@@H](CC(C)C)C(=O)NCC(=O)O"),
    ("Urea diacid", "O=C(Nc1ccc(cc1{R})C)N[C@@H](CC(=O)O)C(=O)O"),
    ("Biphenyl tetrazole", "c1ccc(cc1{R})c1ccc(cc1)-c1nnn[nH]1"),
    ("Long-chain acid", "CCCCCCCC(=O)Nc1ccc(cc1{R})C(=O)O"),
]

LIPOPHILIC_CORES: list[tuple[str, str]] = [
    ("Dioctyl amide", "CCCCCCCCN(CCCCCCCC)C(=O)c1ccc(cc1{R})C"),
    ("Bis-CF3 amide", "FC(F)(F)c1ccc(cc1{R})C(=O)Nc1ccc(cc1)C(F)(F)F"),
    ("Di-tert-butyl amide", "CC(C)(C)c1ccc(cc1{R})C(=O)Nc1ccc(cc1)C(C)(C)C"),
    ("PEG acid", "COCCOCCOCCOCCOc1ccc(cc1{R})C(=O)O"),
]

LIPOPHILIC_R = ["F", "Cl", "Me", "OMe", "CN", "CF3", "COOH", "CONH2", "Cyclohexyl", "Benzyl"]

PEPTIDE_R = ["F", "Cl", "Me", "OMe", "CN", "CF3", "OH", "COOH", "CONH2", "Morpholino"]

BIG_R = ["F", "Cl", "Me", "OMe", "CN", "CF3", "COOH", "CONH2", "CONMe2", "SO2NH2", "Morpholino", "N-Me-piperazine", "Pyridyl", "CH2OH", "Cyclohexyl", "Tetrahydropyran"]

CHALLENGE_R = ["F", "Cl", "Me", "OMe", "CN", "CF3", "COOH", "CONH2", "NMe2", "OH", "SO2Me", "Morpholino"]

TWO_POINT_R = ["F", "Cl", "Me", "OMe", "CN", "CF3", "OH", "NH2", "COOH", "CONH2", "SO2Me", "Morpholino", "Cyclohexyl", "CH2OH", "NMe2", "Tetrahydropyran", "Benzyl", "Acetylpiperazine"]

REFERENCE: list[tuple[str, str, float]] = [
    ("Aspirin", "CC(=O)Oc1ccccc1C(=O)O", 180.16),
    ("Ibuprofen", "CC(C)Cc1ccc(cc1)C(C)C(=O)O", 206.28),
    ("Paracetamol", "CC(=O)Nc1ccc(O)cc1", 151.16),
    ("Caffeine", "Cn1c(=O)c2c(ncn2C)n(C)c1=O", 194.19),
    ("Warfarin", "CC(=O)CC(c1ccccc1)c1c(O)c2ccccc2oc1=O", 308.33),
    ("Imatinib", "Cc1ccc(NC(=O)c2ccc(CN3CCN(C)CC3)cc2)cc1Nc1nccc(n1)-c1cccnc1", 493.60),
    ("Metformin", "CN(C)C(=N)NC(=N)N", 129.16),
    ("Amoxicillin", "CC1(C)S[C@@H]2[C@H](NC(=O)[C@@H](N)c3ccc(O)cc3)C(=O)N2[C@H]1C(=O)O", 365.40),
    ("Ciprofloxacin", "O=C(O)c1cn(C2CC2)c2cc(N3CCNCC3)c(F)cc2c1=O", 331.34),
    ("Atorvastatin", "CC(C)c1c(C(=O)Nc2ccccc2)c(-c2ccccc2)c(-c2ccc(F)cc2)n1CC[C@@H](O)C[C@@H](O)CC(=O)O", 558.64),
    ("Sildenafil", "CCCc1nn(C)c2c1nc([nH]c2=O)-c1cc(ccc1OCC)S(=O)(=O)N1CCN(C)CC1", 474.57),
    ("Omeprazole", "COc1ccc2[nH]c(S(=O)Cc3ncc(C)c(OC)c3C)nc2c1", 345.40),
    ("Diazepam", "CN1C(=O)CN=C(c2ccccc2)c2cc(Cl)ccc21", 284.74),
    ("Propranolol", "CC(C)NCC(O)COc1cccc2ccccc12", 259.34),
    ("Atenolol", "CC(C)NCC(O)COc1ccc(CC(N)=O)cc1", 266.34),
    ("Metoprolol", "COCCc1ccc(OCC(O)CNC(C)C)cc1", 267.36),
    ("Verapamil", "COc1ccc(CCN(C)CCCC(C#N)(C(C)C)c2ccc(OC)c(OC)c2)cc1OC", 454.56),
    ("Fluoxetine", "CNCCC(Oc1ccc(cc1)C(F)(F)F)c1ccccc1", 309.33),
    ("Sertraline", "CN[C@H]1CC[C@@H](c2ccc(Cl)c(Cl)c2)c2ccccc21", 306.23),
    ("Haloperidol", "OC1(CCN(CC1)CCCC(=O)c1ccc(F)cc1)c1ccc(Cl)cc1", 375.86),
    ("Naproxen", "COc1ccc2cc(ccc2c1)[C@@H](C)C(=O)O", 230.26),
    ("Diclofenac", "OC(=O)Cc1ccccc1Nc1c(Cl)cccc1Cl", 296.15),
    ("Celecoxib", "Cc1ccc(cc1)-c1cc(nn1-c1ccc(cc1)S(N)(=O)=O)C(F)(F)F", 381.37),
    ("Loratadine", "CCOC(=O)N1CCC(=C2CCc3ccc(Cl)cc3-c3cccnc32)CC1", 382.88),
    ("Cetirizine", "OC(=O)COCCN1CCN(CC1)C(c1ccccc1)c1ccc(Cl)cc1", 388.89),
    ("Diphenhydramine", "CN(C)CCOC(c1ccccc1)c1ccccc1", 255.36),
    ("Chlorpheniramine", "CN(C)CCC(c1ccc(Cl)cc1)c1ccccn1", 274.79),
    ("Furosemide", "NS(=O)(=O)c1cc(C(=O)O)c(NCc2ccco2)cc1Cl", 330.74),
    ("Hydrochlorothiazide", "NS(=O)(=O)c1cc2c(cc1Cl)NCNS2(=O)=O", 297.74),
    ("Sorafenib", "CNC(=O)c1cc(Oc2ccc(NC(=O)Nc3cc(C(F)(F)F)ccc3Cl)cc2)ccn1", 464.82),
    ("Gefitinib", "COc1cc2ncnc(Nc3ccc(F)c(Cl)c3)c2cc1OCCCN1CCOCC1", 446.90),
    ("Erlotinib", "COCCOc1cc2ncnc(Nc3cccc(C#C)c3)c2cc1OCCOC", 393.44),
    ("Sunitinib", "CCN(CC)CCNC(=O)c1c(C)[nH]c(/C=C2\\C(=O)Nc3ccc(F)cc32)c1C", 398.47),
    ("Amlodipine", "CCOC(=O)C1=C(COCCN)NC(C)=C(C1c1ccccc1Cl)C(=O)OC", 408.88),
    ("Nifedipine", "COC(=O)C1=C(C)NC(C)=C(C1c1ccccc1[N+](=O)[O-])C(=O)OC", 346.33),
    ("Diltiazem", "COc1ccc(cc1)C1Sc2ccccc2N(CCN(C)C)C(=O)C1OC(C)=O", 414.52),
    ("Lidocaine", "CCN(CC)CC(=O)Nc1c(C)cccc1C", 234.34),
    ("Bupivacaine", "CCCCN1CCCCC1C(=O)Nc1c(C)cccc1C", 288.43),
    ("Tadalafil", "CN1CC(=O)N2[C@@H](Cc3c([nH]c4ccccc34)[C@@H]2C(=O)1)c1ccc2OCOc2c1", 389.40),
    ("Vardenafil", "CCCc1nn(C)c2c1nc([nH]c2=O)-c1cc(ccc1OCC)S(=O)(=O)N1CCN(CC1)CC", 488.58),
    ("Allopurinol", "O=c1[nH]cnc2[nH]cnc12", 136.11),
    ("Theophylline", "Cn1c(=O)c2[nH]cnc2n(C)c1=O", 180.16),
    ("Nicotine", "CN1CCC[C@H]1c1cccnc1", 162.23),
    ("Penicillin G", "CC1(C)S[C@@H]2[C@H](NC(=O)Cc3ccccc3)C(=O)N2[C@H]1C(=O)O", 334.39),
    ("Fluconazole", "OC(Cn1cncn1)(Cn1cncn1)c1ccc(F)cc1F", 306.27),
    ("Probenecid", "CCCN(CCC)S(=O)(=O)c1ccc(C(=O)O)cc1", 285.36),
    ("Indomethacin", "COc1ccc2c(c1)c(CC(=O)O)c(C)n2C(=O)c1ccc(Cl)cc1", 357.79),
    ("Ketoprofen", "CC(C(=O)O)c1cccc(c1)C(=O)c1ccccc1", 254.28),
    ("Fenofibrate", "CC(C)(Oc1ccc(cc1)C(=O)c1ccc(Cl)cc1)C(=O)OC(C)C", 360.83),
    ("Gemfibrozil", "Cc1ccc(C)c(OCCCC(C)(C)C(=O)O)c1", 250.33),
    ("Chloroquine", "CCN(CC)CCCC(C)Nc1ccnc2ccc(Cl)cc12", 319.87),
    ("Fluorouracil", "O=c1[nH]cc(F)c(=O)[nH]1", 130.08),
    ("Cyclophosphamide", "ClCCN(CCCl)P1(=O)NCCCO1", 261.09),
    ("Tamoxifen", "CC/C(=C(\\c1ccccc1)c1ccc(OCCN(C)C)cc1)c1ccccc1", 371.51),
    ("Salbutamol", "CC(C)(C)NCC(O)c1ccc(O)c(CO)c1", 239.31),
    ("Metoclopramide", "CCN(CC)CCNC(=O)c1cc(Cl)c(N)cc1OC", 299.80),
    ("Tramadol", "CN(C)C[C@H]1CCCC[C@@]1(O)c1ccc(OC)cc1", 263.38),
    ("Fentanyl", "CCC(=O)N(c1ccccc1)C1CCN(CCc2ccccc2)CC1", 336.47),
    ("Bupropion", "CC(NC(C)(C)C)C(=O)c1cccc(Cl)c1", 239.74),
    ("Venlafaxine", "CN(C)C(Cc1ccc(OC)cc1)C1(O)CCCCC1", 277.40),
    ("Amitriptyline", "CN(C)CCC=C1c2ccccc2CCc2ccccc21", 277.40),
    ("Imipramine", "CN(C)CCCN1c2ccccc2CCc2ccccc21", 280.41),
    ("Chlorpromazine", "CN(C)CCCN1c2ccccc2Sc2ccc(Cl)cc21", 318.86),
    ("Donepezil", "COc1cc2c(cc1OC)C(=O)C(CC1CCN(Cc3ccccc3)CC1)C2", 379.49),
]


def build_record(smiles: str, name: str, series: str, source: str) -> dict | None:
    mol = chem.mol_from_smiles(smiles)
    if mol is None:
        return None
    desc = chem.descriptors(mol)
    if desc["mw"] < 90 or desc["mw"] > 900:
        return None
    basic = chem.has_basic_amine(mol)
    alerts = chem.structural_alerts(mol)
    admet_pred = admet.predict(desc, basic, chem.ames_alert(mol))
    rules = chem.rule_flags(desc)
    rules["pains"] = len(chem.catalog_matches(chem.PAINS_CATALOG, mol))
    rules["brenk"] = len(chem.catalog_matches(chem.BRENK_CATALOG, mol))
    rules["alertCount"] = len(alerts)
    return {
        "name": name,
        "series": series,
        "source": source,
        "smiles": Chem.MolToSmiles(mol),
        "formula": chem.formula(mol),
        "descriptors": desc,
        "admet": admet_pred,
        "rules": rules,
        "alerts": alerts,
    }



def main() -> None:
    records: dict[str, dict] = {}
    dropped: list[str] = []

    def add(smiles: str, name: str, series: str, source: str) -> None:
        rec = build_record(smiles, name, series, source)
        if rec is None:
            dropped.append(name)
            return
        key = rec["smiles"]
        if key in records:
            return
        records[key] = rec

    for name, smiles, expected_mw in REFERENCE:
        rec = build_record(smiles, name, "Reference drug", "reference")
        if rec is None:
            dropped.append(name)
            continue
        if abs(rec["descriptors"]["mw"] - expected_mw) > 1.0:
            dropped.append(f"{name} (MW {rec['descriptors']['mw']} != {expected_mw})")
            continue
        records.setdefault(rec["smiles"], rec)

    for series, template in CORES:
        for label, fragment in R_GROUPS:
            add(template.replace("{R}", fragment), f"{series} {label}", series, "analog")

    r_lookup = dict(R_GROUPS)
    for series, template in TWO_POINT_CORES:
        for label in TWO_POINT_R:
            add(template.replace("{R1}", r_lookup[label]), f"{series} {label}", series, "analog")

    for series, template in BIG_CORES:
        for label in BIG_R:
            add(template.replace("{R}", r_lookup[label]), f"{series} {label}", series, "analog")

    for series, template in PEPTIDE_CORES:
        for label in PEPTIDE_R:
            add(template.replace("{R}", r_lookup[label]), f"{series} {label}", series, "analog")

    for series, template in LIPOPHILIC_CORES:
        for label in LIPOPHILIC_R:
            add(template.replace("{R}", r_lookup[label]), f"{series} {label}", series, "analog")

    for series, template in CHALLENGE_CORES:
        for label in CHALLENGE_R:
            add(template.replace("{R}", r_lookup[label]), f"{series} {label}", series, "challenge")

    ordered = sorted(records.values(), key=lambda r: r["smiles"])
    for index, rec in enumerate(ordered, start=1):
        rec["id"] = f"CMP-{index:04d}"

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(ordered, indent=1, sort_keys=True) + "\n")

    mws = [r["descriptors"]["mw"] for r in ordered]
    logps = [r["descriptors"]["logp"] for r in ordered]
    qeds = [r["descriptors"]["qed"] for r in ordered]
    print(f"wrote {len(ordered)} compounds -> {OUT}")
    print(f"  reference: {sum(r['source'] == 'reference' for r in ordered)}")
    print(f"  MW   {min(mws):.0f} .. {max(mws):.0f}  (median {sorted(mws)[len(mws) // 2]:.0f})")
    print(f"  logP {min(logps):.1f} .. {max(logps):.1f}  (median {sorted(logps)[len(logps) // 2]:.1f})")
    print(f"  QED  {min(qeds):.2f} .. {max(qeds):.2f}  (median {sorted(qeds)[len(qeds) // 2]:.2f})")
    print(f"  alerts>0: {sum(r['rules']['alertCount'] > 0 for r in ordered)}")
    print(f"  pains>0 : {sum(r['rules']['pains'] > 0 for r in ordered)}")
    if dropped:
        print(f"  dropped {len(dropped)}: {', '.join(dropped)}")


if __name__ == "__main__":
    main()
