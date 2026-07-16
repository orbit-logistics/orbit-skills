# Testing SOP

The integrated product testing framework is the SOP for any product change. A product without test cases is unfinished. Read this when authoring tests, running them, or working through failures.

## Why this is the SOP

Bricks are TypeScript that runs on every transport request. A small typo in a feasibility check can flip a product from bookable to unbookable for thousands of customers. The testing framework gives you:

- **Frozen-in-time golden assertions** — `simulatedAt` pins the clock so a test that was green yesterday is still green tomorrow.
- **A regression net on every soft-save** — any change runs all existing test cases for affected products before you can hard-save.
- **A review flow** when you intentionally change behavior — promote computed output to ground truth without losing audit history.

Don't skip it. Even one well-chosen test case is the difference between confident change and Russian roulette.

## Acknowledgement: established tenants often have empty cohorts

Greenfield product work is the gold standard: ship a new product with **at least 3 ProductTestCases (1 happy + 1 boundary + 1 infeasibility)** signed off as the customer's acceptance contract. The SKILL.md's full-workflow Step 10 hard-gates on this, and that gate is correct for new products.

Production reality is messier. Established tenants frequently run with **zero** ProductTestCases — it is common to find a tenant carrying hundreds of product versions and not a single test case.

Don't read this as "the framework isn't valuable" — it is — but do read it as "many tenants have no test culture today, and the agent must not silently fabricate tests on their behalf to satisfy a gate." Inventing assertions for a tenant that has never agreed to them is worse than the empty cohort: the tenant ships against ground truth they didn't sign off on, and the next operator inherits a contract they didn't write.

The reframe:

- **Greenfield product** (new product, full workflow) — the ≥3-cohort gate is mandatory and the test ledger from the spec interview is the customer's contract. No change to the SOP.
- **EDIT mode on an existing product with an empty cohort** — see SKILL.md's EDIT-mode branch (steps E1–E7). At step **E5 (TEST-OFFER)** the agent **explicitly offers** to bootstrap a starter regression test for the change at hand and honours the user's answer. If the user declines, the edit ships with the empty cohort intact. The agent does **not** silently invent tests, and does **not** block the edit.
- **EDIT mode on a product with an existing cohort** — soft-save runs every existing test against the pending payload; inspect the response. The contract is "tests that were green before the edit are still green (or the user explicitly accepted the new ground truth)". Use the `keepTestCaseIds` recipe in § "Pattern: intentional ground-truth change" below.

The greenfield posture below is unchanged. This acknowledgement is additive: it is the agent's permission slip to handle established-tenant edits without forcing them through a gate the tenant never opted into. The bootstrap recipe (further down this file) is the path back to a tested cohort whenever the user is ready to invest.

## What a test case is

A ProductTestCase entity has this shape:

```ts
{
  id: uuid,
  tenantId,
  productId,
  name: "1kg parcel, Berlin → Munich, Mon 10:00",
  simulatedAt: 1746086400,          // frozen execution time, epoch seconds
  cohortTimestamp: 0,                // 0 = current cohort (mutable). Non-zero = archived.
  draftSnapshot: { transport, shapeId }, // wrapper — NOT bare transport. See § The draftSnapshot wrapper.
  expectedOutput: {
    feasibility: { isFeasible: true, isRequestable: true },
    lineItems: [
      { type: "base", name: { en: "Base", de: "Grundpreis" }, amount: 4900, count: 1, vat: 19 },
      { type: "item", name: { en: "Distance", de: "Entfernung" }, amount: 250, count: 580, vat: 19 },
    ],
    // schedule is intentionally NOT asserted — too volatile, depends on calendar
  },
  lastRunAt: 1746086500,
  lastRunStatus: "pass",
}
```

Two things to internalize:

- **Schedule is not asserted.** The framework compares `expectedOutput.lineItems` and `expectedOutput.feasibility` only. Don't waste time crafting expected schedules.
- **`simulatedAt` is frozen during execution.** `Date.now()` and `DateTime.now()` return that timestamp inside brick code. Pick a `simulatedAt` that's representative and won't surprise you (e.g., a fixed Tuesday 10:00 Berlin time, well clear of weekends and holidays).

### Canonical infeasibility expectedOutput shape — **omit `lineItems`**

When a feasibility brick flips `isFeasible: false`, the runner short-circuits and **never executes the pricing brick**. The `computedOutput.lineItems` comes back as `null`, not `[]`. If your `expectedOutput` for an infeasibility case asserts `lineItems: []`, every run fails with `diffs: [{ path: "lineItems", expected: [], actual: null }]` — the assertion is over-specified and you waste a `POST /products/test-cases/{id}/remove-assertion` round-trip cleaning it up.

