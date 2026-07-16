# Multi-stop scheduling deep-dive

Read this file the moment a product needs N≥3 stops AND any kind of recommendation, fixed-window option, or `transit` constraint between stops. The kit's scheduling helpers contain several non-obvious behaviours that, taken together, will silently swallow your recommendation presets and bounce the customer back to the first incomplete stop. This file documents those behaviours, the brick-side rules that follow from them, the publish flow, and the verification recipe — all hard-won across several publish→test→fail rounds before landing.

If you only have 2 stops (P2P), `references/brick-authoring.md` § Scheduling is enough. Come back here as soon as you add a middle stop.

## When this file applies

- The product is on a `mode: "multi-stop"` TransportShape and customers can configure 3+ stops.
- The scheduling brick emits any `recommendations` (especially "ASAP" / "Schnellstmöglich") that pre-fill more than one stop.
- Any stop uses a `granularity: "timewindow-fixed"` option (e.g. an "all-day" tile).
- The brick sets a `transit` constraint between stops with a configured `anchor`.

If none of these apply, you can safely skip this file — the kit's behaviour is well-behaved for plain 2-stop, time-granularity flows.

## Mistakes to avoid

Five things to internalise before you write a single line:

1. **Don't trust `transit.anchor: "start"` to do anything for `timewindow-fixed` priors.** The kit ignores it and uses `prior.windowTo` instead (see Gotcha 1). Configuring it is harmless, but doing date math _around_ it gives you wrong answers.
2. **Don't compute recommendation dates using `windowFrom`.** The kit measures elapsed time from `prior.windowTo` for fixed selections. Math anchored at `windowFrom` puts your delivery date one full operating-hours-day too early → preset gets dropped during validation.
3. **Don't ignore `latestTourEnd = pickup + maxRuntime`.** A short-route 3-stop tour with `maxRuntime ≈ totalRuntime × 5` can produce a `latestDate` cap _before_ your recommendation's delivery date. The recommendation looks fine; the kit silently strips it.
4. **Don't assume operating hours are 07:00–18:00.** Many products are 24/7 (`00:00–23:59`). With 24/7 hours, the kit's `windowTo` anchoring "burns" almost a full calendar day per intermediate stop. Always read `operatingHours` from the product before doing date math.
5. **Don't publish-then-ask-the-user-to-test.** Run `/products/calculate` against a synthetic 3-stop request _before_ you hard-save (see "Verification recipe" below). One curl beats four publish→test→fail rounds.
6. **Warn the user about offer-schedule staleness.** After publishing a new brick, any in-flight `TransportDraft`'s `selectedProduct.offer.schedule` is from the _old_ brick. The customer must regenerate offers (re-enter addresses, click "compute offers") before the new recommendation reaches the wizard. Tell them this in the same message that announces the publish.

## Bucket 1 — Kit gotchas (must read before authoring)

These are non-obvious facts about the live kit scheduling code. The behaviour described here reflects the kit as of authoring; verify against the current source if something looks off.

### Gotcha 1: `computeTransitConstraint` ignores `transit.anchor` for `timewindow-fixed` priors

For a `timewindow-fixed` priorSelection, `computeTransitConstraint` unconditionally anchors transit at `prior.windowTo`. Setting `transit: { anchor: "start" }` on the next stop is a **no-op** in this case. The function comment says it plainly: "timewindow-fixed: vehicle can't depart until the TO time."

Consequence: with a pickup using a `timewindow-fixed` "all-day" option (windowTo = 18:00 or 23:59), the kit treats the truck as departing at 18:00 / 23:59, not at the start of the window. A 22-hour `minRuntime` then puts the earliest delivery anchor _after_ operating-hours-close on the next day.

### Gotcha 2: `computeEffectiveEarliest` DOES respect `transit.anchor`

When generating candidate dates, `computeEffectiveEarliest` uses `priorSelection.windowFrom` for `anchor: "start"` and `windowTo` for `anchor: "end"`.

Consequence: candidate-date generation and constraint evaluation use _different_ anchor conventions for the same stop pair. This is THE source of the silent "preset dropped" bug — your recommendation date passes the `availableDates` check (windowFrom-based) but fails the `isScheduleSelectionValid` constraint check (windowTo-based) for boundary cases.

