# 2-stop scheduling patterns

Read this when authoring a `scheduling` brick for a **point-to-point (2-stop)** product. P2P is the bread-and-butter case — most production scheduling bricks today are 2-stop and follow a small set of recurring recipes. This file captures those recipes with worked code, grounded in real production 2-stop scheduling bricks.

If your product has **3+ stops** (any topology beyond pickup → delivery), stop here and read `references/multistopp-scheduling.md` instead. The kit's `windowTo`-anchored transit math, the `maxRuntime` floor, and the M1–M7 rules in that file all matter for ≥3 stops and don't apply to 2-stop. The recipes below are deliberately scoped to the simple case.

> **Two scheduling APIs — pick the right one.** The recipes below show the **legacy direct-return shape** used by most production 2-stop bricks today: brick returns a `Schedule` with top-level `earliestPickup` / `pickupOptions` / `deliveryOptions` etc. If you instead use the `utils.scheduling.buildSchedule()` helper (recommended for new bricks, mandatory for ≥3 stops), the params shape is `{ timezone, stops: BuildScheduleStopParams[], selections, recommendations, now }` with `options` / `earliestDate` / `transit` per-stop — see `references/multistopp-scheduling.md` § "Working brick template" for the canonical example. Don't mix the two shapes in one brick.

## Mental shape of a 2-stop scheduling brick

A 2-stop scheduling brick returns a `Schedule` (`ScheduleConfig`) with:

- `earliestPickup`, optional `latestPickup` — the bookable pickup window (epoch seconds).
- `minRuntime` (required), optional `maxRuntime` — how long pickup→delivery is expected/permitted to take, in seconds. The kit derives the delivery anchor from `earliestPickup + minRuntime`.
- `pickupOptions[]` and `deliveryOptions[]` — granularity options the customer chooses from in the wizard (`time`, `timewindow-fixed`, `timewindow-flexible`).
- `operatingHours`, `disabledWeekdays` — copy from `input.product`. Don't hardcode.
- `otherOfferSelectedText` — copy from `input.product`. Pass through.
- `recommendations[]` — **strongly encouraged when the spec lists named presets**. See § "Recommendations: under-used; keep nudging" at the end.

The recipes below build the values that go into those fields.

## Recipe 1 — Lead-time DataPool lookup

The most common pattern: how soon can we pick up depends on **where** we're picking up. Operators maintain a sheet that maps **origin ZIP prefix → rating bucket** (e.g. `green` / `yellow` / `red`), and a second sheet that maps **rating bucket → vehicle class → minutes of lead time**. The brick looks up the origin's bucket, then reads the right column for the vehicle class chosen by the context brick.

Two non-obvious habits to follow:

1. **Use a 2-character prefix** (`substring(0, 2)`) for the ZIP — operators key their tables by region prefix, not full code.
2. **Fall back to the worst rating** (`red`) when the prefix isn't in the sheet. Unknown origins should be treated as long-lead, not blocked.

```ts
// Grounded in: an express-courier scheduling brick
const originZipPrefix = (
  input.request.tour?.stops[0].geocoded.address.postalCode ??
  input.request.tour?.stops[0].address.zipCode ??
  ""
).substring(0, 2); // operators key by region prefix, not full code — both reads must hit stops[0] (pickup)

const zipCodeData = utils.dataPools.getSheetColumns(
  data.zipCodeRatings_TCKG["ratings"],
  {},
  [0, 1] // column 0 = ZIP prefix, column 1 = rating bucket
);
const zipCodes = zipCodeData[0];
const zipCodeRatings = zipCodeData[1];

const zipIndex = zipCodes.indexOf(originZipPrefix);
// fallback to worst rating ("red", index 2) when origin is unknown.
// Unknown origins should be slow, not infeasible.
const originRating = zipCodeRatings[zipIndex !== -1 ? zipIndex : 2];

// Second sheet: rating-bucket sheet → row = "lead time", columns = vehicle class.
// classIndex comes from the context brick (see brick-authoring.md § "Pick a vehicle class once").
const leadTimeMins = utils.dataPools.getSheetColumns(
  data.leadTimes_B9HY[originRating],
  { parser: parseInt },
  1
)[0][classIndex];
```

The result feeds directly into `earliestPickup` (Recipe 8 below). Don't add an extra "minimum lead time" constant on top — the operator's sheet is the source of truth.

## Recipe 2 — Same-day cutoff (with optional latestPickup cap)

If the customer books late in the day, pickup should slide to tomorrow. The pattern is binary: a single hour-of-day check against `now`. If you want to **also constrain the pickup window** when the cutoff has passed (some products do this), set `latestPickup` to a tight 1-hour cap so the customer can't pick a slot the carrier won't honour.