**Canonical infeasibility expectedOutput** — assert feasibility + omit lineItems entirely:

```json
{
  "feasibility": {
    "isFeasible": false,
    "isRequestable": true,
    "errors": { "overWeight": true },
    "messages": [
      { "level": "error",
        "text": { "en": "Shipment weight 50 kg exceeds the 30 kg limit.",
                  "de": "Sendungsgewicht 50 kg überschreitet die Grenze von 30 kg." } }
    ]
  }
}
```

Don't write `"lineItems": []` for infeasibility cases. If you've already created a test case with that field and the run is failing on it, `POST /products/test-cases/{id}/remove-assertion` with `{path: "lineItems"}` is the patch — but the better path is to author the expectedOutput correctly the first time.

## How to design a good test set

Aim for **2-4 test cases per product**. More is fine, but the marginal value drops fast — every case slows soft-save. Cover:

1. **The happy path** — a typical, mid-range request that should be feasible and priced normally. This is the regression sentinel.
2. **A boundary case** — at the edge of a feasibility rule (max distance, max weight, last weekday of operating hours). Catches off-by-one bugs.
3. **An infeasibility case** — a request that should be rejected. Asserts the error structure and the BrickMessages. **Critical** because feasibility regressions are silent — without this case, a brick that always returns `isFeasible: true` will pass any happy-path test.
4. **An optional surcharge / discount case** — a request that triggers a surcharge brick or a discount line. Only if your product has them.

For each case, write `name` so a teammate can read it cold and know what's tested: `"Mon 10:00, Berlin → Munich, 5kg parcel — happy path"` beats `"test 1"`.

## The `draftSnapshot` wrapper

`draftSnapshot` is **not** the bare `TransportForProducts` payload. It's a wrapper:

```ts
draftSnapshot: {
  transport: TransportForProducts, // the synthetic transport from Step 5
  shapeId: string, // the TransportShape ID the test runs against
}
```

Submitting just the transport (without the wrapper) makes `/test-cases/run` reject every case with `Invalid draftSnapshot: TransportForProductsSchema parse failed: [{"path":[],"message":"Required"}]`. The reason is non-obvious from the error — the parser is trying to parse the wrapper's `transport` field but receives the transport itself. If you see that error, wrap.

## Authoring flow

```text
1. Calculate first      → POST /products/calculate with the draft you'll capture
2. Inspect output       → does feasibility/pricing match what the spec says?
3. If yes → capture it as a ProductTestCase with that exact computedOutput as expectedOutput
4. If no → fix the brick, soft-save, re-run calculate, loop
```

The shortcut: if `/products/calculate` already returns the right answer, you can promote the calculate result directly into a test case via `POST /products/{productId}/test-cases` with `expectedOutput` set to what calculate returned. This is faster than hand-writing the expected output.

```bash
# Capture
curl -X POST "https://api.staging.orbit.do/v5/products/$PID/test-cases" \
  -H "X-API-KEY: $KEY" -H "Content-Type: application/json" \
  -d '{
    "name": "Berlin → Munich, 5kg, Mon 10:00 — happy path",
    "simulatedAt": 1746086400,
    "draftSnapshot": { /* ... */ },
    "expectedOutput": { "feasibility": { "isFeasible": true }, "lineItems": [...] }
  }'
```

## Running tests

```bash
curl -X POST "https://api.staging.orbit.do/v5/products/$PID/test-cases/run" \
  -H "X-API-KEY: $KEY"
```

Returns `{ testCaseResults: [...] }`. Each result:

```ts
{
  status: "pass" | "fail" | "error",
  testCaseId, testCaseName, simulatedAt, productId, productName,
  diffs: [{ path: "lineItems[1].amount", expected: 250, actual: 275 }],
  computedOutput, expectedOutput,
  logs: [{ timestamp, level, message }],
  errorMessage?: string,
}
```

Read `diffs` first. Each entry is one assertion mismatch. Read `logs` when `status === "error"` (the brick threw). `errorMessage` is set when the runner caught the throw.

## Working through failures

For each failed test case, decide which of three buckets it falls into:

### Bucket 1: real bug

The brick is wrong, the test expectation is right.

→ Fix the brick. Soft-save the brick (and the product if needed). The soft-save response will re-run all test cases and tell you if the fix worked. Hard-save when green.

