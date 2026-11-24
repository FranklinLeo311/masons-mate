# Mason's Mate

**Live:** https://masons-mate.vercel.app · developer notes: [CLAUDE.md](CLAUDE.md)

A web app for masons: take-offs, a home designer with a brick-by-brick 3D view, coursing, mortar and concrete,
a catalog where masons add their own brick sizes, and estimates a client can read.

| Part | Stack | Port |
|---|---|---|
| `frontend/` | React 19, TypeScript, Vite, Ant Design 6, Tailwind 4, React Query, three.js (react-three-fiber) | 5175 |
| `backend/` | Python FastAPI, psycopg 3, JWT | 8079 |
| database | PostgreSQL (e.g. Neon), schema **`brisk`** (every table is `brisk.<name>`) | |

## Features
- **Home Designer** (`/designs`): draw walls on a grid with snapping to grid, wall ends, 45°/90°, and to whole and
  half bricks so walls need no cut units. Add doors, windows, gates and room labels. Each wall has its own
  brick/block, wythes, bond (running, stack, English, Flemish, common) and kind (exterior, interior, garden,
  retaining). The **3D view** lays every wall brick by brick in its bond, with bonded corners, cut units around
  openings, lintels, an optional slab and roof, and a *build progress* slider that raises the walls course by course.
  The **live take-off** shows units by type, mortar, ties, joint reinforcement, lintels, footings, slab and
  mason-days, and works out each wall's **story pole**: it picks the course count that puts the most sills and heads
  on a bed joint, and flags any height, length or opening that will need cut units. Undo/redo, five starter
  templates, one-click "Add to estimate".
- **Calculators** (`/tools/...`):
  - Brick & block walls (with an elevation drawing)
  - Concrete: slab, footing, piers, steps, with rebar
  - Mortar types M/S/N/O with a batch recipe, plus cold- and hot-weather rules (TMS 602)
  - Coursing and story pole
  - Pavers

  Each calculator can save to a job or add its lines to an estimate.
- **Bricks & Prices** (`/catalog`): 19 seeded bricks, blocks and pavers (US, UK/EU and Indian sizes). Masons
  **add their own sizes** with a live 3D preview. Also an editable price book.
- **Jobs**, **Estimates** (numbered, markup/tax, price memory, printable quote, copy as text), **Dashboard**,
  **Settings** (business settings, pick lists, users).
- Imperial/metric switch in the header. Imperial inputs take `24' 6"`, `8'`, `30"` or `3/8`. The API is metric (mm).

## Setup
1. **Database**: create a PostgreSQL database, put its URL in `backend/.env` as `DATABASE_URL`, then run
   `backend\.venv\Scripts\python backend\scripts\db_setup.py` (runs every `backend/sql/setup/*.sql` in order).
   Both are idempotent and touch only schema `brisk` (plus a `public.sysutcdatetime()` helper). To change a starter
   template, edit `backend/scripts/build_templates.py` and regenerate that section of `02`.
2. **Backend**
   ```
   cd backend
   python -m venv .venv
   .venv\Scripts\python -m pip install -r requirements.txt
   copy .env.example .env      # fill DATABASE_URL and a long random JWT_SECRET
   .venv\Scripts\python scripts\create_user.py you@company.com "Your Name" admin <password>
   .venv\Scripts\python -m uvicorn app.main:app --port 8079
   ```
3. **Frontend**
   ```
   cd frontend
   npm install
   npm run dev        # http://localhost:5175 (proxies /api to :8079)
   ```
   Production: `npm run build`, then serve `frontend/dist`. If the bundler runs out of memory, set
   `NODE_OPTIONS=--max-old-space-size=6144`.

## Deploy (Vercel)
`vercel.json` builds `frontend/` as static files and runs the FastAPI app as one Python function (`api/index.py`).
Set `DATABASE_URL` and `JWT_SECRET` as environment variables on the Vercel project, then create the first user with
`scripts/create_user.py` from a machine that has the same `DATABASE_URL`.

## Checks
- `backend`: `.venv\Scripts\python -m pytest -q tests` (calculators, design take-off, unit conversion, estimate totals)
- `frontend`: `npx tsc -b` and `npm run build`
- API reference: `docs/api-contract.md`; live docs at `http://localhost:8079/api/docs`

## Roles
`admin` (everything), `estimator` (everything except settings and users), `viewer` (read only).