### Gotcha 3: `computeIntraDayConstraint` returns `windowTo` for fixed prior on same date

When a non-pickup stop has no `transit` configured AND its target date equals the prior selection's date AND the prior is `timewindow-fixed`, `computeIntraDayConstraint` returns `priorSelection.windowTo` as the constraint (in minutes-from-midnight).

Consequence: same-day intermediate stops are infeasible with a `timewindow-fixed` all-day pickup. The constraint pushes "earliest slot" to `windowTo` (e.g. 1080 min), but the all-day option's only slot is at `windowFrom` (e.g. 420 min). `windowFrom < windowTo` → option dropped → no valid slot for that date → date is in `disabledDates`.

This is why **middle stops must always be on a strictly later working day than pickup** when using `timewindow-fixed` (Rule M2 below).

### Gotcha 4: `isFixedOptionValid` uses strict `>` not `>=`

`isFixedOptionValid` uses `effectiveTo > validationFloor`. Boundary cases where `effectiveTo == validationFloor` fail.

Consequence: a constraint that lands exactly at `operatingHours.to` rejects the all-day option even though it "looks" feasible. Always treat `>=` as the threshold when reasoning about feasibility, even though the code says `>`.

### Gotcha 5: MODEL-06 — recommendation presets cannot reference `timewindow-flexible`

A Zod schema refinement on `ScheduleConfig` rejects any `recommendations[].presets[]` referencing an `optionId` whose option has `granularity: "timewindow-flexible"`. The reason is that flexible options have customer-chosen sub-windows that can't be pre-determined.

Consequence: if your product only has a `flexible` option, you have two choices for recommendations: (a) add a second `timewindow-fixed` or `time` option that the recommendation can reference, or (b) emit self-contained presets without an `optionId`. Option (a) is almost always what you want — see Gotcha 6 for why (b) hurts.

### Gotcha 6: Self-contained presets (no `optionId`) lose `granularity`

`isSelectionCompleteForGranularity` requires a `granularity` field to consider a selection complete. `buildSelectionFromRecommendation` only fills `granularity` when the preset has an `optionId` that resolves to an option in `stop.options`. A preset with no `optionId` produces a selection with no `granularity`.

Consequence: a self-contained preset bypasses MODEL-06 but the wizard's `computeInitialState` then treats the resulting selection as incomplete and resumes the wizard at that stop's DATE phase — the opposite of what the recommendation was supposed to do.

### Gotcha 7: `generateDateRange` defaults to a 14-day lookahead when `latestDate` is undefined

`generateDateRange` uses `DEFAULT_LOOKAHEAD_DAYS = 14`. If `stop.latestDate` is undefined, the candidate-date range is `[earliestDt, earliestDt + 14 days]`.

Consequence: the visible date range in the wizard is _not_ the same as `availableDates`. A user reporting "I see dates May 5 – May 18 but only May 6 is selectable" usually means the 14-day default kicked in and most dates are in `disabledDates` for constraint reasons. Don't infer the kit's `latestDate` from what's visible.

### Gotcha 8: `buildSchedule` silently drops `preset` when validation fails

For each stop, `buildSchedule` checks `currentSelection.date ∈ availableDates` AND `isScheduleSelectionValid(currentSelection, ...)`. Either failing → `preset` is set to `undefined` for that stop in the returned schedule. There is no error, no warning, no log line.

Consequence: a user-saved selection that no longer satisfies the kit's constraints (e.g. after a brick edit changed `minRuntime`) silently disappears from the wizard. The user clicks "ASAP", lands on a stop's DATE phase, and has no idea why.

### Gotcha 9: Orbit Hub wizard remounts during recalc round-trip

In Orbit Hub's scheduling wizard, `needsInitialRecalc = hasSelectionsToResume && scheduleOverride === null`. When the user first clicks an ASAP recommendation, the form gets selections (so `hasSelectionsToResume = true`) but `scheduleOverride` is still null until `/recalculate-schedule` returns. During that window, `needsInitialRecalc` is true → the wizard component is replaced with skeletons → on remount it runs `computeInitialState` fresh against the kit-validated schedule.

