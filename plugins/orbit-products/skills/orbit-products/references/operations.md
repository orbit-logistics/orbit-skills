# Operations

Operational reference for the parts of product setup that aren't authoring code or persisting payloads — the few remaining Orbit MissionControl handoffs, brick logs in production, and cleanup discipline. Read when you hit something REST can't do, when a brick is misbehaving in production, or after a round of testing on the demo tenant.

## What REST now covers

**Create Product, Create Brick, Add product to TransportShape** are all API-key REST now. See `references/rest-endpoints.md` § "What's new" for the full list of endpoints. The handoffs that still require the Orbit MissionControl UI are listed in § "Remaining MissionControl-only handoffs" below.

The paste-ready rule below still applies for the rare handoffs that survive (Hub gating via `Shop.offeredProducts`, voucher catalogue, free-form TransportShape edit).

## Paste-ready rule for the rare manual paste

Every handoff that still involves pasting content **must** make the exact value easy to paste before announcing the handoff — copy it to the clipboard if you can, otherwise present it clearly in a fenced block. Chat-copy is unreliable for multi-line code (partial selection, smart-quote substitution), so hand over the exact content, unedited:

```text
<the exact content to paste>
```

Then say: "Here's **X** ready to paste. Paste it into [field name] in [UI path], save, and tell me 'ready' so I can load the next one." For sequential pastes (e.g. multiple shop edits in a row), hand over one at a time, await confirmation, then the next. Never batch.

## Remaining MissionControl-only handoffs

Only three mutations still need an Orbit MissionControl handoff. The REST equivalents cover everything else.

### Activate a product in Hub (`Shop.offeredProducts`)

When: product is sales-typed and should appear in the customer-facing Orbit Hub storefront.

```text
1. Open Orbit MissionControl → Settings → Shop.
2. Open the "Offered Products" panel.
3. Toggle the product on.
4. Save.
```

This is the third Hub gating layer (after `Product.status: "active"` and `shape.configuration.products.sales.ids` — both of which the agent now controls via REST). The TransportShape that gates Hub visibility is conventionally `migrated-shop-shape-{tenantId}-{tenantId}` — default to checking that one when debugging Hub visibility.

### Create or edit Vouchers

```text
1. Orbit MissionControl → Settings → Vouchers (or wherever the tenant surfaces them).
2. Create with code, internal name, localized external name, validity window, discount type/value.
```

### Free-form TransportShape edit (anything beyond product gating)

`PATCH /v5/transportshapes/{id}/products` only mutates `shape.configuration.products.{sales|purchasing}.ids`. For other fields — `mode`, `outputs`, `form`, `features`, `bookableExtras` — fall back to Orbit MissionControl:

```text
1. Orbit MissionControl → Settings → Transport Shapes → [shape].
2. Use the relevant tab (General, Form, Features, Bookable Extras) and Save.
```

## REST-driven steps that used to be manual handoffs

For reference — these are steps that were historically done in the UI but are now REST. Use the API; don't ask the user to click.

### Create a new Product → `POST /v5/products`

```bash
curl -X POST "https://api.${STAGE}.orbit.do/v5/products" \
  -H "X-API-KEY: $KEY" -H "Content-Type: application/json" \
  -d @product-create.json
# Returns { id, validFrom }
```

The minimal body is `{ name, description, type, status, productBricks, bulletPoints, isRequestable }` — see `references/rest-endpoints.md` § Routing table.

### Create a new ProductBrick → `POST /v5/product-bricks`

```bash
curl -X POST "https://api.${STAGE}.orbit.do/v5/product-bricks" \
  -H "X-API-KEY: $KEY" -H "Content-Type: application/json" \
  -d '{"type":"context","name":"…","description":"…","payload":""}'
# Returns { id, validFrom }
```

`type` is permanent. Empty payload accepted at create-time; fill via `POST /v5/soft-save/product-bricks` afterwards.

### Add a product to a TransportShape → `PATCH /v5/transportshapes/{id}/products`

```bash
curl -X PATCH "https://api.${STAGE}.orbit.do/v5/transportshapes/$SHAPE/products" \
  -H "X-API-KEY: $KEY" -H "Content-Type: application/json" \
  -d '{"add":["'"$PROD"'"],"target":"sales"}'
```

Body: `{ add?: string[], remove?: string[], target: "sales" | "purchasing" }`. At least one of `add`/`remove` must be a non-empty array. Add-IDs are validated against the tenant; remove-IDs aren't (idempotent / retry-safe). Concurrency is naive read-modify-write — if two agents PATCH the same shape simultaneously, the second write wins. When batching multiple shapes, sequential is safer.

### TransportShape `outputs` — single-stop vs multi-stop

