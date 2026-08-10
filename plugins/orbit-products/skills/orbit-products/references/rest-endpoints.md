# REST Endpoints

The full inventory of what's reachable with an `X-API-KEY`, the soft-save / hard-save / execute flow, and the per-operation routing table — REST first, tRPC next.

Base URL: `https://api.{stage}.orbit.do/v5`. Header: `X-API-KEY: <key>`.

## REST coverage of the product workflow

A swath of formerly tRPC-only mutations now have API-key REST equivalents. The **entire workflow runs end-to-end on REST** — no Orbit MissionControl handoffs except `Shop.offeredProducts` (Orbit Hub gating).

| REST endpoint                                                              | What it replaces                                   | Notes                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /v5/products`                                                        | Orbit MissionControl "New Product"                 | Returns `{ id, validFrom }`. Source stamped as `{ type: "api-key", apiKeyName }`.                                                                                                                                                                                       |
| `POST /v5/product-bricks`                                                  | Orbit MissionControl "New Brick"                   | Returns `{ id, validFrom }`. Empty payload accepted at create time; fill via soft-save. Brick `type` is permanent.                                                                                                                                                      |
| `GET /v5/product-bricks/{brickId}/{validAt}`                               | Orbit MissionControl brick read                    | `validAt` is epoch seconds.                                                                                                                                                                                                                                             |
| `GET /v5/data-pools/{name}/{validAt}`                                      | Orbit MissionControl DataPool read                 | `validAt` is epoch seconds. Returns the DataPool version current at that point. 404 when name doesn't exist for the tenant or no version is valid yet. Gives DataPools the same read symmetry as bricks + products.                                                     |
| `POST /v5/products/{productId}/execute`                                    | "Test product" button                              | Body: `{ transportDraftId }`. Returns full calculator output. 412 on bad draft, 422 with `internalCode: "BRICK_RUNTIME_ERROR"` on brick throw.                                                                                                                          |
| `POST /v5/product-bricks/{brickId}/execute`                                | "Test brick" button                                | Body discriminated by `type`. Single-brick run with operator-UI semantics.                                                                                                                                                                                              |
| `GET /v5/products/{productId}/execution-logs`                              | Orbit MissionControl Product Debug                 | One-call: resolves the latest stream when `streamName` is omitted. `onlyTestRuns` selects scope.                                                                                                                                                                        |
| `GET /v5/products/{productId}/execution-log-streams`                       | List streams, then `…/execution-logs?streamName=`  | Stream-level granularity (e.g. correlate multiple server-side invocations). The path-param `…/{streamName}/events` leg is **deprecated** (404s on slash-bearing stream names) — pass `streamName` as a query param to `/execution-logs` instead.                        |
| `GET /v5/transportshapes`                                                  | tRPC `transportShapes.list`                        | List all shapes for the tenant.                                                                                                                                                                                                                                         |
| `PATCH /v5/transportshapes/{transportShapeId}/products`                    | Orbit MissionControl "Add product to shape"        | Body: `{ add?: string[], remove?: string[], target: "sales" \| "purchasing" }`. Naive read-modify-write.                                                                                                                                                                |
| `POST /v5/soft-save/data-pools` + `POST /v5/hard-save/data-pools`          | Orbit MissionControl DataPool editor               | First-version create + subsequent edits. Same session-token / cohort-rotation contract as bricks.                                                                                                                                                                       |
| `POST /v5/drafts` + `GET /v5/drafts/{id}` + `POST /v5/drafts/{id}/actions` | Operator-only TransportDraft mutations             | Required for `/execute` (which evaluates products against draft state).                                                                                                                                                                                                 |

The tRPC fallback section keeps only what's genuinely still tRPC-only.

## Three log scopes — get this right or waste a debug cycle

This is the single highest-value rule across the whole REST surface. Internalise it.

| Where the log lives                                                               | What populates it                                                                                                                        | How to read it                                                                       |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| **Inline in the response** of `POST /v5/products/{id}/test-cases/run`             | Every ProductTestCase run. **Frozen-time** (`simulatedAt`) execution.                                                                    | `testCaseResults[].logs[]`, `errorMessage`, `errorDetails[]`. **Not anywhere else.** |
| **Test-run log scope** (`/test/products/{id}` or `/test/productBricks/{brickId}`) | `POST /v5/products/{id}/execute` and `POST /v5/product-bricks/{brickId}/execute` (the operator-UI "Test" buttons + the REST equivalents) | `GET /v5/products/{id}/execution-logs?onlyTestRuns=true`                             |
| **Production log scope** (`/products/{id}`)                                        | Real wall-clock shipment pricing — every offer evaluated against a real customer transport                                               | `GET /v5/products/{id}/execution-logs?onlyTestRuns=false` (default)                  |

**Hard rule:** when `POST /test-cases/run` returns `status: "error"` or unexpected diffs, **never** call `/execution-logs` to debug it. Test-case-run logs are NOT there. They live ONLY inline in the response — `testCaseResults[].logs[]` for the brick's `console.*`, `testCaseResults[].errorMessage` for the unwrapped throw, and `testCaseResults[].errorDetails: { path: string[], message: string }[]` for per-field structured issues. Prefer `errorDetails[]` over substring-searching `errorMessage` / `logs[].message` whenever it's populated — it tells you which field of the snapshot to patch.

The reason the platform doesn't write test-case-run logs to the persistent log scopes: frozen-time logs (where `Date.now()` returns `simulatedAt`) can't be safely interleaved into wall-clock log streams. The trade-off is that all test-case-run diagnostics must come back in the response.

## What an API key can do

The API key ability grants blanket CRUD on all regular subjects. There is no scoped-down API key for products today. If the key is valid, the routes below all accept it.

## Routing table — REST first

| Operation                               | REST endpoint                                                                                        | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Create product**                      | `POST /products`                                                                                     | Body: `CreateProductRequest`. Required: `name`, `description`, `type`, `status`, `productBricks`, `bulletPoints`, `isRequestable`. Returns `{ id, validFrom }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Create brick (empty)**                | `POST /product-bricks`                                                                               | Body: `{ type, name, description, payload?, dataPools? }`. `type` permanent. Returns `{ id, validFrom }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Get a product (specific version)        | `GET /products/{productId}/{validAt}`                                                                | `validAt` is epoch seconds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Get a brick** (specific version)      | `GET /product-bricks/{brickId}/{validAt}`                                                            | `validAt` is epoch seconds. For latest, pass the parent product's `validFrom`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Get a DataPool** (specific version)   | `GET /data-pools/{name}/{validAt}`                                                                   | `validAt` is epoch seconds. Returns the DataPool version current at that point — name + payload + meta. 404 if name unknown for the tenant or no version is valid yet. Use the brick's `validFrom` (or a fresh epoch) for "latest".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Calculate offers for a transport        | `POST /products/calculate`                                                                           | Snapshot mode — runs against last-hard-saved version. Use `/execute` with a draft for pending state.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Execute product against draft**       | `POST /products/{productId}/execute`                                                                 | Body: `{ transportDraftId }`. Returns full calculator output for the soft-save / live state. 412/422 envelopes — see § "/execute response codes".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Execute single brick**                | `POST /product-bricks/{brickId}/execute`                                                             | Body discriminated by `type`. Context bricks: `{ type: "context", transportDraftId, productId? }`. Others: also `contextBrickId`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **List execution logs (one call)**      | `GET /products/{productId}/execution-logs?onlyTestRuns=&streamName?=&cursor?=&limit?=`               | Resolves latest stream when `streamName` omitted. Strict-boolean `onlyTestRuns` parse — `"true"`/`"false"`/absent only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| List execution log streams              | `GET /products/{productId}/execution-log-streams?onlyTestRuns=&cursor?=&limit?=`                     | Two-step alternative. Returns paginated stream entries (internal infrastructure fields stripped).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Read events for one stream (deprecated) | `GET /products/{productId}/execution-log-streams/{streamName}/events?onlyTestRuns=&cursor?=&limit?=` | **DEPRECATED** — 404s whenever `streamName` contains `/` (the gateway decodes `%2F` before routing, fragmenting the path segment). Use `GET /products/{productId}/execution-logs?streamName=…` instead — same params, identical reader.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| List test cases                         | `GET /products/{productId}/test-cases?limit&cursor`                                                  |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Get test case                           | `GET /products/{productId}/test-cases/{testCaseId}`                                                  |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Create test case                        | `POST /products/{productId}/test-cases`                                                              | Body: `{ name, simulatedAt, draftSnapshot, expectedOutput? }`. Response includes non-blocking `validationWarnings: DraftSnapshotValidationWarning[]`. See § "POST /products/{id}/test-cases response".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Delete test case                        | `DELETE /products/{productId}/test-cases/{testCaseId}`                                               |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Run all test cases                      | `POST /products/{productId}/test-cases/run`                                                          | Returns `{ testCaseResults: [{ status, diffs, computedOutput, expectedOutput, logs, errorMessage, errorDetails }] }`. **Logs are inline, not in /execution-logs.**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Run for review (session-based)          | `POST /products/{productId}/test-cases/run-for-review`                                               | Returns a `sessionToken`. **Always runs against LIVE last-hard-saved state** — pending soft-saves NOT picked up. Use only for promoting LIVE computed output to ground truth (bootstrap recipe).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Update ground truth                     | `POST /products/test-cases/update-ground-truth`                                                      | Body: `{ sessionToken, keepTestCaseIds, excludedAssertions? }`. Accepts **only review-session tokens** from `/test-cases/run-for-review`. For pending-soft-save promotion, use hard-save with `keepTestCaseIds` instead — see `testing-sop.md` § "Pattern: intentional ground-truth change".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Remove a single assertion               | `POST /products/test-cases/{testCaseId}/remove-assertion`                                            | Body: `{ path }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Soft-save product                       | `POST /soft-save/products`                                                                           | Body: `{ productId, request: EditProductRequest }`. Runs all dependent test cases. **`validFrom` is now optional — omit it (server auto-bumps).**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Soft-save brick                         | `POST /soft-save/product-bricks`                                                                     | Body: `{ productBrickId, request: EditProductBrickRequest }`. **Runs server-side TS validation on `payload`** — see § "Brick payload validation".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Soft-save data-pool**                 | `POST /soft-save/data-pools`                                                                         | Body: `{ name, request: EditDataPoolRequest }`. Same session-token model as bricks. **Response is multi-product:** a DataPool can be referenced by N products, so `response.products[]` carries one entry per affected product and `summary` totals are summed across all of them. Locate the entry whose `productId` matches your target before reading `testCaseResults`; unrelated products' errors are not your problem.                                                                                                                                                                                                                                                                                                                                                          |
| Hard-save product                       | `POST /hard-save/products`                                                                           | Body: `{ sessionToken, keepTestCaseIds, excludedAssertions? }`. Returns `{ saved, entityType, testCasesCreated, testCasesDeleted, newTestCaseIds, entity }`. **The IDs you sent are archived; use `newTestCaseIds` for follow-ups.** 409 → `internalCode: "CONFLICT_RETRY"`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Hard-save brick                         | `POST /hard-save/product-bricks`                                                                     | Same body and response shape as products.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Hard-save data-pool**                 | `POST /hard-save/data-pools`                                                                         | Same body and response shape. **Rotates the test cohorts of every affected product** — collect each product's active test-case ids (`cohortTimestamp === 0`) first and pass them in `keepTestCaseIds`; an empty array archives the existing cohorts.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **List transport shapes**               | `GET /transportshapes`                                                                               | All shapes for the tenant.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Patch product gating on shape**       | `PATCH /transportshapes/{transportShapeId}/products`                                                 | Body: `{ add?: string[], remove?: string[], target: "sales" \| "purchasing" }`. At least one of `add`/`remove` must be non-empty. Add-IDs validated (unknown → 400). Remove-IDs not validated (idempotent). **Path param must be the UUID `id`, not the `name` alias** — even though `GET /transportshapes` returns both, the alias path 404s. **Only works on tenant-owned shapes.** System-managed shapes (`tenantId === null`, e.g. `multi-stop-transport`) return `"transport shape not found"`. There is no REST surface to create a tenant-owned shape — `transportShapes.createAction` is tRPC-only. On a tenant with no pre-existing tenant-owned shape of the desired mode, surface this as a manual one-off (Orbit MissionControl / tRPC) and proceed with the rest of the REST flow. |
| **Create transport draft**              | `POST /drafts`                                                                                       | Body: `{ type, status, shapeId, transport }` — `status` and `shapeId` are REQUIRED (Zod picks them off `TransportDraftSchema`, not optional). For evaluation against a sales product use `status: "draft"`. `payload` is only valid when `type === "decode"`. Used to feed `/execute`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Get transport draft**                 | `GET /drafts/{transportDraftId}`                                                                     |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Patch draft via action**              | `POST /drafts/{transportDraftId}/actions`                                                            | Add products, submit, send/accept/decline shipper offers, etc.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