Consequence: if any preset gets dropped during kit validation (Gotcha 8), the user is silently bounced to that stop's DATE phase even though they just clicked the ASAP card and the wizard's reducer correctly transitioned to SUMMARY. The remount re-derives state from the kit-validated schedule, not from the in-memory reducer state. Your recommendation has to survive the kit's full validation pass — there's no "trust me, the user clicked it" override.

## Bucket 2 — Brick coding rules (M1–M7)

Apply all seven rules together. They're mutually reinforcing — skipping one usually breaks another.

### Rule M1 — Anchor the recommendation's delivery date at `pickup.windowTo + minRuntime`

For `timewindow-fixed` options, the kit measures elapsed time from `windowTo`, not `windowFrom` (Gotcha 1). Mirror this in the brick:

```ts
const pickupWindowToDt = pickupDt.set({
  hour: operatingHours.to.hour,
  minute: operatingHours.to.minute,
  second: 0,
  millisecond: 0,
});
const deliveryAnchorDt = pickupWindowToDt.plus({ seconds: minRuntime });
```

If the resulting `deliveryAnchorDt`'s time-of-day is `>= operatingHours.to.minutes`, no slot fits on that date — bump to the next calendar day _before_ rounding to a bookable working day:

```ts
const anchorMinutes = deliveryAnchorDt.hour * 60 + deliveryAnchorDt.minute;
const opEndMinutes = operatingHours.to.hour * 60 + operatingHours.to.minute;
const deliveryCandidateDt =
  anchorMinutes >= opEndMinutes
    ? deliveryAnchorDt.plus({ days: 1 }).startOf("day")
    : deliveryAnchorDt;
const deliveryDt = utils.dateTime.getNextBookableDate(
  Math.round(deliveryCandidateDt.toSeconds()),
  disabledWeekdays,
  "forward",
  0
);
```

### Rule M2 — Force middle stops on `pickup + 1 working day` (rounded forward)

Same-day intermediate stops with a `timewindow-fixed` pickup are infeasible (Gotcha 3). The cheapest fix is to always place middle stops at least one calendar day after pickup, then round forward to the next bookable working day:

```ts
const middleDt =
  lastIndex >= 2
    ? utils.dateTime.getNextBookableDate(
        Math.round(pickupDt.plus({ days: 1 }).toSeconds()),
        disabledWeekdays,
        "forward",
        0
      )
    : pickupDt;
```

For tours with multiple intermediate stops (4+), use `pickup + i` calendar days for the i-th middle stop and round forward.

### Rule M3 — Guard `delivery > middle`

After the previous two rules, weekend or holiday rounding can collapse middle and delivery onto the same date (e.g. pickup = Fri, middle target = Sat → rounds to Mon, delivery target = Sun → also rounds to Mon). That's the same intra-day-constraint trap (Gotcha 3) one level later. Guard explicitly:

```ts
if (lastIndex >= 2) {
  const middleDay = middleDt.startOf("day");
  const deliveryDay = deliveryDt.startOf("day");
  if (deliveryDay <= middleDay) {
    deliveryDt = utils.dateTime.getNextBookableDate(
      Math.round(middleDay.plus({ days: 1 }).toSeconds()),
      disabledWeekdays,
      "forward",
      0
    );
  }
}
```

### Rule M4 — Floor `maxRuntime ≥ stops.length × 24h`

`latestTourEnd = pickup + maxRuntime` becomes the `latestDate` cap on every non-pickup stop. With the kit's `windowTo` anchoring eating up to a full calendar day per intermediate stop, an N-stop tour needs at least `N × 24h` of headroom in `latestDate` for the recommendation's delivery date to land within the candidate range. Without this floor, short-route 3-stop tours fail because delivery's date ends up _past_ `latestDate` → not in `availableDates` → preset dropped (Gotcha 8).

```ts
let maxRuntime = totalRuntime * maxRuntimeFactor;
const minMaxRuntimeForSpread = stops.length * 24 * 3600;
if (maxRuntime < minMaxRuntimeForSpread) {
  maxRuntime = minMaxRuntimeForSpread;
}
```