`shape.configuration.outputs` is an array enumerating which entities the booking flow materializes. Three patterns in production:

- `["order", "shipment"]` — single-stop product (Express, B2C, point-to-point).
- `["order", "shipment", "tour"]` — single-stop **with** a tour wrapper, or multi-stop. Multi-stop shapes **must** include `"tour"`. Without it, the multi-stop draft serializes order + shipments but the tour entity is silently dropped, which breaks `tour.extras`, vehicle assignment, and any downstream tour-keyed automation.
- `["order"]` / `["shipment"]` — uncommon; only when the tenant explicitly wants to suppress one of the two default outputs.

Rule of thumb: if `shape.configuration.mode === "multi-stop"`, the shape's `outputs` array **must** contain `"tour"`. The full field-by-field reference for `configuration` lives in `references/product-anatomy.md` § TransportShape. **Editing `outputs` still needs Orbit MissionControl** — `PATCH /v5/transportshapes/{id}/products` only mutates `products`.

**The `migrated-shop-shape-{tenantId}-{tenantId}` convention.** Tenants that use the public Orbit Hub have a TransportShape with id literally `migrated-shop-shape-{tenantId}-{tenantId}` (e.g. `migrated-shop-shape-example-example` for a tenant whose id is `example`). It was created by an automated migration and is **leave-alone surface** — don't rename it, don't restructure its `form`/`features`/`outputs`, don't mass-edit it. The one thing that's safe (and routine) is adding/removing product IDs in `configuration.products.sales.ids` to gate Hub visibility — which `PATCH /v5/transportshapes/{id}/products` does cleanly. Anything beyond that needs a deliberate tenant decision.

### Manage Bookable Extras (still Orbit MissionControl)

When: enabling Liftgate / Cancellation / WaitingTime / etc. for a TransportShape.

```text
1. Orbit MissionControl → Settings → Transport Shapes → [shape] → Bookable Extras.
2. Toggle the extras on. Set per-extra pricing where required.
3. Save.
```

**The `migrated-shop-shape-{tenantId}-{tenantId}` convention.** Tenants that use the public Orbit Hub have a TransportShape with id literally `migrated-shop-shape-{tenantId}-{tenantId}` (e.g. `migrated-shop-shape-example-example` for a tenant whose id is `example`). It was created by an automated migration and is **leave-alone surface** — don't rename it, don't restructure its `form`/`features`/`outputs`, don't mass-edit it. The one thing that's safe (and routine) is adding/removing product IDs in `configuration.products.sales.ids` to gate Hub visibility. Anything beyond that needs a deliberate tenant decision, not a skill-driven edit.

### TransportShape `outputs` — single-stop vs multi-stop

`shape.configuration.outputs` is an array enumerating which entities the booking flow materializes. Three patterns in production:

- `["order", "shipment"]` — single-stop product (Express, B2C, point-to-point).
- `["order", "shipment", "tour"]` — single-stop **with** a tour wrapper, or multi-stop. Multi-stop shapes **must** include `"tour"`. Without it, the multi-stop draft serializes order + shipments but the tour entity is silently dropped, which breaks `tour.extras`, vehicle assignment, and any downstream tour-keyed automation.
- `["order"]` / `["shipment"]` — uncommon; only when the tenant explicitly wants to suppress one of the two default outputs.

Rule of thumb: if `shape.configuration.mode === "multi-stop"`, the shape's `outputs` array **must** contain `"tour"`. The full field-by-field reference for `configuration` lives in `references/product-anatomy.md` § TransportShape.

### Activate a product in Hub

When: product is sales-typed and should appear in the customer-facing Orbit Hub storefront.

```text
1. Open Orbit MissionControl → Settings → Shop.
2. Open the "Offered Products" panel.
3. Toggle the product on.
4. Save.
```

### Create or edit Vouchers

```text
1. Orbit MissionControl → Settings → Vouchers (or wherever the tenant surfaces them).
2. Create with code, internal name, localized external name, validity window, discount type/value.
```

### Manage Bookable Extras

When: enabling Liftgate / Cancellation / WaitingTime / etc. for a TransportShape.

```text
1. Orbit MissionControl → Settings → Transport Shapes → [shape] → Bookable Extras.
2. Toggle the extras on. Set per-extra pricing where required.
3. Save.
```

## Debugging brick crashes

When a brick crashes, the symptom at `/products/calculate` is silent: an offer with `type: "unavailable"` and NO `feasibility`/`brickMessages`/`lineItems` fields. This looks identical to "shape gating denied this product" — the crash is invisible at the calculate API surface.

**Three access paths to the actual error, in order of preference:**

### 1. `/test-cases/run` inline logs — the fastest dev loop (preferred)