## Routing table — tRPC fallback (operator JWT only)

These are the **only** mutations left that have no API-key REST equivalent:

| Operation                                                        | tRPC procedure                                                   | Workaround                                                                                                                                            |
| ---------------------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Delete product version                                           | `operators.products.deleteVersion`                               | Orbit MissionControl: Settings → Products → [product] → ⋮ → Delete version. Or leave the version in place and soft-save a `status: "inactive"` version forward. |
| Edit `Shop.offeredProducts` (Orbit Hub)                          | `operators.shops.edit`                                           | Orbit MissionControl: Settings → Shop → Offered Products. Required for Orbit Hub gating.                                                                        |
| Edit voucher catalogue                                           | `operators.vouchers.{create,edit}`                               | Orbit MissionControl: Settings → Vouchers (or wherever the tenant surfaces them).                                                                               |
| Edit `shape.bookableExtras`                                      | `transportShapes.createAction` payload `"shape-bookable-extras"` | Orbit MissionControl: Settings → Transport Shapes → [shape] → Bookable Extras.                                                                                  |
| Free-form TransportShape edit (form / outputs / features / mode) | `transportShapes.createAction` other payload types               | Use `PATCH /v5/transportshapes/{id}/products` for product gating only — anything else still needs Orbit MissionControl.                                         |