This is **especially critical for 24/7 operating hours** (`from: 00:00, to: 23:59`). With `windowTo = 23:59`, the kit "burns" almost a full day per intermediate stop and the floor is the only reason short-route 3-stop tours work at all. For finite hours like 07:00–18:00, the burn is only ~11h per stop and the floor matters less, but apply it anyway for safety.

### Rule M5 — Anchor fallback for both window types

Selections from `timewindow-fixed` flows sometimes lack an explicit `windowFrom` (depending on path). Selections from `timewindow-flexible` always have one. Make the brick's anchor extraction tolerant of both:

```ts
const pad2 = (n: number) => String(n).padStart(2, "0");
const ohFromHHMM = `${pad2(operatingHours.from.hour)}:${pad2(operatingHours.from.minute)}`;

const pickupAnchorSeconds = pickupSelection
  ? utils.dateTime.DateTime.fromISO(
      `${pickupSelection.date}T${pickupSelection.windowFrom ?? ohFromHHMM}`,
      { zone: "Europe/Berlin" }
    ).toSeconds()
  : undefined;
```

The same fallback applies wherever you compute `consumed = priorAnchor - pickupAnchor` for inter-stop transit math.

### Rule M6 — Recommendation preset shape for `timewindow-fixed`

A preset referencing a `timewindow-fixed` option must include explicit `windowFrom` and `windowTo` as HH:mm strings matching the option's `timewindowFixed.from/to`. Otherwise `isScheduleSelectionValid` (kit) rejects on the `windowTo` check.

```ts
const presets = stops.map((_, i) => ({
  stopIndex: i,
  optionId: "allday",
  date: /* ISO date for that stop */,
  windowFrom: ohFromHHMM, // e.g. "07:00" or "00:00"
  windowTo: ohToHHMM,     // e.g. "18:00" or "23:59"
}));
```

Use the same `pad2` helper from Rule M5 to format the strings — `"07:00"` matches; `"7:00"` does not.

> **Same-day-3-stop limitation (Gotcha 10).** For `N ≥ 3` stops on the SAME date with the SAME `timewindow-fixed` option, Gotcha 4's strict `>` check on `prior.windowTo + transit < next.windowTo` is mathematically unsatisfiable — every stop's `windowTo` is identical to the prior's. The kit silently drops the preset for stops past the second one. If a product spec demands a "today same-day" 3-stop recommendation, you have two real options: (a) keep the recommendation but document that it falls back to manual scheduling for the third stop, or (b) emit it only for ≤ 2 stops and use the next-day variant for ≥ 3. Don't fight the kit on this one — `pickup.windowTo + minRuntime` arithmetic always lands the third stop's anchor past the prior's `windowTo`.

### Rule M7 — Always use a fresh `validFrom = $(date +%s)` when publishing

The REST hard-save flow performs an insert (not an upsert) into the datastore. Reusing a `validFrom` that already exists for the brick returns HTTP 500 with a primary-key-collision error. Always generate a fresh epoch each publish — the brick's version chain doesn't care about gaps:

```bash
VALID_FROM=$(date +%s)
```

The full publish sequence:

```bash
# 1. Soft-save (returns a sessionToken with a 10-min TTL)
SOFT=$(curl -s -X POST "https://api.staging.orbit.do/v5/soft-save/product-bricks" \
  -H "X-API-KEY: $ORBIT_API_KEY" \
  -H "Content-Type: application/json" \
  -d "$(jq -n \
    --arg productBrickId "$BRICK_ID" \
    --rawfile payload /tmp/active_brick.js \
    --argjson validFrom "$VALID_FROM" \
    '{productBrickId: $productBrickId, request: {payload: $payload, validFrom: $validFrom}}')")

SESSION_TOKEN=$(echo "$SOFT" | jq -r '.sessionToken')

# 2. Hard-save (commits the pending payload)
curl -s -X POST "https://api.staging.orbit.do/v5/hard-save/product-bricks" \
  -H "X-API-KEY: $ORBIT_API_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"sessionToken\":\"$SESSION_TOKEN\",\"keepTestCaseIds\":[]}"
```

