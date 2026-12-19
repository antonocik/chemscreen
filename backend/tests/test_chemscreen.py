import csv
import io
import json
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import chem, dataset, db, engine
from app.main import app


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "runs.db")
    db.init()
    return TestClient(app)


def spec(**payload) -> engine.FilterSpec:
    return engine.FilterSpec.model_validate(payload)


# --- dataset -----------------------------------------------------------------


def test_dataset_is_complete_and_content_addressed():
    records, digest = dataset.load()
    assert len(records) == 1346
    assert len({record["id"] for record in records}) == len(records)
    assert digest == dataset.sha256_text(dataset.canonical_json(records))
    for record in records:
        descriptors = record["descriptors"]
        assert descriptors["mw"] > 0
        assert 0.0 <= descriptors["qed"] <= 1.0
        assert 0.0 <= record["admet"]["herg"] <= 1.0
        assert record["smiles"]


def test_depiction_returns_svg():
    svg = chem.depict_svg("CN1CCN(CC1)c1ccc(cc1)C(=O)O")
    assert "<svg" in svg


def test_small_rings_are_detected_exactly():
    epoxide = chem.mol_from_smiles("CC1OC1")
    aziridine = chem.mol_from_smiles("CC1CN1")
    cyclopropyl = chem.mol_from_smiles("CC1CC1")
    assert "epoxide" in chem.structural_alerts(epoxide)
    assert "aziridine" in chem.structural_alerts(aziridine)
    assert chem.structural_alerts(cyclopropyl) == []


def test_amide_amine_is_not_an_aromatic_amine_alert():
    anilide = chem.mol_from_smiles("CC(=O)Nc1ccccc1")
    aniline = chem.mol_from_smiles("Nc1ccccc1")
    assert chem.structural_alerts(anilide) == []
    assert chem.structural_alerts(aniline) == ["aromatic_amine"]


# --- engine ------------------------------------------------------------------


def test_ranges_are_inclusive_at_both_ends():
    records, _ = dataset.load()
    probe = next(record for record in records if record["descriptors"]["mw"] > 200)
    mw = probe["descriptors"]["mw"]
    result = engine.evaluate(records, spec(ranges={"mw": {"min": mw, "max": mw}}))
    assert probe["id"] in result["ids"]
    assert all(
        record["descriptors"]["mw"] == mw
        for record in records
        if record["id"] in set(result["ids"])
    )


def test_text_query_matches_name_and_smiles():
    records, _ = dataset.load()
    by_name = engine.evaluate(records, spec(query="ibuprofen"))
    assert by_name["count"] >= 1
    assert all("ibuprofen" in (record["name"] + record["series"] + record["id"] + record["smiles"]).lower() for record in records if record["id"] in set(by_name["ids"]))


def test_drug_likeness_rules_reduce_the_set():
    records, _ = dataset.load()
    base = engine.evaluate(records, spec())
    veber = engine.evaluate(records, spec(rules={"veber": True}))
    assert 0 < veber["count"] < base["count"]


def test_alert_ceilings_are_respected():
    records, _ = dataset.load()
    result = engine.evaluate(records, spec(maxPains=0, maxBrenk=0, maxAlerts=0))
    ids = set(result["ids"])
    assert ids
    for record in records:
        if record["id"] in ids:
            assert record["rules"]["pains"] == 0
            assert record["rules"]["brenk"] == 0
            assert record["rules"]["alertCount"] == 0


def test_substructure_search_returns_matching_subset():
    records, _ = dataset.load()
    resolved = engine.resolve_search(records, engine.SearchSpec(mode="substructure", query="c1ccncc1"))
    assert resolved
    pattern = chem.mol_from_smiles("c1ccncc1")
    for record in records:
        if record["id"] in resolved:
            assert chem.mol_from_smiles(record["smiles"]).HasSubstructMatch(pattern)


def test_similarity_threshold_is_monotonic():
    records, _ = dataset.load()
    loose = engine.resolve_search(records, engine.SearchSpec(mode="similarity", query="CC(=O)Oc1ccccc1C(=O)O", threshold=0.2))
    tight = engine.resolve_search(records, engine.SearchSpec(mode="similarity", query="CC(=O)Oc1ccccc1C(=O)O", threshold=0.8))
    assert tight <= loose