There is no public REST endpoint that lists all products of a tenant; fetch product versions individually by id via `GET /v5/products/{id}/{validAt}`.

## /execute response codes

| Code    | Meaning                                                                                                                                                                                        | What to do                                                                                                                                                                                                    |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 200     | Calculator output (`context`, `feasibility`, `lineItems`, `schedule`, `brickMessages`).                                                                                                        | Read the offer; iterate brick TS until shape is right.                                                                                                                                                        |
| 400     | Invalid request body.                                                                                                                                                                          | Check the JSON shape.                                                                                                                                                                                         |
| 401     | Unauthorized (API key).                                                                                                                                                                        | Re-check `X-API-KEY` header.                                                                                                                                                                                  |
| 404     | Product or transport draft not found.                                                                                                                                                          | Confirm IDs and stage / tenant.                                                                                                                                                                               |
| **412** | Draft transport doesn't parse against `TransportForProductsSchema`. `payload.message` starts with literal `"TransportForProductsSchema parse failed:"` and contains the serialised Zod issues. | **Patch the draft** (`POST /drafts/{id}/actions` to mutate, or POST a fresh `/drafts` with the fix). Retry `/execute`.                                                                                        |
| **422** | Brick payload threw at runtime. `internalCode: "BRICK_RUNTIME_ERROR"`, `payload.message` is the unwrapped `Error.message`.                                                                     | **Fix the brick payload** (re-soft-save). Distinct from 5xx — do not retry as-is. Logs persisted in the test-run log scope; fetch via `GET /products/{id}/execution-logs?onlyTestRuns=true` for the deeper trace. |
| 5xx     | Platform error.                                                                                                                                                                                | Surface to user; not your bug.                                                                                                                                                                                |

## Hard-save response codes

| Code    | Meaning                                                                                                                                                                                                                                           | What to do                                                                                                                                                                        |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 200     | Saved. Response: `{ saved, entityType, testCasesCreated, testCasesDeleted, newTestCaseIds, entity }`.                                                                                                                                             | **Print `newTestCaseIds` to the user inline.** All subsequent `/test-cases/run` and `/test-cases/{id}` calls must use these — the IDs you sent in `keepTestCaseIds` are archived. |
| 400     | Invalid body or stale session.                                                                                                                                                                                                                    | Soft-save again.                                                                                                                                                                  |
| **409** | `internalCode: "CONFLICT_RETRY"` — concurrent writer landed at the requested `validFrom` (or session is otherwise stale). The auto-bump on soft-save means this should rarely fire; if it does, another agent or operator just shipped a version. | Re-fetch latest, re-soft-save, retry hard-save. Do not paper over.                                                                                                                |

