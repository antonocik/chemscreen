# AGENTS.md

Repo notes for future agent sessions. Keep this file current.

## Commands

```bash
pip install -r requirements.txt
python backend/scripts/build_dataset.py     # regenerate backend/data/compounds.json
python -m pytest backend/tests -q           # 17 tests, ~2s
./run.sh                                    # build frontend + serve on :12000
python -m uvicorn app.main:app --app-dir backend --port 12000
cd frontend && npm run build                # tsc + vite build into frontend/dist
```

FastAPI serves `frontend/dist` itself (`backend/app/main.py` mounts it with an SPA fallback), so
one process serves API and UI. The app is developed/served on port 12000 in this environment.

## Layout

- `backend/app/admet.py` — heuristic endpoints + `MODEL_VERSION` + `FEATURE_DOCS` (equations
  shown on the Method page). Change a formula ⇒ bump `MODEL_VERSION`.
- `backend/app/chem.py` — RDKit parsing, descriptors, `structural_alerts`, `depict_svg`.
- `backend/app/dataset.py` — loads and hashes the dataset; `DESCRIPTOR_KEYS` drives valid
  range keys.
- `backend/app/engine.py` — pydantic `FilterSpec` and the authoritative matcher. Keep this in
  lockstep with `frontend/src/filters.ts`.
- `backend/app/db.py` — SQLite runs store (`backend/var/runs.db`, gitignored).
- `backend/app/bundle.py` — manifest, CSV, and the standalone `screen.py` embedded in exports.
- `frontend/src/App.tsx` — shell, screen state, dialogs, exports; components under
  `frontend/src/components/`.

## Conventions and gotchas

- **Filter semantics must stay identical** in `engine.py` (server) and `filters.ts` (client
  preview): inclusive bounds, `null` = no constraint, case-insensitive substring query,
  structure search resolved to an id set first.
- **Ring digits in SMILES templates**: substituent fragments use ring closure `1`. A core
  template that still has ring `1` open at the `{R}` insertion point will silently fuse the
  substituent into the core. The benzimidazole cores therefore use `3`/`4`. After touching
  `build_dataset.py`, re-check ring sizes across the library.
- **Small-ring alerts** (epoxide, aziridine) are detected from exact 3-membered rings, not
  SMARTS — `C1CN1` produced false positives on fused rings.
- **Aromatic amine alert** excludes amide/sulfonamide N (`[NX3;H2,H1;!$(NC=O);...]-c`).
- Dataset changes invalidate saved runs: verification compares the stored dataset hash and
  reports a mismatch instead of silently re-deriving.
- Bundle ZIPs must stay byte-stable: entries are written with a fixed timestamp
  `(2024,1,1,0,0,0)`.
- Frontend theme tokens live in `frontend/src/styles.css` (`:root` light, `[data-theme=dark]`).
  Structure depictions are always drawn on white cards.
- `format.ts` must keep `toCsv` emitting CRLF and RFC-4180 quoting; exports are tested by row
  count.

## Static mode (GitHub Pages)

- `backend/scripts/build_static.py` writes `frontend/public/data/` (git-ignored). CI regenerates it
  before `npm run build`; never commit the 18 MB payload.
- `frontend/src/lib/static.ts` reimplements the engine in the browser. `frontend/src/lib/hash.ts`
  must stay byte-compatible with `dataset.canonical_json`: floats always print with a decimal
  (`450.0`), keys are sorted, separators are `(",", ":")`. `hash-fixtures.json` pins this — after
  touching either serializer, re-run the fixtures before shipping.
- Bundles built in the browser must carry the *raw* `compounds.json` text. Re-serializing it in JS
  turns `1.0` into `1`, which breaks the dataset hash in `screen.py`.
- Capability gaps are declared, not hidden: `capabilities()` returns `free: false` in static mode so
  FilterRail renders fragment/reference dropdowns instead of a free-text SMARTS box.
- `npm ci` must stay green; `frontend/package-lock.json` is committed.

## Verification habits

- After frontend edits: `cd frontend && npm run build` (catches unused imports / TS errors).
- After API edits: `python -m pytest backend/tests -q`.
- Static smoke: `python backend/scripts/build_static.py`, build with
  `VITE_STATIC=1 VITE_BASE=/chemscreen/`, serve `dist/` under `/chemscreen/`, confirm the library
  loads, a fragment search returns the same count as Python, and a saved run verifies.
- Manual smoke: `GET /api/health`, `POST /api/screen`, save a run, `POST /api/runs/{id}/verify`,
  download a bundle, extract it, run `python screen.py`.