Inspect the soft-save response's `summary` and `products[].testCaseResults` before hard-saving — see `references/rest-endpoints.md` for the full inspect-before-commit pattern. If the user has not provided an API key yet, ask via `AskUserQuestion`. Default base URL is `https://api.{stage}.orbit.do/v5`.

## Reference brick template

A working scheduling brick that implements all seven rules is at the bottom of this file (§ "Working brick template"). It's tour-wide-`minRuntime` style: pickup → 0..N middle → delivery, with an "ASAP" / "Schnellstmöglich" global recommendation that pre-fills every stop using the all-day option. Two visible options (`allday` timewindow-fixed + `flexible` timewindow-flexible). Anchor math, maxRuntime floor, and the date-math guards are all in place.

Adapt the `minRuntime` / `maxRuntime` derivation block (lines starting at "Compute minRuntime/maxRuntime") to your product's economics — that's the only customer-specific section. Keep everything else as-is unless you have a specific reason to change it.

## Verification recipe — confirm a published brick behaves end-to-end

The single highest-leverage habit. Skipping this step is what caused the 4-5 publish→test→fail cycle in one real setup.

**Important: `/products/calculate` resolves only the last-hard-saved version of each brick.** It cannot verify pending soft-save edits. The right verification ladder is:

1. **Pre-hard-save** — inspect the soft-save response's `summary` and `products[].testCaseResults` (see § Rule M7 above and `references/rest-endpoints.md`'s inspect-before-commit pattern). This is the gate that catches bugs without committing a new version.
2. **Post-hard-save** — run `/products/calculate` against a synthetic 3-stop transport and assert that every stop's `preset` is set when the wizard's selections are echoed back. This is the live-API smoke test that proves the published version actually serves the offer envelope you expect.

If the post-hard-save calculate fails, you have to publish another version (with a fresh `validFrom`) — there is no in-place rollback. That's why the soft-save `testCaseResults` gate matters.

```bash
# Adjust productId, stage, transport stops, and X-API-KEY to your setup.
PRODUCT_ID="..."
STAGE="staging"
ORBIT_API_KEY="..."

curl -s -X POST "https://api.${STAGE}.orbit.do/v5/products/calculate" \
  -H "X-API-KEY: $ORBIT_API_KEY" \
  -H "Content-Type: application/json" \
  -d @/tmp/synthetic-3stop-transport.json \
  | jq '.offers[] | select(.productId == "'"$PRODUCT_ID"'") | {
      type,
      schedule_recommendations: (.schedule.recommendations // []),
      stops_with_preset: [.schedule.stops[] | (.preset != null)],
      stops_availableDates_counts: [.schedule.stops[] | (.availableDates // [] | length)]
    }'
```

Read the output:

- `type` should be `"offer"` (or `"request"` if pricing is intentionally absent — but never `"unavailable"` if the brick is healthy).
- `schedule_recommendations` should be a non-empty array if you authored a recommendation.
- `stops_with_preset` should be `[false, false, false, ...]` when no selections are passed (no presets expected). To test the recommendation flow specifically, populate selections under `transport.products[?selectedForBooking].scheduling.selections` (NOT top-level `transport.scheduleSelections` — that path doesn't reach the brick) — every entry in `stops_with_preset` should then be `true`.
- `stops_availableDates_counts` interpretation depends on the call type. **With selections applied** (recommendation-click simulation), every non-pickup stop should be non-zero — a zero count there is the smoking gun for Gotcha 8. **Without selections** (initial render), transit-constrained stops legitimately return empty `availableDates` because the kit can't compute candidates without a prior-stop anchor — that's expected, not a bug.

Build the synthetic transport using the bundled helpers in `scripts/calculate-helpers.mjs` (`stop()`, `load()`, `buildTransport()`) — they encode every required field of `TransportForProducts` correctly. Hand-rolling from scratch is fragile (the schema has 20+ required fields and several deeply-nested ones).

If a post-hard-save check fails, fix the brick and publish a new version (fresh `validFrom`) — `/products/calculate` will pick it up automatically once the hard-save commits.

## Mental model: how the kit actually treats your scheduling brick

Read this once and you'll be much more efficient.

A scheduling brick produces a `Schedule` object with three pieces:

1. **`stops[]`** — per-stop config: `options`, optional `transit`, optional `earliestDate`/`latestDate`, optional `recommendations` (stop-scoped).
2. **`recommendations[]` (top-level)** — global-scoped recommendations that apply across all stops (the "ASAP" card).
3. **`selections[]` (passthrough from input)** — what the user has clicked so far.

`buildSchedule` (the kit's primary API) takes these three inputs and produces a render-ready schedule for the wizard. Its job is to:

- Compute `availableDates` for each stop from `transit` constraints and operating hours.
- Validate any `currentSelection` against `availableDates` and `isScheduleSelectionValid`. Failing → drop the selection's `preset` for that stop.
- Pass through `recommendations` unchanged.

The wizard then:

- Renders the recommendation cards from `schedule.recommendations`.
- On click, calls `buildSelectionFromRecommendation(rec, schedule)` to turn the preset into a `ScheduleSelection[]`, posts the selections back to `/recalculate-schedule`, and re-renders.
- After the recalc round-trip, runs `computeInitialState(newSchedule)`. If every stop has `preset` set, lands on SUMMARY. Otherwise resumes at the first stop with `preset === undefined`.

Where it goes wrong: the kit silently drops a `preset` if the selection's date is out of `availableDates` or fails `isScheduleSelectionValid`. Your recommendation's date math has to satisfy `availableDates` AND `isScheduleSelectionValid` AND the wizard's `computeInitialState` resume logic. M1–M6 collectively make this work for the common ASAP-multi-stop case.

## Working brick template

```ts
(async (utils, input, data, context) => {
  const now = utils.dateTime.DateTime.now();
  const operatingHours = input.product.operatingHours;
  const disabledWeekdays = input.product.disabledWeekdays ?? [];

  const earliestPickupDt = utils.dateTime.getNextBookableDate(
    now.toSeconds(),
    disabledWeekdays,
    "forward",
    2 // pickup at the earliest 2 working days from now
  );
  const earliestDate = Math.round(earliestPickupDt.toSeconds());

  const stops = input.request.tour?.stops ?? [];
  const selections = input.request.scheduleSelections ?? [];

  const pad2 = (n) => String(n).padStart(2, "0");
  const ohFromHHMM = operatingHours
    ? `${pad2(operatingHours.from.hour)}:${pad2(operatingHours.from.minute)}`
    : "07:00";
  const ohToHHMM = operatingHours
    ? `${pad2(operatingHours.to.hour)}:${pad2(operatingHours.to.minute)}`
    : "18:00";

  // Two visible options. allday is what the recommendation references; flexible
  // is for customers who want to choose a tighter window manually.
  const options = [
    {
      id: "allday",
      label: { de: "Im Laufe des Tages", en: "During the day" },
      granularity: "timewindow-fixed",
      timewindowFixed: operatingHours,
    },
    {
      id: "flexible",
      label: { de: "Zeitfenster wählen", en: "Choose time window" },
      granularity: "timewindow-flexible",
      timewindowFlexible: {
        earliestStart: operatingHours?.from,
        latestEnd: operatingHours?.to,
        minDurationMinutes: 120,
        maxDurationMinutes: 480,
        timeInterval: { hour: 0, minute: 30, second: 0, millisecond: 0 },
      },
    },
  ];

  // ───────────────────────────────────────────────────────────────────────
  // 1. minRuntime / maxRuntime
  //    Replace this block with your product's economics. The shape is what
  //    matters: produce numbers in seconds, then apply Rule M4.
  // ───────────────────────────────────────────────────────────────────────
  let minRuntime;
  let maxRuntime;
  if (stops.length >= 2 && context.route?.routes?.[0]) {
    const baseDuration = utils.route.getTotalRouteDuration(
      context.route.routes[0]
    );
    // Example shape; adapt freely to your product.
    minRuntime = Math.max(baseDuration + 12 * 3600, baseDuration * 2);
    maxRuntime = baseDuration * 5;

    // Rule M4: floor maxRuntime so a multi-stop ASAP recommendation always
    // fits within latestTourEnd. The kit's timewindow-fixed transit anchoring
    // eats up to a full day per intermediate stop.
    const minMaxRuntimeForSpread = stops.length * 24 * 3600;
    if (maxRuntime < minMaxRuntimeForSpread) {
      maxRuntime = minMaxRuntimeForSpread;
    }
  }

  // ───────────────────────────────────────────────────────────────────────
  // 2. Anchor extraction (Rule M5: tolerant of both window types)
  // ───────────────────────────────────────────────────────────────────────
  const pickupSelection = selections.find((s) => s.stopIndex === 0);
  const pickupAnchorSeconds = pickupSelection
    ? utils.dateTime.DateTime.fromISO(
        `${pickupSelection.date}T${pickupSelection.windowFrom ?? ohFromHHMM}`,
        { zone: "Europe/Berlin" }
      ).toSeconds()
    : undefined;

  const lastIndex = stops.length - 1;

  // ───────────────────────────────────────────────────────────────────────
  // 3. Tour-wide minRuntime model: delivery transit = max(0, minRuntime - consumed)
  // ───────────────────────────────────────────────────────────────────────
  let deliveryTransitSeconds = minRuntime;
  if (
    minRuntime !== undefined &&
    pickupAnchorSeconds !== undefined &&
    lastIndex >= 2
  ) {
    const priorToDelivery = selections.find(
      (s) => s.stopIndex === lastIndex - 1
    );
    if (priorToDelivery) {
      const priorAnchor = utils.dateTime.DateTime.fromISO(
        `${priorToDelivery.date}T${priorToDelivery.windowFrom ?? ohFromHHMM}`,
        { zone: "Europe/Berlin" }
      ).toSeconds();
      const consumed = priorAnchor - pickupAnchorSeconds;
      deliveryTransitSeconds = Math.max(0, minRuntime - consumed);
    }
  }

  const latestTourEnd =
    pickupAnchorSeconds !== undefined && maxRuntime !== undefined
      ? Math.round(pickupAnchorSeconds + maxRuntime)
      : undefined;

  // ───────────────────────────────────────────────────────────────────────
  // 4. ASAP recommendation (Rules M1–M3 + M6)
  // ───────────────────────────────────────────────────────────────────────
  let asapRecommendation;
  if (
    minRuntime !== undefined &&
    operatingHours !== undefined &&
    stops.length >= 2
  ) {
    const opEndMinutes = operatingHours.to.hour * 60 + operatingHours.to.minute;

    const setToWindowTo = (dt) =>
      dt.set({
        hour: operatingHours.to.hour,
        minute: operatingHours.to.minute,
        second: 0,
        millisecond: 0,
      });

    const roundForwardToBookable = (dt) =>
      utils.dateTime.getNextBookableDate(
        Math.round(dt.toSeconds()),
        disabledWeekdays,
        "forward",
        0
      );

    const toBerlinIsoDate = (dt) => dt.setZone("Europe/Berlin").toISODate();

    const pickupDt = earliestPickupDt;

    // Rule M2: middle stops are spaced one calendar day apart, starting at
    // pickup + 1. The i-th middle stop (1 ≤ i ≤ lastIndex - 1) lands on
    // pickup + i, rounded forward to the next bookable date. For 3-stop tours
    // (lastIndex = 2) only i = 1 is evaluated, matching the original
    // pickup + 1 behaviour.
    const middleDtForIndex = (i) =>
      roundForwardToBookable(pickupDt.plus({ days: i }));

    // Rule M1: delivery anchor = pickup.windowTo + minRuntime.
    const pickupWindowToDt = setToWindowTo(pickupDt);
    const deliveryAnchorDt = pickupWindowToDt.plus({ seconds: minRuntime });
    const anchorMinutes = deliveryAnchorDt.hour * 60 + deliveryAnchorDt.minute;
    const deliveryCandidateDt =
      anchorMinutes >= opEndMinutes
        ? deliveryAnchorDt.plus({ days: 1 }).startOf("day")
        : deliveryAnchorDt;
    let deliveryDt = roundForwardToBookable(deliveryCandidateDt);

    // Rule M3: guard delivery > last middle (the middle directly before delivery).
    if (lastIndex >= 2) {
      const lastMiddleDay = middleDtForIndex(lastIndex - 1).startOf("day");
      const deliveryDay = deliveryDt.startOf("day");
      if (deliveryDay <= lastMiddleDay) {
        deliveryDt = roundForwardToBookable(lastMiddleDay.plus({ days: 1 }));
      }
    }

    const pickupIso = toBerlinIsoDate(pickupDt);
    const deliveryIso = toBerlinIsoDate(deliveryDt);

    // Rule M6: explicit windowFrom/windowTo matching the option's window.
    const presets = stops.map((_, i) => {
      const date =
        i === 0
          ? pickupIso
          : i === lastIndex
            ? deliveryIso
            : toBerlinIsoDate(middleDtForIndex(i));
      return {
        stopIndex: i,
        optionId: "allday",
        date,
        windowFrom: ohFromHHMM,
        windowTo: ohToHHMM,
      };
    });

    asapRecommendation = {
      id: "asap",
      scope: "global",
      label: { de: "Schnellstmöglich", en: "As soon as possible" },
      description: {
        de: "Abholung am nächstmöglichen Termin, ganztägig",
        en: "Pickup at the earliest available date, anytime during the day",
      },
      presets,
    };
  }

  // ───────────────────────────────────────────────────────────────────────
  // 5. Build schedule
  // ───────────────────────────────────────────────────────────────────────
  const schedule = utils.scheduling.buildSchedule({
    timezone: "Europe/Berlin",
    stops: stops.map((_, i) => {
      const base = {
        options,
        operatingHours,
        disabledWeekdays,
      };
      if (i === 0) {
        return { ...base, earliestDate };
      }
      if (i === lastIndex && deliveryTransitSeconds !== undefined) {
        return {
          ...base,
          transit: {
            durationSeconds: Math.round(deliveryTransitSeconds),
            anchor: "start", // configured for clarity; kit ignores for fixed
            // priors (Gotcha 1). The math above already accounts for that.
          },
          latestDate: latestTourEnd,
        };
      }
      const stopConfig = { ...base };
      if (latestTourEnd !== undefined) {
        stopConfig.latestDate = latestTourEnd;
      }
      return stopConfig;
    }),
    selections,
    recommendations: asapRecommendation ? [asapRecommendation] : undefined,
  });

  return schedule;
}) satisfies ScheduleFunction;
```

Note the `transit.anchor: "start"` on the delivery is _decorative_ — the kit ignores it for `timewindow-fixed` priors (Gotcha 1). The Rule M1 math compensates by computing dates against `windowTo`. Removing `anchor: "start"` doesn't break anything; leaving it documents intent for any future kit version that might honour it consistently.

## Quick checklist

Before publishing a multi-stop scheduling brick, walk this list:

- [ ] Two options minimum: a `timewindow-fixed` (or `time`) referenced by the recommendation + a `timewindow-flexible` for manual selection.
- [ ] M1: delivery anchor uses `pickup.windowTo + minRuntime`, not `windowFrom`.
- [ ] M2: middle stops on `pickup + 1` calendar days, rounded forward.
- [ ] M3: guard `delivery > middle` after rounding.
- [ ] M4: `maxRuntime ≥ stops.length × 24h` floor applied.
- [ ] M5: anchor math falls back to `operatingHours.from` when selection lacks `windowFrom`.
- [ ] M6: recommendation presets include explicit `windowFrom` / `windowTo` matching the option.
- [ ] M7: publish flow uses fresh `validFrom = $(date +%s)` and inspects soft-save response.
- [ ] Verification: `/products/calculate` with a 3-stop synthetic transport returns `type: "offer"` with all stops' `preset` set when selections from the recommendation are posted.
- [ ] User warned about offer-schedule staleness: any in-flight `TransportDraft` needs offers regenerated to see the new recommendation.