## Brick payload validation (server-side TypeScript)

`POST /v5/product-bricks` and `POST /v5/soft-save/product-bricks` run your `payload` through a real TypeScript compile against the runtime types bundle before persisting. The validator wraps your payload as:

```ts
const __brick: <FnType> = (
  <YOUR PAYLOAD>
);
```

Where `<FnType>` is one of `ContextFunction` / `FeasibilityFunction` / `PricingFunction` / `ScheduleFunction`.

Three foot-guns are short-circuited with one-line plain-English hints (HTTP 400, `internalCode: "BRICK_PAYLOAD_INVALID"`):

| Foot-gun                                                   | Hint you'll get back                                                                                                                                                             |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Payload ends with `;`                                      | "A trailing `;` becomes a parse error inside the wrapper. Remove the final `;`."                                                                                                 |
| Payload starts with `const`/`let`/`var`                    | "Brick payload must be a single TypeScript expression, not a statement. Inline the function as an arrow expression: `(async (utils, input, data) => { … }) satisfies <FnType>`." |
| TS implicit-any errors with no `satisfies <FnType>` clause | "Append `satisfies <FnType>` so the function type attaches directly."                                                                                                            |

For other compile errors you get an array of `details: [{ line, column, message }]` mapped back to your payload's coordinates.

Limits:

| Code                      | Meaning                                                                                 |
| ------------------------- | --------------------------------------------------------------------------------------- |
| `BRICK_PAYLOAD_TOO_LARGE` | Payload exceeds 200 KB.                                                                 |
| `BRICK_PAYLOAD_TIMEOUT`   | TS validation took longer than 3 s — usually a pathological generic / conditional type. |

This validator replaces the old "soft-save succeeds, calculate runs the bad TS, you read the execution logs" loop. A single REST 400 with structured details now does the job.

## POST /products/{id}/test-cases response

The 200 response now includes a non-blocking `validationWarnings: DraftSnapshotValidationWarning[]` array — per-field validation issues against the `TransportForProducts` shape. **Empty array** means the snapshot would validate cleanly at `/test-cases/run` time. **Non-empty** means the snapshot is structurally accepted but underspecified — patch the missing fields before running, or the run will fail with `status: "error"` and you'll have to debug after the fact.

A wrapped envelope with `transport: null` or a bare TransportForProducts (no `{ transport, shapeId }` wrapper) still **400s** — `validationWarnings[]` only fires for an otherwise-acceptable but underspecified `transport`.

## Soft-save → hard-save: the canonical edit flow

This is the only API-key path for mutating an existing product. Read it once, internalize it.

### `validFrom` is optional and server-auto-bumped

Both `EditProductRequest` and `EditProductBrickRequest` accept `validFrom` as **optional**. When omitted (recommended) or set to a stale value (e.g. an epoch already taken by an existing version), the server resolves it to `max(now, latest.validFrom + 1)` so the new version always lands cleanly after the existing one.

> **Recommendation: omit `validFrom`.** The only reason to pass an explicit value is to schedule a future-effective version — e.g. "this new pricing kicks in next Monday at 00:00 Europe/Berlin". For now-or-immediately-after edits, leaving the field out gives you the cleanest semantics: no manual epoch math, no clock-skew hazards, no version-chain pre-query.