### Bucket 2: over-specified assertion

The brick is right, the test expectation is over-specific (e.g., asserts an internal field that's allowed to change).

→ `POST /products/test-cases/{testCaseId}/remove-assertion` with `{ "path": "lineItems[0].internalId" }`. The path is the dotted path into `expectedOutput`. Subsequent runs won't diff that path.

### Bucket 3: intentional change to ground truth

The brick is intentionally different now (you raised a price, tightened a rule). The expectedOutput should be updated, not the brick.

→ **Hard-save the brick with `keepTestCaseIds: <all current cohort 0 IDs>`.** Hard-save itself promotes the soft-save's computed output as the new ground truth for the kept test cases (cohort rotates: kept IDs renumber, new expected outputs come from soft-save's computed). One call commits the brick + rotates the cohort + writes the new ground truth.

```bash
# After you've already soft-saved the brick and inspected its testCaseResults:
curl -X POST "https://api.staging.orbit.do/v5/hard-save/product-bricks" \
  -H "X-API-KEY: $KEY" -H "Content-Type: application/json" \
  -d "{ \"sessionToken\": \"$SOFT_SAVE_TOKEN\", \"keepTestCaseIds\": [\"tc1\", \"tc2\"], \"excludedAssertions\": {} }"
```

`keepTestCaseIds` you don't list are archived (still queryable at non-zero `cohortTimestamp`, but don't run on subsequent `/test-cases/run`). `excludedAssertions` is a `{ testCaseId: string[] }` map of paths to drop on the kept cases.

**Don't reach for `update-ground-truth` here.** That endpoint accepts only review-session tokens (`/test-cases/run-for-review`), and `run-for-review` always runs against the LIVE last-hard-saved state — it does NOT see your pending soft-save. Trying to combine them for a brick edit returns HTTP 400 `"Invalid session type for updateGroundTruth"` if you pass the soft-save token, or silently no-ops with stale ground truth if you pass the review-session token. The review flow is for a different scenario (see § "When to use the review flow" below).

## The cohort model

Every test case has a `cohortTimestamp`. `0` means "current cohort, mutable". On hard-save:

- The current cohort's test cases are archived with `cohortTimestamp = <hard-save epoch>`.
- A new current cohort (`cohortTimestamp = 0`) is created from your `keepTestCaseIds`, with `expectedOutput` updated to the soft-save's computed output for those cases.
- Test cases not in `keepTestCaseIds` aren't carried into the new cohort (they're archived only).

This means: each hard-save is a transaction that rewrites the test set. You're never surprised by stale assertions from a previous version. You can also archaeologize: query the datastore for test cases at older `cohortTimestamp` values to see what the product's contract was 3 months ago.

## Soft-save vs running tests directly

Two ways to run tests:

- **`POST /products/{productId}/test-cases/run`** — runs against the _current_ product/brick versions in the datastore. Use to spot-check whether existing tests still pass.
- **`POST /soft-save/products`** (or `/soft-save/product-bricks`) — runs against the _pending_ payload you're about to commit. Use during edits.

Soft-save's test results are the ones that matter for "should I hard-save?". They reflect the world after your edit lands.

## Bootstrap recipe for fresh products (drafts-first, REST end-to-end)

The bootstrap problem is gone. `/products/calculate` is structurally useless on a fresh product because it reads the last-hard-saved version, so historically you had to hard-save once before calculate became meaningful. **`POST /v5/products/{id}/execute` against a transport draft reads the soft-save's pending state directly** — no hard-save bootstrap needed. The recipe is:

```text
1. POST /v5/products                                    → returns { productId, validFrom }
2. POST /v5/product-bricks (×N)                         → one per brick slot you need; returns { brickId, validFrom } each. Empty payload OK at create time.
3. POST /v5/soft-save/product-bricks (×N)               → fill each brick's TS payload. Server validates the TS — fix any 400 BRICK_PAYLOAD_INVALID hint and re-send. Omit validFrom (auto-bump).
4. POST /v5/soft-save/products                          → links bricks via productBricks[]. Inspect summary + testCaseResults (likely empty for a fresh product).
5. POST /v5/drafts                                      → build a TransportDraft with calculate-helpers.mjs' buildTransport() output as the `transport` field.
6. POST /v5/products/{id}/execute                       → evaluate the (pending) product against the draft. 412 = patch the draft; 422 = fix the brick TS; 200 = read the offer.
7. POST /v5/products/{id}/test-cases (×2-4)             → capture the cases that match your acceptance contract. expectedOutput optional; promote later via the review flow if you leave it empty.
8. POST /v5/products/{id}/test-cases/run                → confirms all green with real assertions. Inline logs/errorDetails for any failure.
9. POST /v5/hard-save/product-bricks + /hard-save/products → commit. **Use newTestCaseIds from the response for any subsequent /test-cases/run.**
10. PATCH /v5/transportshapes/{shapeId}/products        → gate on the right shape(s).
```

