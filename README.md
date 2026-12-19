# Evidence Check

Pre-review attribution verifier for marketplace enforcement drafts.

On shared-catalog product pages, multiple merchants sell under the same product ID and compete for the Featured Offer (Buy Box). If the Featured Offer rotates between a test purchase and a later page capture, a draft complaint can name the currently featured merchant or cite their offer row while still referencing a real seller ID that exists on the listing.

Evidence Check verifies the chain of custody across three independent records before a reviewer signs off:

1. Who the draft names (`draft.seller`)
2. Who actually fulfilled the inspected test order (`order.seller`, linked via `inspection.order_line`)
3. Whether the specific offer row cited in the draft (`draft.row`) belongs to that seller in a complete, uncorrupted page capture

## Scope

This is an independent prototype backed by synthetic offline fixtures. It does not connect to external marketplaces, label real merchants, adjudicate counterfeiting, or submit takedowns. A passing check (`CONSISTENT`) maps to **Ready for review** only.

## Architecture

```
backend/app/evidence/
  fixtures_data.py   Immutable base case + 24 dot-patch fixture definitions
  html_renderer.py   Renders captures to two distinct HTML layouts + receipt/inspection text
  parsers.py         stdlib html.parser.HTMLParser extracting values + exact line/span offsets
  verifier.py        Pure 6-step ordered verifier + 3 independent evaluators
  repository.py      Cached read-only case loader (deep-copied on read)

backend/app/
  api.py             Thin FastAPI router under /api
  main.py            CORS + structured 404/422 validation error handlers

frontend/src/
  app/api/[...path]  Same-origin proxy to FastAPI (allowlisted routes, 503 on outage)
  app/page.tsx       Review workspace (defaults directly to `swapped`)
  app/evaluations/   24-case benchmark comparing 3 attribution approaches
  lib/storage.ts     Draft-only sessionStorage persistence keyed by fixture version
```

### Design Notes

- **Server-owned verification:** The browser never evaluates correctness or sends source data. `POST /api/cases/{id}/verify` accepts only a proposed `draft` payload (`ConfigDict(extra="forbid")`), reloads immutable sources by case ID, and rejects attempts to override `order`, `capture`, `inspection`, `expected`, or `status` with HTTP `422`.
- **Single-field draft revisions:** Correcting a seller mismatch (`Use order seller`) mutates only `draft.seller`, intentionally leaving `draft.row` untouched. If the cited row belongs to another merchant, the verifier immediately holds the draft on `ROW_SELLER` rather than silently rewriting two legal fields at once.
- **Deterministic parsing and provenance:** Captures are rendered and parsed back through Python's `HTMLParser` across two DOM layouts (`offer_table_v1` table markup and `seller_cards_v2` card list markup). Every extracted field stores its file name, line number, character highlight span, and escaped raw excerpt. Incomplete renders and missing records return explicit missing states with no fabricated snippets and no auto-repair actions.
- **Market-scoped identity:** Seller display names are treated strictly as convenience labels resolved by stable seller ID within the matching market. Name collisions, storefront renames, reordered rows, photo changes, and Featured Offer changes do not alter attribution.
- **Client resilience:** Edits use request sequencing and `AbortController` cancellation to prevent stale responses. Session storage persists draft edits only (never cached verdicts) and revalidates every saved revision against FastAPI on refresh. If FastAPI is unreachable, the UI preserves the last confirmed draft and surfaces an inline retry without falling back to optimistic state.

## Verification Pipeline & Benchmark

Checks execute strictly in order and stop at the first failure so unchecked steps are never marked as passed:

1. Draft completeness (`MISSING_DRAFT`)
2. Capture completeness and UTC timestamp (`RECAPTURE`)
3. Capture ID, market, and product ID match (`CAPTURE_ID`, `PAGE_MARKET`, `PAGE_ASIN`)
4. Unique cited offer row with nonblank seller ID matching `draft.seller` (`RECAPTURE`, `ROW_SELLER`)
5. Attached test order matching line, market, product ID, and seller (`MISSING_ORDER`, `ORDER_LINE`, `ORDER_MARKET`, `ORDER_ASIN`, `ORDER_SELLER`)
6. Attached inspection matching draft ID and order line (`MISSING_INSPECTION`, `INSPECTION_ID`, `INSPECTION_LINE`)

Running the 24 constructed cases (8 supported, 16 unsupported) against three checks produces:

| Check | Scope | Unsupported passes | Supported kept |
| :--- | :--- | :---: | :---: |
| `page_only` | Capture market, product ID, and seller present anywhere on page | `13 / 16` | `8 / 8` |
| `page_and_order` | Adds order market, product ID, and seller; ignores cited row, capture integrity, inspection | `8 / 16` | `8 / 8` |
| `full_trace` | Full 6-step verifier | `0 / 16` | `8 / 8` |

`full_trace` matches `24 / 24` expected primary reason codes. Expected labels are kept outside verifier logic and omitted from `/api/cases` review responses.

## API Routes

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/health`, `/api/health` | Service health check |
| `GET` | `/api/cases` | Case list + `fixture_version` + `default_case_id` |
| `GET` | `/api/cases/{id}` | Immutable sources, source spans, original draft, and verification result (`404` if unknown) |
| `POST` | `/api/cases/{id}/verify` | Recomputes verification for `{ "draft": ... }` only (`422` on extra/override keys) |
| `POST` | `/api/evaluations/run` | Runs all 24 original immutable cases across all three approaches |

The Next.js proxy forwards `/api/*` to `EVIDENCE_API_URL` (default `http://127.0.0.1:8000`).

## Local Setup

Requires Python 3.12+ and Node.js 20+.

### Backend

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### Frontend

```bash
cd frontend
npm install
npm run dev -- --hostname 127.0.0.1 --port 3000
```

For a production build:

```bash
cd frontend
npm run build
npm run start -- --hostname 127.0.0.1 --port 3000
```

Open `http://127.0.0.1:3000/` for the reviewer and `http://127.0.0.1:3000/evaluations` for the 24-case suite.

## Running Tests & Checks

```bash
# Backend unit and API tests (25 tests)
cd backend
pytest -v

# Frontend unit tests, type-check, lint, and build
cd frontend
node --test tests/storage.test.mjs
npx tsc --noEmit
npm run lint
npm run build
```

## Quick Walkthrough

1. Open `http://127.0.0.1:3000/` — loads `swapped`, held on **Seller mismatch** (`Birch (S-82)` in draft vs `Aster (S-17)` on order `L-41`).
2. Click **Use order seller** — updates only `draft.seller` to `S-17`; the backend immediately holds the case on **Wrong offer cited** because row `R-82` belongs to `Birch`.
3. Click **Cite Aster’s offer** — updates only `draft.row` to `R-17`; transitions to **Ready for review** while `Birch` remains `Featured`.
4. Open **View changes** to inspect Original / Revision 1 / Revision 2 diffs, click any source pointer to view the line-highlighted HTML or receipt excerpt, export JSON, or click **Reset** to restore the opening state.
5. Open **Evaluations**, run all 24 cases, and open `partial_render` or `absent_receipt` to verify incomplete/missing evidence handling.