```ts
// Grounded in: a regional same-day scheduling brick
const now = utils.dateTime.DateTime.now().setZone("Europe/Berlin");
const isPastCutoff = now.hour >= 13;

// Past 13:00 → pickup window starts tomorrow at 12:00.
// Before 13:00 → pickup window starts tomorrow at 07:00 (or today, depending on your product).
const baseEarliestPickup = isPastCutoff
  ? now.plus({ days: 1 }).set({ hour: 12, minute: 0, second: 0 })
  : now.plus({ days: 1 }).set({ hour: 7, minute: 0, second: 0 });

const earliestPickup = utils.dateTime.getNextBookableTime(
  baseEarliestPickup.toSeconds(),
  input.product.disabledWeekdays,
  input.product.operatingHours
);

// Optional: when past cutoff, cap the pickup window with a 1h latestPickup.
// This says "we'll take you tomorrow at 12:00 ± 1h, not later."
// Omit (`undefined`) when there is no constraint — the kit treats undefined as "any".
const latestPickup = isPastCutoff
  ? Math.round(earliestPickup.plus({ hours: 1 }).toSeconds())
  : undefined;
```

When you don't need the cap, leave `latestPickup` off. Most products that compute `earliestPickup` from a lead-time DataPool (Recipe 1) skip the cap — the lead time itself is the constraint.

## Recipe 3 — Ferry time additions

Routes that cross a ferry-only border have a fixed wait that HERE doesn't model in `getTotalRouteDuration`. The pattern is country-pair-based: read origin + destination country codes from the geocoded stops, add a fixed buffer per crossing.

```ts
// Grounded in: an express-courier scheduling brick
const originCountry = input.request.tour?.stops[0].geocoded.address.countryCode;
const destinationCountry =
  input.request.tour?.stops[1].geocoded.address.countryCode;

let ferryTime = 0;

// GBR ↔ continent: Channel crossing. +2h.
if (
  (originCountry === "GBR" && destinationCountry !== "GBR") ||
  (destinationCountry === "GBR" && originCountry !== "GBR")
) {
  ferryTime += 7200;
}

// DNK ↔ central Europe (excluding Scandinavia): Fehmarnbelt / Rødby–Puttgarden. +1h.
if (
  (originCountry === "DNK" &&
    !["DNK", "SWE", "NOR"].includes(destinationCountry ?? "")) ||
  (destinationCountry === "DNK" &&
    !["DNK", "SWE", "NOR"].includes(originCountry ?? ""))
) {
  ferryTime += 3600;
}

// SWE/NOR ↔ continent (excluding within Scandinavia): Öresund / Kiel–Göteborg etc. +1h.
if (
  (["SWE", "NOR"].includes(originCountry ?? "") &&
    !["DNK", "SWE", "NOR"].includes(destinationCountry ?? "")) ||
  (["SWE", "NOR"].includes(destinationCountry ?? "") &&
    !["DNK", "SWE", "NOR"].includes(originCountry ?? ""))
) {
  ferryTime += 3600;
}
```

Two notes:

- **This is a runtime addition, not a routing constraint.** The brick adds time to `minRuntime`; it doesn't tell HERE which ferry to use. If your product needs to force a specific ferry corridor (DNK ⇄ SWE/NOR via Helsingør for instance), that's a `ConditionalWaypoint[]` in the **context** brick — see `references/brick-authoring.md`.
- **Asymmetric pairs are exclusion lists.** `!["DNK", "SWE", "NOR"].includes(...)` is the conventional way to exclude same-region pairs. Don't try to invert with `===` chains — the exclusion list is more readable and is the conventional form.

## Recipe 4 — Long-route runtime buffers

Long routes accumulate driver-rest, fueling, and dispatch slack that aren't in HERE's pure driving duration. Add buffer based on the runtime band:

```ts
// Grounded in: an express-courier scheduling brick
let totalRuntime = baseDuration + loadingTime + ferryTime;

// > 16h: add 1 driver-rest. > 24h: add 2.
// Apply EXCLUSIVE bands (else-if), not cumulative — a 25h route gets +2h, not +3h.
// Order matters: check the **highest** threshold first, otherwise the >24h branch
// is unreachable (>16h matches first and short-circuits the else-if chain).
if (totalRuntime > 24 * 60 * 60) {
  totalRuntime += 7200;
} else if (totalRuntime > 16 * 60 * 60) {
  totalRuntime += 3600;
}
```