If step 6 surfaces a brick crash (HTTP 422 with `internalCode: "BRICK_RUNTIME_ERROR"`), the response carries the unwrapped error message — fix the brick payload and re-soft-save (step 3). Logs from the failing run also persist in the test-run log stream (`GET /v5/products/{id}/execution-logs?onlyTestRuns=true`) for the deeper trace.

**You can author test cases against a soft-saved product** at step 7 — the test case binds to `productId`. The version that runs is determined by the test case's `simulatedAt` (it picks the largest `validFrom ≤ simulatedAt`), so for steps 7-8 (running tests against the SOFT-saved product) prefer `simulatedAt = <future date>` once the bricks have been hard-saved at step 9. If you `/test-cases/run` BEFORE step 9, the runner reads the last-hard-saved versions of the bricks (which don't have your soft-save payload yet); use `POST /products/{id}/execute` against a draft for the soft-save state instead.

### Why this is better than the older, hard-save-first approach

An earlier approach forced a hard-save-before-calculate dance because `/calculate` couldn't see soft-save state. Both problems are closed: REST `POST /products` + `POST /product-bricks` create the shells, and `POST /products/{id}/execute` evaluates against soft-save state without needing a hard-save first. The drafts-first feedback loop means you iterate brick TypeScript via /execute → soft-save → /execute, and only persist test cases (step 7) once the brick output looks right.

The review flow (`run-for-review` + `update-ground-truth`) is still useful, but for a different scenario: bootstrapping `expectedOutput` on test cases that were created with empty `expectedOutput` AGAINST AN ALREADY-HARD-SAVED PRODUCT. See § "When to use the review flow" further down.

## Cohort rotation on every brick hard-save

Every `POST /hard-save/product-bricks` call rotates the test-case cohort for products that use that brick — even if you only changed brick code, not test cases. The behavior:

1. The current cohort's test cases (`cohortTimestamp: 0`) are archived with `cohortTimestamp = <hard-save epoch>`.
2. A **new** current cohort is created from your `keepTestCaseIds`. The kept test cases get **new IDs** assigned via a `deltaShift` mechanism that re-anchors `simulatedAt` relative to the new product version's createdAt.
3. Test cases not in `keepTestCaseIds` are archived only — they don't appear in the new cohort.

This means: if you hard-save brick A with `keepTestCaseIds: ["tc-old-1"]`, then try to hard-save brick B with the same `keepTestCaseIds: ["tc-old-1"]`, the second call returns `"Unknown test case ID in keep list: tc-old-1"` because that ID no longer exists in cohort 0 — it was renumbered after brick A's hard-save.

**The clean pattern when bootstrapping multiple bricks: always pass `keepTestCaseIds: []`** on each brick hard-save. This archives everything cleanly, and you re-create the test cases once after all bricks are committed (step 7 of the Bootstrap Recipe above). It's slightly wasteful if you already had test cases set up, but it's deterministic and avoids hunting for renumbered IDs across 5+ hard-saves.

For single-brick edits to an established product, the safe pattern is: list test cases first (`GET /products/{id}/test-cases`), grab the current cohort IDs (`cohortTimestamp: 0`), pass them as `keepTestCaseIds` to the single hard-save. One round-trip.

## A note on the naive "tests on a brand-new product" approach

The naive sequence — soft-save → hard-save → capture test cases — is directionally right but misses two things: (1) the calculate-impossible-for-fresh-product bootstrap problem, and (2) the cohort-rotation-on-brick-hard-save mechanic. The Bootstrap Recipe above handles both.

## Test case design patterns

The customer signs off on these patterns during interview Block 7. At workflow Step 6 you transcribe the names + outcomes from spec § 6 into actual ProductTestCases by combining: a synthetic transport (import the helpers from `scripts/calculate-helpers.mjs` — `stop()`, `load()`, `buildTransport()` — same shape feeds `draftSnapshot.transport`) + a stable `simulatedAt` + (optionally) a hand-rolled or promote-from-computed `expectedOutput`.

Six recurring patterns. A solid test set contains the first three at minimum; add the others when the product has the relevant logic.