If you do pass an explicit future `validFrom`, you opt out of auto-bump for that value — the server uses your value verbatim and you own the responsibility of avoiding collisions with existing or future-dated versions of the same entity. (Read the brick's current versions with `GET /v5/product-bricks/{brickId}/{validAt}` to check the version chain in that case.)

### 1. Soft-save brick(s) you've changed

The brick `payload` is **a string**, not a function. The TypeScript source of the brick is JSON-stringified into the request — every internal quote, newline, and backslash must be escaped to be valid JSON.

> **Author the brick in a separate `.ts` file**, then build the request body with `jq -Rs .` over the file (or `JSON.stringify({ payload: fs.readFileSync(...), ... })`). Hand-escaping a multi-page function inside a JSON string in your editor is how you spend an afternoon chasing parse errors.

The minimal request shape is `{ productBrickId, request: EditProductBrickRequest }`. `EditProductBrickRequest` is a partial pick of `ProductBrickSchema` over `{ payload, status, validFrom, dataPools, description, name }`. Real-shape example for a pricing brick "Express Grundpreisberechnung":

```jsonc
{
  "productBrickId": "75248155-d1c0-4e23-aa9e-b6d692196b48",
  "request": {
    // validFrom omitted — server resolves to max(now, latest.validFrom + 1)
    "name": "Express Grundpreisberechnung",
    "description": "Diese Funktion ist speziell dafür konzipiert, den Grundpreis für Transportdienstleistungen zu kalkulieren. Sie liest die unterstützten Länder aus dem Datapool, leitet daraus den Kilometerpreis je Fahrzeugklasse ab und multipliziert mit der Routenlänge.",
    "status": "active",
    "dataPools": [
      "e4b635d3-4b62-4866-a0fe-386b77c21037",
      "9f73b363-2da2-4dbe-bf3b-898a1019cfd4",
      "8dfb46f2-fa6b-4f29-ad60-ac79b9ed639d",
    ],
    "payload": "(async (utils, input, data, context) => {\n  /* …full brick TypeScript source goes here, JSON-string-escaped… */\n  return [{ type: \"base\", subtype: \"base\", name: \"Grundpreis\", amount: basePriceAmount, count: 1, vatPercentage: 19 }];\n}) satisfies PricingFunction;",
  },
}
```

Notes on the shape:

- `payload` is the brick's TypeScript source, **as a JSON string**. Every `"` inside the function body is escaped as `\"`, every newline as `\n`. The runtime evaluates this string. **The server validates it before persistence** — see § "Brick payload validation" above. A trailing `;` or top-level `const` returns a 400 hint instantly; you never get the chance to hard-save a bad payload.
- `dataPools` is the **deprecated** ID-based linking — but it's still required at runtime. The brick reads DataPool sheets via `data.<datapoolName>` (the binding is keyed by `dataPool.name`, not `id`), so make sure each ID in this array corresponds to a DataPool whose `name` matches what your brick code dereferences.
- `description` doubles as the brick library's knowledge base — multi-sentence prose in the tenant's working language.
- `name` minimum length is 3 chars (Zod constraint on `ProductBrickSchema`). Same for `description`.

Response includes a `sessionToken` (10-min TTL) and a test summary.

### 2. Soft-save the product

If you only changed a brick that the product already references, you can skip product soft-save and hard-save the brick directly. If you're swapping bricks, adding bricks, or editing product metadata, soft-save the product. The body is `{ productId, request: EditProductRequest }`. `EditProductRequest` is the full `ProductSchema` (omitting `id`, `tenantId`, `createdAt`, `source`) made partial — `validFrom` optional with the same auto-bump semantics.

Real-shape example for an "Express (Webshop)" sales product — IDs are placeholders:

```jsonc
{
  "productId": "8cd2cfaf-dc45-46a4-8401-078ac98232d9",
  "request": {
    // validFrom omitted — server auto-bumps
    "type": "sales",
    "status": "active",
    "isRequestable": true,
    "name": {
      "de": "Express (Webshop)",
      "en": "Express (Legacy)",
    },
    "description": {
      "de": "Für eilige Termintransporte",
      "en": "For urgent transports on time",
    },
    "tooltipInfo": [
      {
        "de": "Sie geben die Abholzeit vor und gemäß der gewünschten Strecke wird Ihnen der schnellstmögliche Zustelltermin vorgeschlagen.",
        "en": "",
      },
    ],
    "bulletPoints": [
      {
        "icon": "􀐫",
        "text": { "de": "Taggleiche Abholung möglich", "en": "" },
      },
      { "icon": "􀉉", "text": { "de": "Sofort-Zustellung", "en": "" } },
      { "icon": "􀋓", "text": { "de": "Inkl. Sendungsverfolgung", "en": "" } },
      {
        "icon": "􀋂",
        "text": { "de": "Premium Fixtermin-Zustellung", "en": "" },
      },
    ],
    "requestCTAConfig": {
      "title": { "de": "Sonderpreis!", "en": "Special price!" },
      "info": { "de": "", "en": "" },
      "text": {
        "de": "Erstellen Sie jetzt eine Anfrage. Wir prüfen Ihre Eingaben und melden uns direkt mit einem Angebot bei Ihnen!",
        "en": "Create a request now. We will check your details and get back to you directly with an offer!",
      },
    },
    "otherOfferSelectedText": {
      "de": "Sofortige Abholung und direkte Zustellung gewünscht?",
      "en": "Want immediate pick-up and direct delivery?",
    },
    "operatingHours": {
      "from": { "hour": 0, "minute": 0, "second": 0, "millisecond": 0 },
      "to": { "hour": 23, "minute": 59, "second": 59, "millisecond": 0 },
    },
    "disabledWeekdays": [0],
    "productBricks": [
      "7d10e309-c211-4699-81e8-247dfb2c21c3",
      "b6cd90db-d14e-4875-8a21-b04a46e9cda3",
      "fcbec991-d76a-4a99-ba7a-841df0d734b6",
      "98103db7-c957-413f-ba11-25a10a9d526c",
      "55d3026a-a2f6-41bf-945d-6d99a2a60e0a",
      "21801da1-94f0-4194-9615-aa0ae5f6d1fb",
      "6db12935-8940-4350-bf42-fb42b450e9c9",
    ],
    "shipperFilter": null,
  },
}
```

Notes on the shape:

- `tooltipInfo` is **an array of `Localization`**, not a single object. Most production products have exactly one entry; the array form lets you stack multiple tooltip paragraphs.
- `bulletPoints[].icon` accepts either a Mantine icon name (e.g. `"Clock"`) **or** an SF Symbols glyph (e.g. `"􀐫"`).
- `disabledWeekdays` uses Sun=0 … Sat=6.
- `operatingHours` defaults to 24/7. Set narrower bounds only when the spec calls for it.
- `shipperFilter` is `null` (not `undefined`) when no audience filter applies. The actual field name is `shipperFilter` / `carrierFilter` — there is no `audienceFilter` on `Product`.
- `productBricks` is the ordered array of brick IDs the product runs. Order matters: context first, then feasibility, then pricing, then scheduling.

The response shape:

```ts
{
  sessionToken: string,
  summary: { totalProducts, totalTests, passed, failed, errored },
  products: [
    {
      productId: string,
      productName: Localization,
      testCaseResults: TestCaseResult[]   // pass/fail per existing test case
    }
  ],
  hasExecutionErrors?: boolean,
  deltaShift?: { /* version-shift metadata */ }
}
```

**Stop and inspect the test results.** Soft-save runs all existing test cases for affected products. Failures here mean your edit broke regression coverage — fix the brick, soft-save again, repeat. Don't proceed to hard-save with red tests unless the user explicitly accepts the change as the new ground truth (in which case use the keep+hard-save flow — see `testing-sop.md` § "Pattern: intentional ground-truth change").

### 3. Hard-save

```bash
curl -X POST "https://api.staging.orbit.do/v5/hard-save/products" \
  -H "X-API-KEY: $KEY" -H "Content-Type: application/json" \
  -d '{
    "sessionToken": "<from step 2>",
    "keepTestCaseIds": ["tc-id-1", "tc-id-2"],
    "excludedAssertions": {}
  }'
```

`keepTestCaseIds` lists test cases to retain in the new cohort. `excludedAssertions` is a `{ testCaseId: string[] }` map of assertion paths to drop.

Hard-save **does not run tests**. It commits the pending payload, archives the previous test cohort with a non-zero `cohortTimestamp`, creates the new cohort with the soft-save's computed outputs as ground truth (for kept test cases), and consumes the `sessionToken` (single-use).

The response shape:

```ts
{
  saved: true,
  entityType: "product" | "productBrick" | "dataPool",
  testCasesCreated: number,   // count of new cohort rows minted
  testCasesDeleted: number,   // count of previous-cohort rows that were NOT kept
  newTestCaseIds: string[],   // FRESH ids — use these for any subsequent /test-cases/* call
  entity: { …the just-persisted entity, including its server-resolved validFrom… },
}
```

**The `keepTestCaseIds` you sent are now archived.** Their `cohortTimestamp` was bumped to `entity.validFrom` (so they're auditable historical records, but `/test-cases/run` and `/test-cases/{id}` won't see them). The fresh ids in `newTestCaseIds` are the live cohort going forward. Print them inline so the user has them in their transcript.

The session expires in 10 minutes. If you wait too long, you'll get an "expired session" error — re-soft-save and re-hard-save.

### Phantom future-validFrom (mostly historical)

The old skill warned about phantom future-validFrom rows that the cohort archival flow could lay down — they could swallow your edit silently when calculate / test-run resolved versions by `validFrom ≤ simulatedAt`. The auto-bump on soft-save fixes the underlying race for steady-state edits: the server picks `max(now, latest.validFrom + 1)` so your new version always lands strictly after every existing one. **You no longer need to pre-query the version chain for the common case.**

If you opt out by passing an explicit future `validFrom`, the old rule re-applies: read the brick's current versions with `GET /v5/product-bricks/{brickId}/{validAt}`, take the maximum `validFrom`, and ensure your value is strictly greater. Otherwise calculate or test-runs against simulated future dates may resolve to a phantom older payload.

## TransportForProducts payload — common 400 / 412 traps

The `transport` body of `/products/calculate` (and the `transport` field of `POST /drafts`) parses through `TransportForProductsSchema`. The schema is huge and a few of its fields trap agents constructing synthetic transports from scratch.

| Trap                                                   | Symptom                                                                                     | Fix                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `address.latitude` / `address.longitude` set to `null` | 400, "Expected number, received null"                                                       | Field is `FilledNumberOrUndefined` (NOT nullable). Pass a real number, or omit the key.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `address.zipCode` confused with `postalCode`           | Brick reads `s.address.postalCode` and gets undefined                                       | The address field is **`zipCode`**, not `postalCode`. The geocoded sub-object DOES use `postalCode` (`geocoded.address.postalCode`).                                                                                                                                                                                                                                                                                                                                                                            |
| `dangerousGood.packagingGroup: ""`                     | 400, "Invalid enum value. Expected '-' \| 'I' \| 'II' \| 'III'"                             | Use `"-"` as the no-DG sentinel.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Loads using `pickupStop` / `dropoffStop` keys          | 400 or silent ignore at parse time                                                          | The transport submitted to calculate uses `pickupStopIndex` / `dropoffStopIndex` (TransportMultiStopLoad). Bricks read `pickupStop` / `dropoffStop` because `getLoadsFromTransport` renames them. Construct transport with `*StopIndex`; read in bricks with the no-suffix variants.                                                                                                                                                                                                                            |
| Single-stop shape, `shipments[0]` missing `extras: []` | 412 from `/drafts`, "TransportForProductsSchema parse failed: shipments[0].extras Required" | When the gating `TransportShape` is `mode: "single-stop"`, the platform reads pickup/dropoff/loads from `shipments[0]` — `multiStopData.stops[]` is ignored. The `TransportForProductsShipmentSchema` requires `extras` to be a present array; forgetting it is the #1 412. **Fix: pass `mode: "single-stop"` to `buildTransport()`** — the helper now auto-wraps `shipments[0]` (with `extras: []`) for you. Or call `singleStopShipment({ pickup, dropoff, loads })` and assign it via `overrides.shipments`. |

**Use the bundled helpers.** The skill ships a first-class library at `scripts/calculate-helpers.mjs` that exports `stop()`, `load()`, `singleStopShipment()`, `buildTransport()`, `post()`, and `summarize()`. Each helper encodes every required `TransportForProductsSchema` field correctly — the five traps above are pre-handled, and the boilerplate (`order`, `shipments`, `sharedShipment`, `tour`, `discoveredFields`, `confirmedSections`, `features`, `productsMode`, `smartInsights`, `properties`) is filled in for you. **For single-stop shapes pass `mode: "single-stop"` to `buildTransport()`** so it auto-wraps `shipments[0]` correctly.

```js
import {
  stop,
  load,
  buildTransport,
  post,
  summarize,
} from "./scripts/calculate-helpers.mjs";

const transport = buildTransport({
  pickup: stop({
    companyName: "Example Pickup",
    street: "Pariser Platz",
    houseNumber: "1",
    zipCode: "10117",
    city: "Berlin",
    lat: 52.5163,
    lng: 13.3777,
    day: "2026-05-11",
  }),
  dropoff: stop({
    companyName: "Example Dropoff",
    street: "Alexanderplatz",
    houseNumber: "1",
    zipCode: "10178",
    city: "Berlin",
    lat: 52.5213,
    lng: 13.4133,
    day: "2026-05-11",
    fromTime: "14:00",
    toTime: "16:00",
  }),
  loads: [load({ id: "load-1", weightKg: 5 })],
});

// As the transport field of POST /drafts (use this for /execute):
const draft = await post(
  `https://api.${stage}.orbit.do/v5/drafts`,
  { type: "manual", transport },
  { apiKey }
);