def test_unknown_range_key_is_rejected():
    with pytest.raises(ValueError):
        spec(ranges={"nonsense": {"min": 1}})


# --- API + persistence -------------------------------------------------------


def test_health_reports_dataset_digest(client):
    payload = client.get("/api/health").json()
    records, digest = dataset.load()
    assert payload["ok"] is True
    assert payload["compounds"] == len(records)
    assert payload["datasetHash"] == digest


def test_screen_endpoint_agrees_with_engine(client):
    body = {"filter": {"ranges": {"mw": {"min": 200, "max": 400}}, "rules": {"veber": True}}}
    response = client.post("/api/screen", json=body)
    assert response.status_code == 200
    records, _ = dataset.load()
    expected = engine.evaluate(records, spec(**body["filter"]))
    assert response.json()["resultHash"] == expected["resultHash"]


def test_run_roundtrip_verify_and_export(client):
    body = {
        "name": "Unit test run",
        "note": "created by pytest",
        "filter": {"ranges": {"mw": {"min": 250, "max": 350}}, "maxPains": 0},
    }
    created = client.post("/api/runs", json=body)
    assert created.status_code == 200
    run = created.json()
    assert run["resultCount"] > 0
    assert "resultIds" not in run

    listed = client.get("/api/runs").json()["runs"]
    assert [item["id"] for item in listed] == [run["id"]]

    verified = client.post(f"/api/runs/{run['id']}/verify").json()
    assert verified["ok"] is True
    assert verified["recomputedHash"] == run["resultHash"]

    manifest = client.get(f"/api/runs/{run['id']}/manifest").json()
    assert manifest["dataset"]["sha256"] == run["datasetHash"]
    assert manifest["result"]["count"] == run["resultCount"]

    archive = client.get(f"/api/runs/{run['id']}/bundle")
    assert archive.status_code == 200
    assert archive.content[:2] == b"PK"

    table = client.get(f"/api/runs/{run['id']}/results.csv")
    rows = list(csv.DictReader(io.StringIO(table.text)))
    assert len(rows) == run["resultCount"]

    deleted = client.delete(f"/api/runs/{run['id']}")
    assert deleted.status_code == 200
    assert client.get(f"/api/runs/{run['id']}").status_code == 404


def test_compare_endpoint_reports_set_differences(client):
    first = client.post("/api/runs", json={"name": "A", "filter": {"ranges": {"mw": {"max": 300}}}}).json()
    second = client.post("/api/runs", json={"name": "B", "filter": {"ranges": {"mw": {"max": 500}}}}).json()
    payload = client.post("/api/compare", json={"a": first["id"], "b": second["id"]}).json()
    assert payload["counts"]["onlyB"] > 0
    assert payload["counts"]["onlyA"] == 0
    assert payload["counts"]["kept"] == first["resultCount"]


def test_unknown_run_is_404(client):
    assert client.get("/api/runs/run_missing").status_code == 404
    assert client.get("/api/runs/run_missing/bundle").status_code == 404


def test_bundle_replays_offline_and_detects_tampering(client, tmp_path):
    created = client.post(
        "/api/runs",
        json={"name": "Replay check", "filter": {"ranges": {"mw": {"max": 320}}, "rules": {"veber": True}}},
    ).json()
    payload = client.get(f"/api/runs/{created['id']}/bundle").content

    target = tmp_path / "bundle"
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        archive.extractall(target)
        assert {"manifest.json", "compounds.json", "results.csv", "screen.py", "README.md"} <= set(archive.namelist())

    manifest = json.loads((target / "manifest.json").read_text())
    assert manifest["result"]["hash"] == created["resultHash"]

    ok = subprocess.run([sys.executable, "screen.py"], cwd=target, capture_output=True, text=True)
    assert ok.returncode == 0, ok.stderr
    assert str(created["resultCount"]) in ok.stdout

    records = json.loads((target / "compounds.json").read_text())
    records[0]["name"] = "tampered"
    (target / "compounds.json").write_text(json.dumps(records))

    tampered = subprocess.run([sys.executable, "screen.py"], cwd=target, capture_output=True, text=True)
    assert tampered.returncode == 1
    assert "mismatch" in (tampered.stdout + tampered.stderr).lower()