- **Happy path** — typical mid-range request that should be feasible and priced normally. Asserts the baseline (`feasibility.isFeasible: true`, `lineItems` non-empty, expected price band). The regression sentinel.
- **Boundary** — a request right at the edge of a feasibility limit (max distance, max weight, last operating-hour, last day of the month, edge of service area). Same expected outcome as happy (feasible + priced) but on the limit; catches off-by-one bugs that pass happy-path tests.
- **Infeasibility per feasibility-rule** — for each feasibility brick on the product (area, weight, vehicle, dangerous goods, etc.), ONE request that should be rejected by that brick. Asserts `feasibility.isFeasible: false`, `feasibility.errors[<key>]`, and the BrickMessages. **Critical** because feasibility regressions are silent — a brick that always returns `isFeasible: true` will pass any happy-path test.
- **Surcharge / discount path** — a request that triggers a fuel-floater rate, distance-triggered surcharge, voucher, weekend uplift, or insurance line. Asserts the right number of LineItems and the surcharge amount. Required if the pricing brick has any non-trivial branching.
- **Multi-load** — a request with N>1 loads that share or differ in their `(pickupStop, dropoffStop)` pairing. Catches bugs where feasibility/pricing only honors `loads[0]`. Required for any product where loads carry independent weight/dimension/hazard data.
- **Multi-stop variant** — for products on a `mode: "multi-stop"` shape, a request with N>2 stops. Asserts that scheduling/transit/distance summation hold across the chain. Required if the product is anything but Point-to-Point.

For each test case, write the `name` so a teammate can read it cold and know what's tested: `"Mon 10:00, Berlin → Munich, 5kg parcel — happy path"` beats `"test 1"`. The name is the contract.

`simulatedAt`: pick one stable value per product (e.g. a fixed Tuesday 10:00 Europe/Berlin in the future) and reuse it across cases. This pins `Date.now()` and `DateTime.now()` inside brick code so today/tomorrow recommendations remain stable.

## Ongoing test case maintenance

The test cohort is not a one-time deliverable — it lives with the product. Three patterns to know:

### Pattern: scope addition (new feasibility rule, new pricing surcharge)

The customer asks for a new rule. Author the new feasibility/pricing brick; add (or change) the product's `productBricks` list; add **one new test case** that hits the new logic (typically a new infeasibility-per-rule case, or a new surcharge case). Run all → soft-save → re-run → green → hard-save.

If the new rule changes the expected output of EXISTING test cases (e.g. a new surcharge raises the happy-path price): use the review flow below.

### Pattern: intentional ground-truth change (price increase, rule tightening)

The behavior is intentionally different now. Don't edit `expectedOutput` by hand — let hard-save promote the soft-save's computed output as the new ground truth.

```bash
# 1. Soft-save the changed brick(s) with the new validFrom (future epoch is fine).
SOFT_SAVE_TOKEN=$(curl -sX POST "https://api.staging.orbit.do/v5/soft-save/product-bricks" \
  -H "X-API-KEY: $KEY" -H "Content-Type: application/json" \
  -d "{ \"productBrickId\": \"$BRICK_ID\", \"request\": { \"validFrom\": $VALID_FROM, \"payload\": \"...\" } }" \
  | jq -r .sessionToken)

# 2. Inspect response.summary + response.products[0].testCaseResults — confirm the failure
#    pattern matches your mental model of the edit's blast radius. The diffs are the
#    expected-vs-pending-computed comparison on the LIVE test cases.

# 3. Get the current cohort 0 test case IDs (the ones you want to carry forward with new ground truth).
TC_IDS=$(curl -sX GET "https://api.staging.orbit.do/v5/products/$PID/test-cases" \
  -H "X-API-KEY: $KEY" | jq '[.data[] | select(.cohortTimestamp == 0) | .id]')

# 4. Hard-save with keepTestCaseIds populated. Hard-save commits the brick AND rotates
#    the cohort: kept IDs renumber, new expected outputs come from the soft-save's computed output.
curl -X POST "https://api.staging.orbit.do/v5/hard-save/product-bricks" \
  -H "X-API-KEY: $KEY" -H "Content-Type: application/json" \
  -d "{ \"sessionToken\": \"$SOFT_SAVE_TOKEN\", \"keepTestCaseIds\": $TC_IDS, \"excludedAssertions\": {} }"

# 5. Verify.
curl -X POST "https://api.staging.orbit.do/v5/products/$PID/test-cases/run" -H "X-API-KEY: $KEY"
```