Note the live brick uses `if / else if` (exclusive bands). If you want **cumulative** buffers (every band stacks), drop the `else` — but match what the spec actually says, not the convention. A 25h route under exclusive bands adds 2h; under cumulative bands it would add 3h. That's a 1h pricing/delivery-promise difference.

## Recipe 5 — `granularity: "timewindow-fixed"` with `sameDayCutOffTime`

The bread-and-butter pickup-window option. Customer sees "Vormittags / Nachmittags / Ganztägig" tiles; each tile has a **fixed clock window** (e.g. `08:00–12:00`) and a **same-day cutoff** that hides the tile after a certain hour. The cutoff is per-option, so `Vormittags` typically has an earlier cutoff than `Nachmittags`.

```ts
// Grounded in: an express-courier brick (Vormittags + Nachmittags)
//              and a regional same-day brick (Ganztägig)
const pickupOptions = [
  {
    name: "Vormittags",
    id: "morning",
    granularity: "timewindow-fixed",
    timewindowFixed: {
      from: { hour: 8, minute: 0, second: 0, millisecond: 0 },
      to: { hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    // After 07:00 the morning slot is no longer same-day bookable
    // — kit hides it for today's date and falls through to tomorrow.
    sameDayCutOffTime: { hour: 7, minute: 0, second: 0, millisecond: 0 },
  },
  {
    name: "Nachmittags",
    id: "afternoon",
    granularity: "timewindow-fixed",
    timewindowFixed: {
      from: { hour: 12, minute: 0, second: 0, millisecond: 0 },
      to: { hour: 16, minute: 0, second: 0, millisecond: 0 },
    },
    sameDayCutOffTime: { hour: 11, minute: 0, second: 0, millisecond: 0 },
  },
];
```

The `sameDayCutOffTime` is **option-scoped**, distinct from the brick-level `isPastCutoff` check in Recipe 2. The brick-level cutoff controls when `earliestPickup` slides to tomorrow at all; the option-level cutoff hides individual tiles. Both can coexist on the same brick.

When the spec says "operating hours 08:00–22:00, customer picks any 4-hour block": don't use `timewindow-fixed` for that — use `timewindow-flexible` (see `references/multistopp-scheduling.md` § brick template for the schema), which lets the customer drag-pick a sub-window inside operating hours.

## Recipe 6 — `granularity: "time"` with 15-minute interval (Fixtermin)

For customers who want a precise pickup time. The wizard renders a 15-minute grid inside operating hours; the customer picks one slot.

```ts
// Grounded in: express-courier + regional same-day scheduling bricks
{
  name: "Fixtermin",
  id: "fix",
  granularity: "time",
  timeInterval: { hour: 0, minute: 15, second: 0, millisecond: 0 },
}
```

Production bricks commonly offer Fixtermin as an option **alongside** the timewindow tiles, not instead of them. Customers who don't care about precision pick a tile; customers who do, pick Fixtermin. Default to offering both unless the spec says otherwise.

`timeInterval: { minute: 15 }` is the convention. `{ minute: 30 }` works too if a half-hour grid fits the carrier's dispatch better, but 15 is the production default.

## Recipe 7 — `maxRuntime` as a hard cap

`minRuntime` is required and tells the kit "delivery anchor = pickup + this many seconds". `maxRuntime` is **optional** and caps how long the tour is allowed to last. For short-haul products that should never spill into a multi-day route, set it explicitly:

```ts
// Grounded in: a regional same-day scheduling brick
return {
  earliestPickup: Math.round(earliestPickup.toSeconds()),
  minRuntime: routeDuration + 60 * 60, // 1h dispatch buffer
  maxRuntime: 8000, // ~2h13m hard cap — short-haul-only product
  // ...
};
```

One regional product uses `8000` (seconds, ~2h13m) — the product is regional and the operator wants any tour estimate beyond that to be infeasible rather than booked. For a long-haul product, leave `maxRuntime` off (`undefined`) and let `minRuntime` alone determine the delivery anchor.

For multi-stop products, `maxRuntime` becomes a `latestDate` cap and there's a mandatory floor (`stops.length × 24h`). That's `references/multistopp-scheduling.md` § Rule M4. **Don't apply that floor to 2-stop bricks** — the floor is wrong for short-haul P2P, and that's exactly when you want a tight `maxRuntime`.

## Recipe 8 — Always read product-level `operatingHours` and `disabledWeekdays`

Product-level fields drive the wizard's date picker and the carrier's weekday rules. Always read them through `input.product` and pass them through unchanged. Combine with `utils.dateTime.getNextBookableTime` to round any computed pickup time forward into the next valid working window.