// As body for POST /products/{id}/execute:
const result = await post(
  `https://api.${stage}.orbit.do/v5/products/${productId}/execute`,
  { transportDraftId: draft.id },
  { apiKey }
);

// As body for POST /products/calculate (snapshot mode):
const calc = await post(
  `https://api.${stage}.orbit.do/v5/products/calculate`,
  {
    transportShapeId,
    productIds: [productId],
    transport,
    allowUnavailable: true,
  },
  { apiKey }
);

// As draftSnapshot.transport for POST /products/{id}/test-cases:
const tc = await post(
  `https://api.${stage}.orbit.do/v5/products/${productId}/test-cases`,
  {
    name: "happy",
    simulatedAt: 1746086400,
    draftSnapshot: { shapeId: transportShapeId, transport },
  },
  { apiKey }
);
```

The same `buildTransport()` output works as the `transport` body for **all four** sites. Reach for `import`s before hand-rolling.

Other things that trip up first-time submissions:

- `multiStopData.stops[]` is the right place for stops in the `multi-stop` shape mode. `shipments[]` can be empty for that mode. The `getStopsFromTransport(transport, shape)` helper picks the right path based on `shape.configuration.mode`.
- `tour.extras: []`, `sharedShipment.extras: []`, `multiStopData.loads: []` all need to be **arrays** (not omitted/null). Empty array is fine.
- `properties: { shipmentsCreator: {}, tourBar: {} }` is required even when empty.
- `confirmedSections: {}`, `discoveredFields: {}`, `features: {}` are records and can be empty.
- Country codes inside `customer` (and similar address sub-objects) MUST be ISO-3166 alpha-3 (`"DEU"`, not `"DE"`).

## Calculate

Snapshot tool. Use it before promoting cases to the test framework when you want a "what does live currently produce?" baseline.

**Important: `/products/calculate` only sees last-hard-saved versions.** There is no `sessionToken` parameter. To preview pending edits, use `/execute` against a draft (which reads soft-save state) or read the soft-save response's `summary` + `products[].testCaseResults`.

**Version resolution is wall-clock-based.** Calculate picks the brick version with the largest `validFrom ≤ Date.now()`. Body fields like `simulatedAt` are silently ignored (the schema has no such field). To preview a future-validFrom edit's behavior, run a `ProductTestCase` with `simulatedAt` set to the target time via `/products/{id}/test-cases/run` — the test runner honors `simulatedAt` for both version resolution and brick-internal `Date.now()`/`DateTime.now()` freezing.

**Crashed-brick detection:** if calculate returns an offer with `type: "unavailable"` and NO `feasibility`/`brickMessages`/`lineItems` fields, the bricks crashed inside the runner. Two faster paths to the actual error: (a) `POST /products/{id}/execute` against a draft surfaces 422 with `internalCode: "BRICK_RUNTIME_ERROR"` and the unwrapped message; (b) create a ProductTestCase and call `/test-cases/run` — the response includes inline `errorMessage` and `logs[]`.

```bash
curl -X POST "https://api.staging.orbit.do/v5/products/calculate" \
  -H "X-API-KEY: $KEY" -H "Content-Type: application/json" \
  -d '{
    "transportShapeId": "shape-uuid",
    "productIds": ["product-uuid"],
    "transport": { /* transport draft */ },
    "voucherCode": "OPTIONAL",
    "allowUnavailable": false
  }'