Once a product has at least one `ProductTestCase`, `POST /products/{productId}/test-cases/run` returns `testCaseResults[].errorMessage` and `testCaseResults[].logs[]` inline in the JSON response. Logs include:

- All `console.log/info/error` calls from the calculator's outer process (e.g., the schema-validation error messages: `"FEASIBILITY: Feasibility brick returned invalid result. Brick ID: …. Issues: …"`).
- The full context-brick output stringified (so you can see exactly what `result` contains and trace where downstream bricks are reading wrong fields).

This is the tightest debugging loop available without leaving the API. If you don't have a test case yet, create one with the synthetic transport from `/products/calculate` (a one-liner), call run, read the inline log, fix the brick, soft+hard-save, repeat. Do this **before** reaching for the raw execution logs.

### 2. `GET /v5/products/{id}/execution-logs` — REST equivalent of the Orbit MissionControl Debug pane

For brick crashes that came through `POST /v5/products/{id}/execute` or `POST /v5/product-bricks/{id}/execute` (both produce test-run-scope logs), use:

```bash
# One-call: resolves the latest stream automatically
curl "https://api.${STAGE}.orbit.do/v5/products/${PRODUCT_ID}/execution-logs?onlyTestRuns=true" \
  -H "X-API-KEY: $KEY"

# For real production traffic (real shipment pricing): onlyTestRuns=false (or omit)
curl "https://api.${STAGE}.orbit.do/v5/products/${PRODUCT_ID}/execution-logs" -H "X-API-KEY: $KEY"
```

The Orbit MissionControl Product Debug pane is backed by the same log-stream selection as this endpoint. To target a specific stream, list streams via `GET /execution-log-streams` then pass `?streamName=…` to `/execution-logs`. The old path-param leg `…/execution-log-streams/{streamName}/events` is **deprecated** — it 404s whenever the stream name contains `/` (the common case), because the URL path is decoded before routing. Use `/execution-logs?streamName=` instead.

**Reminder of the hard rule:** `POST /v5/products/{id}/test-cases/run` does NOT write to either log stream. Test-case-run logs live ONLY inline in the response — `testCaseResults[].logs[]`, `errorMessage`, `errorDetails[]`. Don't reach for `/execution-logs` to debug a `/test-cases/run` failure. See `references/rest-endpoints.md` § "Three log scopes" for the canonical statement.

### 3. Production execution logs (when the brick crash didn't go through a test case OR test-run)

If the issue is on production calculate calls (not test runs), read the production-scope execution logs for the relevant environment: `GET /v5/products/{id}/execution-logs` with `onlyTestRuns=false` (or omitted) returns the production log stream for the brick runner.

### Pattern: brick test errored, what now?

When `productTestCases.run` returns a result with `status: "error"`:

1. Read `errorMessage` and the inline `logs[]` first — `runSingleTestCase` captures `console.log/info/error` from the outer process.
2. If the error is `"X brick returned invalid result"` (where X is context/feasibility/pricing), the Zod issue is in `logs[]`. Look for `"Issues: [{ ... }]"`.
3. If `errorMessage: "Product not found"`, the test case's `simulatedAt` is BEFORE the product's first hard-save `validFrom`. Bump `simulatedAt` forward.
4. If the error mentions a missing field on `context.foo`, the context brick changed shape. Check whether the feasibility/pricing brick is using optional chaining on every context access. (Common bug: `context.result?.foo` instead of `context.foo` — see `references/brick-authoring.md` § "The `context` parameter".)
5. If the error is `import is not defined` or `require is not defined`, someone added a top-level import to a brick payload — strip it and use `utils` instead.
6. If the error is "Pricing brick returned invalid line items", check the LineItem schema fields — `vatPercentage` (not `vat`), required `subtype`, `name` as plain string (not Localization). See `references/brick-authoring.md` § "LineItem schema".

## Brick execution logs in production

Same access paths as above (the Orbit MissionControl Debug pane, or the `/execution-logs` REST endpoint). Use these when the bug shows up on real production traffic, not just on test runs.

### Via Orbit MissionControl (preferred for operators)

```text
1. Orbit MissionControl → Settings → Products → [product] → Debug.
2. Pick a log stream from the log-streams table.
3. Click into the stream to see individual log entries.
```

Alternatively, on a specific brick: Settings → Product Bricks → [brick] → Debug.

### Via the `/execution-logs` REST endpoint (preferred for programmatic access)

If the Orbit MissionControl UI is unavailable, or you need to grep across many runs, read the production log stream over REST:

```bash
curl "https://api.${STAGE}.orbit.do/v5/products/${PRODUCT_ID}/execution-logs" -H "X-API-KEY: $KEY"
```

Reach for this when:

- A test errored with a stack trace and the Debug pane is slow/empty.
- You need to grep across many runs.
- The product is on production and the operator doesn't have UI access.

### Pattern: brick test errored, what now?

When `/products/{id}/test-cases/run` returns a result with `status: "error"`:

1. Read `errorMessage` and the inline `logs[]` first — the test runner captures `console.log` calls inline.
2. If that's not enough, open Orbit MissionControl → Product Debug → find the matching log stream by timestamp.
3. If the error mentions a missing field on `context.result`, the context brick changed shape. Check whether the feasibility/pricing brick is using optional chaining on every context access.
4. If the error is `import is not defined` or `require is not defined`, someone added a top-level import to a brick payload — strip it and use `utils` instead.

## Cleanup discipline (demo tenant)

The skill writes real entities to your demo tenant whenever you run an end-to-end flow. Without cleanup the tenant accumulates dozens of half-finished test products and stale ProductTestCases. Make this a habit.

### After each session, optional but recommended

For every product you created during the session, decide one of:

- **Keep** — useful demo, leave it. Tag the name so it's recognizable: `[demo-2026-05-XX] EU Standard Freight`.
- **Retire** — soft-save with `status: "inactive"`, hard-save. Hidden but auditable.
- **Delete** — operator-only, in Orbit MissionControl: Settings → Products → [product] → ⋮ → Delete version. Removes a single version; the product itself remains until all versions are gone.

For ProductTestCases: `DELETE /products/{productId}/test-cases/{testCaseId}` (REST, API-key works) for each one you don't want to keep. Cohort archives are immutable and don't need cleanup.

For ProductBricks: same pattern as products — soft-save inactive, or operator delete.

### After each end-to-end run

A full end-to-end run creates: 1 product, 4-5 bricks, 2-4 test cases, possibly 1 DataPool. After you've reviewed the results:

```bash
# 1. Retrieve a product/brick you created by id + validity time.
#    There is NO public list-all endpoint, so track the IDs you created during
#    the session rather than trying to query the tenant for them.
curl "https://api.${STAGE}.orbit.do/v5/products/$PID/$VALID_AT" -H "X-API-KEY: $KEY"
curl "https://api.${STAGE}.orbit.do/v5/product-bricks/$BRICK_ID/$VALID_AT" -H "X-API-KEY: $KEY"

# 2. For each test case, DELETE via REST
curl -X DELETE "https://api.${STAGE}.orbit.do/v5/products/$PID/test-cases/$TCID" -H "X-API-KEY: $KEY"

# 3. For products and bricks, retire (soft-save status: "inactive" + hard-save)
#    or have an operator delete the version in Orbit MissionControl.

# 4. Remove the product ID from any TransportShape it was added to
#    (PATCH /v5/transportshapes/{id}/products with a remove[] array).
```

Don't auto-delete production data. On a dedicated staging/demo tenant it's safe; everywhere else, confirm with the user.

## Common epoch recipes

`validFrom` is in epoch seconds, Europe/Berlin is the canonical timezone for Orbit, and DST kicks twice a year. Hand-calculating epochs by adding seconds to "now" is how you end up an hour off in March or October. Use these recipes — they're DST-safe and copy-pasteable.

```bash
# Now (epoch seconds) — works everywhere
date +%s

# Tomorrow 00:00 Europe/Berlin → epoch seconds
TZ=Europe/Berlin date -j -v+1d -v0H -v0M -v0S "+%s"     # macOS / BSD
TZ=Europe/Berlin date -d 'tomorrow 00:00:00' '+%s'      # GNU / Linux

# Specific date 00:00 Europe/Berlin → epoch seconds
TZ=Europe/Berlin date -j -f "%Y-%m-%d %H:%M:%S" "2026-05-03 00:00:00" "+%s"   # macOS
TZ=Europe/Berlin date -d "2026-05-03 00:00:00" "+%s"                          # GNU

# Sanity check: convert any epoch back to Berlin local time before sending
TZ=Europe/Berlin date -r 1777759200          # macOS
TZ=Europe/Berlin date -d @1777759200         # GNU
```

**Always sanity-check.** Convert your computed epoch back to Berlin local time before passing it to soft-save/hard-save. An epoch off by a few hours from what you expect almost always means you forgot the `TZ=Europe/Berlin` prefix or used `+1d` against a UTC base instead of a Berlin base. A `validFrom` in the wrong half-day silently mis-versions the cutover.

## Environment discipline

Always restate the environment before mutations on a non-demo tenant. The skill defaults to a staging/demo tenant; if the user says "do this on production for client X", repeat the environment and tenant back and ask once more before the first mutation. Production product changes affect real bookings — there's no soft-delete for an order that priced wrong.