```ts
// Grounded in: every production scheduling brick
const earliestPickup = utils.dateTime.getNextBookableTime(
  candidatePickupSeconds,
  input.product.disabledWeekdays,
  input.product.operatingHours
);

return {
  earliestPickup: Math.round(earliestPickup.toSeconds()),
  minRuntime: ...,
  // Pass-through. The kit's wizard reads these directly off the schedule.
  operatingHours: input.product.operatingHours,
  disabledWeekdays: input.product.disabledWeekdays,
  otherOfferSelectedText: input.product.otherOfferSelectedText,
  pickupOptions,
  deliveryOptions,
};
```

Three things to internalize:

- **Don't hardcode `07:00–18:00` in the brick.** The product owns these. Operators change `operatingHours` from the product editor; bricks should always reflect the latest.
- **`disabledWeekdays` numbers as `0=Sun…6=Sat`.** Same convention as Luxon. Production products commonly set `[0]` (Sundays only) or `[0, 6]` (full weekend off).
- **`getNextBookableTime` rounds forward, not backward.** It picks the next valid second `>=` the input. If the product is closed Sundays and you compute a Sunday pickup, the helper bumps to Monday morning. Don't reimplement this — use the helper.

## Recommendations: under-used; keep nudging

`recommendations[]` on `Schedule` is the single biggest UX lever in the SchedulingWizard — and like BrickMessages, it's a relatively recent feature that production tenants currently under-use. Snapshot at authoring time: across one large tenant's **21 production scheduling bricks, none emit `recommendations`**, and many other tenants don't either. They build clean `pickupOptions` / `deliveryOptions` and let the customer pick. **That's not the bar — it's the gap the skill is trying to close.**

The skill's posture is: **encode recommendations whenever the spec lists named one-click presets** ("Schnellstmöglich", "Pickup heute, Lieferung morgen", "Nächster verfügbarer Slot"). If the spec is silent on presets, **propose** at least one ASAP recommendation back to the user during Step 1 (interview) rather than defaulting to none. The bar to ship without recommendations is "the user explicitly said no", not "the user didn't bring them up".

Don't invent recommendations the user hasn't agreed to — but don't pre-decline them either. Nudge.

When the spec **does** call for a recommendation:

- Match the preset's `optionId` to one of your `pickupOptions` / `deliveryOptions` entries.
- For a preset that references a `timewindow-fixed` option, include explicit `windowFrom` / `windowTo` HH:mm strings matching the option's `timewindowFixed` window. (Same Rule M6 as multi-stop — see `multistopp-scheduling.md`.)
- For a 2-stop product, the preset `presets[]` array typically has 2 entries (stopIndex 0 and 1) with the same `optionId` and matching dates derived from `earliestPickup + minRuntime`.

If recommendations are a v1 ask, the multi-stop file's Working Brick Template at the bottom shows the full preset shape and date math; the 2-stop case is the same code with `stops.length === 2` (no middle stops, no Rule M2/M3 dance).

## Quick checklist

Before publishing a 2-stop scheduling brick, walk this list:

- [ ] `earliestPickup` is computed via `getNextBookableTime(..., disabledWeekdays, operatingHours)` — no hardcoded weekday math.
- [ ] If the product has a same-day cutoff (Recipe 2), the cutoff hour is in code, the past-cutoff branch slides pickup to tomorrow, and `latestPickup` is set only when the spec wants a tight cap.
- [ ] `minRuntime = routeDuration + buffers` (loading time, ferry time, long-route buffer). The buffer computation is grounded in the spec, not invented.
- [ ] `maxRuntime` is set explicitly for short-haul products that must never spill multi-day; left `undefined` for long-haul.
- [ ] `pickupOptions` / `deliveryOptions` cover the granularities the spec named — typically `time` (Fixtermin) + one or two `timewindow-fixed` tiles. `sameDayCutOffTime` is set on each tile when the option should hide same-day past a certain hour.
- [ ] `operatingHours`, `disabledWeekdays`, `otherOfferSelectedText` are read from `input.product` and passed through unchanged.
- [ ] `recommendations[]` reflects the named presets in the spec, OR — if the spec was silent — you proposed at least one ASAP recommendation to the user before defaulting to none. Empty `recommendations[]` is a result of an explicit user decline, not a default.
- [ ] If the brick reads DataPools (lead times, ZIP-rating), the brick's `dataPools: string[]` field lists those pool IDs — see `references/brick-authoring.md` § "Brick metadata fields" or `data.<name>` will be `undefined` at runtime.