Cases not in `keepTestCaseIds` are archived (still queryable at non-zero `cohortTimestamp`, but don't run on subsequent `/test-cases/run`).

**Why not the review flow (`run-for-review` + `update-ground-truth`)?** Because `run-for-review` always runs against the LIVE last-hard-saved state — it does NOT see your pending soft-save, no matter what session token you put in the body. So promoting via the review flow promotes whatever the live brick currently computes, not what your pending edit will compute. For brick-pending edits, hard-save is the only path that promotes the new computed output. Use the review flow only for the scenario in § "When to use the review flow" below.

### When to use the review flow (`run-for-review` + `update-ground-truth`)

Specific to one scenario: **bootstrapping ground truth on a hard-saved product whose test cases were created with empty `expectedOutput`.** The bootstrap recipe (§ "Bootstrap recipe for fresh products" steps 8-9) is the canonical caller.

```bash
# Test cases exist with expectedOutput: {}, brick is already hard-saved live, you want to
# promote the live computed output as the new ground truth.
SESSION=$(curl -sX POST "https://api.staging.orbit.do/v5/products/$PID/test-cases/run-for-review" \
  -H "X-API-KEY: $KEY" -H "Content-Type: application/json" -d '{}' \
  | jq -r .sessionToken)

curl -X POST "https://api.staging.orbit.do/v5/products/test-cases/update-ground-truth" \
  -H "X-API-KEY: $KEY" -H "Content-Type: application/json" \
  -d "{ \"sessionToken\": \"$SESSION\", \"keepTestCaseIds\": [\"tc1\", \"tc2\"] }"
```

Two behaviors that are easy to misread:

- **`run-for-review` runs against LIVE state**, not against any pending soft-save. The body sessionToken is silently ignored. So this flow only makes sense when the brick you want to capture as ground truth is _already hard-saved live_.
- **`update-ground-truth` accepts only review-session tokens**. Passing a soft-save sessionToken returns HTTP 400 `"Invalid session type for updateGroundTruth"`.

For brick edits where the new ground truth lives in a **pending** soft-save, do not use this flow — use the soft-save → hard-save with `keepTestCaseIds` recipe in § "Pattern: intentional ground-truth change" above.

### Pattern: over-specified assertion

A test asserts an internal field that's allowed to fluctuate (e.g. an internal-id that the brick re-uses but doesn't promise to preserve). Drop just that path:

```bash
curl -X POST "https://api.staging.orbit.do/v5/products/test-cases/$TC_ID/remove-assertion" \
  -H "X-API-KEY: $KEY" -H "Content-Type: application/json" \
  -d '{ "path": "lineItems[0].internalId" }'
```

Subsequent runs ignore that path.

### Pattern: regular re-run as part of brick edits

Every brick soft-save automatically runs all test cases against the pending payload (`response.summary` + `response.products[].testCaseResults`). Read the summary — never hard-save with red tests unless you're consciously using the review-flow above. An agent that hard-saves blind ships untested code.

### When to add a new test case

- **After every bug fix that wasn't caught by an existing test.** Reproduce the bug as a test case BEFORE the fix; this is the regression net for next time.
- **When the customer adds a new acceptance scenario.** Same path as the spec interview's Block 7 — add the new scenario to the spec doc's § 6, then transcribe it.
- **When a property of the product changes** (e.g. operating hours moved, weight cap raised) — add a boundary test for the new edge.

When NOT to add: don't add cases that are slight variations of an existing case ("Berlin 5kg" + "Berlin 6kg") — they don't catch additional bugs and slow down soft-save without value. The test set should grow with the product's responsibility surface, not with its traffic volume.

## Failure-mode checklist

- **Test fails after a brick edit you didn't think changed pricing.** Look at the `diffs` carefully. Often it's a rounding / order change, not a pricing change.
- **Test errors with `Cannot read properties of undefined`.** Brick is reading a context field that the context brick stopped setting. Use optional chaining.
- **Test errors with `Module not found` or `import is not defined`.** Someone added an `import` to brick code. Move the dependency to `utils`.
- **Test passes locally but fails on hard-save.** You're soft-saving against stale brick versions. Re-soft-save the brick first.
- **Soft-save says `passed: 0, failed: 0` but the product has tests.** The product may not have any test cases in cohort `0` (e.g., they were archived but never recreated). Query the datastore (via `GET /products/{productId}/test-cases`) to confirm.
- **`run` returns 200 with `testCaseResults: []`.** No test cases exist in current cohort for that product. Author some.