```

Response:

```ts
{
  transportShapeId: string,
  calculatedAt: number,
  offers: Offer[]   // one per (product, version) — feasibility, lineItems, schedule, brickMessages
}
```

If `productIds` is omitted, calculate runs all products listed in the shape's `products.{sales,purchasing}.ids`. For sanity-checks of a single product, always pass `productIds`.

## DataPool create / edit body shape

DataPools have REST for both first-version create and subsequent edits: `POST /v5/soft-save/data-pools` and `POST /v5/hard-save/data-pools`. Same session-token model as bricks. Body for soft-save: `{ name, request: EditDataPoolRequest }`. The shape of the entity matters here because brick `payload` code reads `data.<dataPool.name>["<sheetName>"]` at runtime — get the `name` and sheet structure right or every brick that uses it errors.

`DataPoolSchema` requires `name`, `description`, `meiliSearchPrimaryKey` (each min 3 chars), a `payload` of `Record<sheetName, Sheet>` where `Sheet = string[][]`, plus `status` and `validFrom` (optional, server auto-bumps). Real-shape example for a `miscData` DataPool — single sheet `"data"`, row-keyed multi-table layout operators stuff into one sheet:

```jsonc
{
  "name": "miscData",
  "request": {
    "name": "miscData",
    "description": "Collection of lists for miscellaneous reasons, including minimum prices, loading times, fuel floater, duration multipliers — keyed by row label (column 0).",
    "meiliSearchPrimaryKey": "miscData",
    "status": "active",
    "payload": {
      "data": [
        ["Fuel Floater", "33.04", "", "", "", "", "", ""],
        ["Minimum Prices", "17000", "19000", "42000", "50000", "", "", ""],
        ["Duration Multipliers", "0.9", "0.9", "1.13", "1.28", "", "", ""],
        ["Loading Times", "1800", "1800", "3600", "3600", "", "", ""],
        ["", "", "", "", "", "", "", ""],
      ],
    },
  },
}
```

Notes on the shape:

- **Every cell is a string at storage time.** `Sheet` is `string[][]` — there are no numbers, booleans, or nulls. `"33.04"` not `33.04`. Use `getSheetColumns(..., { parser: parseFloat })` or similar on the read side to cast.
- `payload` is keyed by sheet name; multi-sheet workbooks are common. Bricks reach in with `data.<dataPoolName>["<sheetName>"]`.
- The brick→DataPool binding is keyed by the DataPool's **`name`**, not its `id` or `meiliSearchPrimaryKey`. Renaming the DataPool breaks every brick that references the old name.
- Sheets are zero-padded with empty rows/columns to a fixed shape. Always pass an explicit `endRow` / `endColumn` to `getSheetColumns` / `getSheetRows`.

## ProductTestCase create body shape

`POST /products/{productId}/test-cases` creates a single test case for a product. Body matches `ProductTestCaseSchema` — `name`, `simulatedAt` (epoch seconds — the runner freezes `Date.now()` / `DateTime.now()` and brick version resolution to this value), a `draftSnapshot.transport` payload that is byte-identical to a `/products/calculate` `transport` body, and an `expectedOutput` of `{ lineItems, feasibility }` (schedule intentionally not asserted today).

```jsonc
{
  "id": "tc-express-berlin-hamburg",
  "name": "Berlin → Hamburg, 1 box, 5 kg, weekday 09:00",
  "simulatedAt": 1746086400,
  "draftSnapshot": {
    "shapeId": "<shapeId>",
    "transport": {
      // …byte-identical to a /products/calculate transport body — use buildTransport()…
    },
  },
  "expectedOutput": {
    "feasibility": { "isFeasible": true },
    "lineItems": [
      {
        "type": "base",
        "subtype": "base",
        "name": "Grundpreis",
        "amount": 24500,
        "count": 1,
        "vatPercentage": 19,
      },
    ],
  },
}
```

Notes on the shape:

- `simulatedAt` is **epoch seconds**. It governs (a) which brick version is used for resolution, (b) the value `Date.now()` returns inside brick code, (c) the value `DateTime.now({ zone: "Europe/Berlin" })` returns. Use it to write tests that pin to a specific business day.
- `draftSnapshot.transport` follows the same `TransportForProductsSchema` shape — the four 400 traps in the table above all apply here too.
- `expectedOutput.feasibility` and `expectedOutput.lineItems` are partials — the runner only asserts on the keys you provide. Leave `schedule` off.
- Response includes a non-blocking `validationWarnings: DraftSnapshotValidationWarning[]`. Empty = run-time-clean. Non-empty = patch the snapshot before running. See § "POST /products/{id}/test-cases response" above.

## Run product test cases

```bash
curl -X POST "https://api.staging.orbit.do/v5/products/{productId}/test-cases/run" \
  -H "X-API-KEY: $KEY"
```

Response:

```ts
{
  testCaseResults: [
    {
      status: "pass" | "fail" | "error",
      testCaseId: string,
      testCaseName: string,
      simulatedAt: number,
      productId: string,
      productName: Localization,
      diffs: [{ path: string, expected: unknown, actual: unknown }],
      computedOutput?: { lineItems?, feasibility?, schedule? },
      expectedOutput?: { lineItems?, feasibility?, schedule? },
      logs: [{ timestamp, level, message }],
      errorMessage?: string,
      errorDetails?: [{ path: string[], message: string }],
    }
  ]
}
```

`status: "pass"` ⇔ `diffs.length === 0`. `"error"` means an exception in brick code (read `errorMessage`, `errorDetails`, and `logs`).

**Reach for `errorDetails[]` first** when present — it's the structured per-field envelope (mirrors the `BRICK_PAYLOAD_INVALID` envelope on `POST /product-bricks`). Falling back to substring-searching `errorMessage` / `logs[].message` only when `errorDetails` is absent or empty.

**Scheduling-brick crashes are no longer silently swallowed.** `/test-cases/run` runs scheduling bricks (previously skipped under `isTestRun`). A scheduling brick that throws now surfaces as `status: "error"` with the unwrapped throw — same for `POST /products/{id}/execute` and `POST /product-bricks/{brickId}/execute`. Generally a bug-find, not noise; surface clearly when reporting test results.

## Asking for the API key

When you need a key the user hasn't provided yet, ask the user for it. Always confirm the stage and tenant before any mutating call.

## Endpoints that don't exist (yet)

- **No REST `Shop.offeredProducts` edit** — Orbit Hub gating still goes through Orbit MissionControl: Settings → Shop → Offered Products.
- **No REST `Product.deleteVersion`** — soft-delete by versioning forward to `status: "inactive"`, or hand off to Orbit MissionControl for `operators.products.deleteVersion`.
- **No REST `vouchers.{create,edit}`** — operator-JWT or Orbit MissionControl.
- **No REST `shape.bookableExtras` edit** — operator-JWT or Orbit MissionControl.
- **No REST list endpoint for products** — there is no public list-all endpoint; fetch product versions individually by id via `GET /v5/products/{id}/{validAt}`.
- **No REST endpoint for free-form TransportShape mutation** — only `PATCH /v5/transportshapes/{id}/products` for product gating. Anything else (shape `mode`, `outputs`, `form`, `features`) still needs Orbit MissionControl.

When you discover an endpoint that should exist but doesn't, surface that to the user as a "consider building this external API" note in the final summary.
