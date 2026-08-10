# Brick Authoring

The reference for writing the TypeScript that lives in `ProductBrick.payload`. Read when you're about to draft brick code.

## The execution model

Brick code runs in an isolated environment (an isolated server-side sandbox in production, in-process for the testing framework). The runtime:

- Wraps your code as `export default ${tsCode}` and transpiles via `typescript.transpileModule()` to ES2019 CommonJS — no type-checking, just syntax. Your `satisfies XxxFunction` clauses are stripped.
- Wraps the transpiled code in a `Function` constructor.
- Injects `utils`, `input`, `data`, and (where applicable) `context` as parameters.
- **Freezes time** to the test's `simulatedAt` epoch second. `Date.now()` and `DateTime.now()` are pinned. `setTimeout`/`setInterval` are not faked.
- Awaits the returned promise (or sync value).

Hard restrictions:

- **No `import` or `require`.** Every dependency comes through the `utils` parameter.
- **No filesystem, no `process.env`, no Node built-ins.** The server-side sandbox enforces this; in-process tests will let you trip these and then production will fail.
- **First and last lines of `payload` are reserved** for the function signature wrapper. Operators see this in the editor as locked lines. The middle is yours.

## Brick metadata fields you'll actually fill out

Beyond `payload`, every soft-save body for a brick has a small set of top-level fields the agent has to populate. Don't lecture about types documented elsewhere — these are the fields that come up every single time.

| Field         | What to put there                                                                                                                                                                                                                                                                                                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | Operator-facing brick name in the brick library. Match the tenant's own naming scheme — many tenants prefix every brick with the product and the aspect it covers (e.g. `Express Grundpreis`, `Express Fähren-Zuschlag`).                                                                                                                                                                                                |
| `description` | **Detailed prose, 2-4 sentences, in the tenant's working language.** German for German-speaking tenants. Well-authored brick descriptions average 150-300 chars of fluent prose — they double as the brick library's knowledge base, so they need to explain what the brick does, which DataPools it reads, and any non-obvious assumption. Operators search descriptions when picking a brick. |
| `type`        | One of `"context"`, `"feasibility"`, `"pricing"`, `"scheduling"`. Determines the function signature.                                                                                                                                                                                                                                                                                        |
| `payload`     | The function source, **as a string** (JSON-stringify the TS code). The brick editor stores `payload` as text, not as a parsed AST — see P3 in `rest-endpoints.md` for the exact stringification.                                                                                                                                                                                            |
| `dataPools`   | `string[]` of **DataPool ids** this brick reads via `data.<name>`. **Deprecated** in favour of runtime loading (`await utils.dataPools.getDataPoolsByNames([...])`) but still required in the request — pass `[]` when the brick uses no preloaded pools. For a brick that does use the legacy `data.<name>` path, list every DataPool it references (omitting an id makes `data.<name>` resolve to `undefined`). For new bricks, prefer the runtime path and keep this `[]`. |
| `infoHint`    | **Scheduling bricks only**, optional. Localized (`{ en, de }`), ≤200 chars. Shown beside the Time-Wizard to explain a scheduling constraint to the operator. Omit for the other three brick types. |
| `createdBy`   | Operator user id who authored this version. Required by the schema. Use the current operator's id, not a service account id, so the brick history shows who changed what.                                                                                                                                                                                                                   |

> **Brick shells are created over REST with an API key.** `POST /v5/product-bricks` creates an empty brick of a given `type`; `POST /soft-save/product-bricks` + `/hard-save/product-bricks` then fill and commit its `payload`. A brick's `type` is immutable — the REST flow edits payload/metadata, never the type — so you still can't turn a `context` shell into a `feasibility` one. Before proposing a brick split, if you're adding to an existing product, read its current `productBricks[]` (via `GET /v5/products/{id}/{validAt}`) and each brick's `type`, so you don't re-create a shell you already have. Manifest one `POST /v5/product-bricks` per missing shell. The only halt condition is the user insisting on reusing a specific existing brick whose `type` doesn't match the slot you need — that's a re-scope conversation, not a blocker.

## Function signatures

Each of the four brick types has a strict signature. You can include `satisfies` for editor type-hints — `transpileModule()` strips it before runtime:

```ts
// CONTEXT — exactly one per product, runs first
(async (utils, input, data) => {
  return {
    isFeasible: true, // false short-circuits the whole product
    isRequestable: true, // optional — overrides Product.isRequestable
    errors: { reason: "…" }, // optional structured errors when isFeasible=false
    messages: [{ level: "info", text: { en: "…", de: "…" } }],
    result: {
      // arbitrary object passed to feasibility/pricing/scheduling
      route,
      distanceMeters,
      durationSeconds /* … */,
    },
  };
}) satisfies ContextFunction;

// FEASIBILITY — 1..N per product, AND-combined
(async (utils, input, data, context) => {
  return {
    isFeasible: true,
    isRequestable: true, // most-restrictive across bricks wins
    errors: { distanceTooFar: 850 },
    messages: [{ level: "warning", text: { en: "…", de: "…" } }],
  };
}) satisfies FeasibilityFunction;

// PRICING — 0..N per product, line items concatenated
(async (utils, input, data, context) => {
  return [
    {
      type: "base",
      subtype: "base",
      name: "Grundpreis",
      amount: 4900,
      count: 1,
      vatPercentage: 19,
    },
    {
      type: "item",
      subtype: "distance",
      name: "Entfernung",
      amount: 250,
      count: 12,
      vatPercentage: 19,
    },
    {
      type: "discount",
      subtype: "loyalty",
      name: "Treuerabatt",
      amount: -500,
      count: 1,
      vatPercentage: 19,
    },
  ];
}) satisfies PricingFunction;

// SCHEDULING — exactly one per product, builds the wizard
(async (utils, input, data, context) => {
  return utils.scheduling.buildSchedule({
    timezone: "Europe/Berlin",
    stops: [
      /* per-stop config */
    ],
    selections: input.request.scheduleSelections ?? [],
    recommendations: [
      /* one-click presets */
    ],
  });
}) satisfies ScheduleFunction;
```

## Emitting Product Metrics

Product Metrics are display-only badges (`{ title: Localization, value: string }`) that surface on the Offer and Order and in the TransportComposer — see `product-anatomy.md` § "Product Metrics" for the full concept. Any brick can emit them; emission is **backward-compatible**, so add metrics only where the product actually needs a badge (Distance/Duration are the common ones).

`value` is a **pre-formatted string** ("142 km", "3 h 20 min") — not a number, and there is no `icon` field. Typing `value` as a number or adding `icon` fails the server-side TS validator (`BRICK_PAYLOAD_INVALID`).

The four brick types opt in differently:

```ts
// CONTEXT / FEASIBILITY — add an optional `metrics` array to the existing result object.
(async (utils, input, data) => {
  return {
    isFeasible: true,
    result: { /* … */ },
    metrics: [
      { title: { en: "Distance", de: "Entfernung" }, value: "142 km" },
    ],
  };
}) satisfies ContextFunction;

// PRICING — return the OBJECT form instead of a bare LineItem[] to add metrics.
(async (utils, input, data, context) => {
  return {
    lineItems: [
      { type: "base", subtype: "base", name: "Grundpreis", amount: 4900, count: 1, vatPercentage: 19 },
    ],
    metrics: [
      { title: { en: "Distance", de: "Entfernung" }, value: "142 km" },
      { title: { en: "Duration", de: "Dauer" }, value: "3 h 20 min" },
    ],
  };
}) satisfies PricingFunction;

// SCHEDULING — return the OBJECT form instead of a bare Schedule to add metrics.
(async (utils, input, data, context) => {
  return {
    schedule: utils.scheduling.buildSchedule({ /* … */ }),
    metrics: [
      { title: { en: "Delivery window", de: "Lieferfenster" }, value: "Mo–Fr 08–18" },
    ],
  };
}) satisfies ScheduleFunction;
```

**Merge semantics matter when two bricks emit the same title.** The calculator merges metrics context → feasibility → pricing → schedule, keyed by `title`, **last wins**. So if both the context and pricing brick emit "Distance", the pricing brick's value is the one the customer sees. Compute a metric in exactly one brick unless you deliberately want a later phase to override an earlier one.

Metrics are **not** asserted by ProductTestCases (`ProductRunOutput` has no top-level `metrics`). Verify them by reading `Offer.metrics` off a `/products/calculate` or `/products/{id}/execute` response — treat that as manual UAT, not an on-platform test assertion.

## Common server-side TS-validator failures

Three TS-validator failures come up repeatedly — they're cheap to avoid up front but expensive to debug after a 400. The skill's structured one-line hints catch them, but you can short-circuit the round-trip entirely by writing the brick payload defensively.

### 1. Don't over-annotate inline closure parameters with `: number` when the source value is a branded type

`utils.loads.totalWeight()` returns a `Weight`-branded number. Reducing/mapping over loads with an explicit `: number` annotation on the closure parameter triggers `Type 'Weight' is not assignable to type 'number'` under `strict: true`.

```ts
// Wrong — Weight-branded type rejects : number annotation
const totalWeight = loads.reduce((sum: number, l: { weightKg: number }) => sum + l.weightKg, 0);

// Right — let satisfies <FnType> propagate the typing; no inline annotations
const totalWeight = loads.reduce((sum, l) => sum + l.weightKg, 0);

// Or use the helper — it returns a properly-typed Weight
const totalWeight = utils.loads.totalWeight(loads);
```

The general rule: `satisfies <FnType>` only types the OUTER arrow's parameters. For inline closures, prefer **no annotation** (let TS infer from the array element's brand) over **wrong annotation** (`: number` clashing with a brand).

### 2. `utils.dateTime.DateTime.toISODate()` returns `string | null`

Luxon's `toISODate()` returns `null` when the DateTime is invalid. If you flow that into a recommendation preset's `date: string` field the validator rejects it.

```ts
// Wrong — toISODate(): string | null leaks into recommendation.date: string
const today = utils.dateTime.DateTime.now().setZone("Europe/Berlin");
return [{ id: "rec-today", date: today.toISODate(), /* … */ }]; // TS error

// Right — coerce once and reuse
const todayIso = today.toISODate() ?? "";
return [{ id: "rec-today", date: todayIso, /* … */ }];
```

If you're paranoid about an empty-string sentinel ever shipping to production, gate the recommendation list on `today.isValid` and short-circuit early.

### 3. Runtime `DangerousGood` field naming differs from `scripts/calculate-helpers.mjs` `load()` wire format

The runtime `ProductRequestLoad.dangerousGood` schema uses `unNumber`, `packagingGroup`, `classificationCode`, `transportCategory`. The `load()` helper in `scripts/calculate-helpers.mjs` accepts shorter wire-format keys (`un`, `class`, `packagingGroup`) for compatibility with one of the older serialization shapes. **Brick code that reads `load.dangerousGood.*` must use the runtime field names.**

```ts
// Right — runtime field names in brick code
const isHazmat = (load.dangerousGood?.unNumber ?? "") !== "" &&
                 load.dangerousGood?.packagingGroup !== "-";
```

`utils.loads.hasDangerousGoods(loads)` is the safe shortcut — it encapsulates the field-name choice. **Caveat:** the helper's TypeScript signature requires `loads[i].type: string`, but the runtime `ProductRequestLoad.type` is optional. If TS rejects `utils.loads.hasDangerousGoods(loads)` with an "Property 'type' is missing" error, fall back to the explicit field check above (or pass `loads as any[]` if you need to keep using the helper without ts-fix-it churn).

## The `context` parameter — the single most-tripped-over rule

For **feasibility, pricing, and scheduling** bricks, the 4th argument `context` is the **`result` object** that the context brick returned, NOT the full `ContextFunctionResult` envelope. The runner passes `context.result`.

So if your context brick returns:

```ts
return {
  isFeasible: true,
  result: {
    route,
    distanceMeters,
    durationSeconds,
    totalWeightKg,
  },
};
```

…then in feasibility/pricing/scheduling you read `context.distanceMeters` directly (NOT `context.result?.distanceMeters`):

```ts
const distanceMeters = Number(context?.distanceMeters ?? 0);
const km = Math.ceil(distanceMeters / 1000);
```

Always optional-chain. The context brick can be edited later, and a downstream brick crashing on `Cannot read properties of undefined` returns "unavailable" with no useful error at the calculate API surface.

For nested data, the canonical pattern nests under `result.context`:

```ts
// context brick
return {
  isFeasible: true,
  result: { route, context: { class: feasibleClass, classIndex: 2 } },
};

// pricing brick reads
const id = context.context.class.id;
const route = context.route;
```

## Pattern: pick a vehicle class once in context, share it

The single most-reused inter-brick coupling in fleet products: nearly every non-base brick reads `context.context.class.id` or `context.context.classIndex`. The context brick parses the vehicle-class DataPool, iterates candidates, picks the **first feasible** class, and exposes both `class` (the full row) and `classIndex` (its positional index, used by surcharge bricks for `matrix[classIndex]` lookups).

```ts
// CONTEXT brick — choose one class, expose it to the rest of the product
(async (utils, input, data) => {
  const classSchema = utils.tools.z.object({
    name: utils.tools.z.string(),
    id: utils.tools.z.string(),
    capacityWidth: utils.tools.z.coerce.number(),
    capacityLength: utils.tools.z.coerce.number(),
    capacityHeight: utils.tools.z.coerce.number(),
    capacityWeight: utils.tools.z.coerce.number(),
    transportMode: utils.tools.z.literal("truck"),
    emptyWeight: utils.tools.z.coerce.number(),
    vehicleHeight: utils.tools.z.coerce.number(),
    vehicleSpeedCapKmh: utils.tools.z.coerce.number(),
  });

  const sheet = data.vehicleClasses_25FF["data"];
  const classes = utils.dataPools.parseObjectsFromSheetRows(
    classSchema,
    sheet,
    { startColumn: 0, endColumn: 4 },
    [0, 13]
  );

  const maxTourWeight = utils.loads.maxWeightForStopCountAndLoads(
    input.request.tour?.stops.length ?? 0,
    input.request.tour?.loads ?? []
  );

  // Iterate candidates in DataPool order. Pick the first that fits — the
  // operator orders the DataPool from cheapest/smallest to largest, so
  // first-fit is also cheapest-fit by convention.
  const feasibleClass = classes.find((c) => {
    const weightOk = maxTourWeight <= c.capacityWeight;
    const heightsOk = (input.request.tour?.loads ?? []).every(
      (l) => l.height <= c.capacityHeight
    );
    const loadPlanFits = utils.loads.calculateLoadPlan(
      c.capacityWidth,
      c.capacityLength,
      input.request.tour?.loads ?? []
    ).doesFit;
    return weightOk && heightsOk && loadPlanFits;
  });

  if (!feasibleClass) return { isFeasible: false, result: {} };

  return {
    isFeasible: true,
    result: {
      // any other context (route, distance, etc.) goes here…
      context: {
        class: feasibleClass,
        classIndex: classes.map((c) => c.id).indexOf(feasibleClass.id),
      },
    },
  };
}) satisfies ContextFunction;
```

Downstream bricks then read `context.context.class.id` for class-keyed DataPool lookups (`prices[context.context.class.id]`) and `context.context.classIndex` for positional row/column lookups in surcharge tables (`miscData[context.context.classIndex]`). Always optional-chain — `context?.context?.class?.id`.

## The `utils` API

Every brick gets a `utils` object. Treat it as your standard library.

### `utils.route`

- `buildRouteRequest(points, routingOptions?, maxTotalLoadWeight?)` — assemble a routing-engine request from geocoded points (`stops.map(s => s.geocoded)`). `routingOptions` defaults to `{ transportMode: "car" }`.
- `calculateRoutes(routerRequests[])` — async; calls the routing engine over the network. Use only in context bricks (expensive).
- `getVehicleSectionDistanceSum(sections)` — meters of vehicle-driven distance. **Takes the sections array** (`route.routes[0].sections`), not the response.
- `getTotalRouteDuration(route)` — seconds. **Takes a `HereRoute`** (`route.routes[0]`), not the sections array. Asymmetric on purpose; easy to mix up.
- `getTransitSections(route)`, `groupRouteSectionsForWaypoints(sections, ...)` — for sectioning the route by waypoint.

> **Some geo helpers are NOT exposed to bricks.** `calculateDistance` (Haversine), `routeToPositions`, `routeSectionToPositions`, `convertMultiLineStringToLatLng`, `calculateBounds`, and `getTotalDurationForSections` exist as internal utilities but are **not** members of the injected `utils` surface. Calling `utils.route.calculateDistance(...)` will throw at runtime. If you need straight-line distance, do it yourself (4 lines of Haversine) or rely on `getVehicleSectionDistanceSum` over a real route.

#### Routing: `ConditionalWaypoint` and `avoidCountries`

When the routing engine's default routing won't pick the ferry / tunnel / corridor you want, force it via `routingOptions.conditionalWaypoints` and `routingOptions.avoidCountries`. The `ConditionalWaypoint` schema supports three condition kinds:

```ts
// 1. origin-country — applies when the route's origin is in matchCountries.
//    The optional excludeCounterpartCountries skips the rule when the
//    destination is also in that list (so DNK→DNK doesn't get a ferry waypoint).
{ type: "origin-country", matchCountries: ["DNK"], excludeCounterpartCountries: ["DNK", "SWE", "NOR"] }

// 2. destination-country — symmetric on the destination.
{ type: "destination-country", matchCountries: ["GBR"], excludeCounterpartCountries: ["GBR"] }

// 3. origin-destination-country — both ends specified, no counterpart exclusion.
{ type: "origin-destination-country", originCountries: ["SWE", "NOR"], destinationCountries: ["DNK"] }
```

`avoidCountries: string[]` excludes countries from the corridor unless they are origin or destination (e.g. `["CHE"]` to avoid Swiss tolls when not needed).

A full ferry-routing payload — 8 conditional waypoints covering DNK ⇄ central, GBR ⇄ continent, SWE/NOR ⇄ continent, DNK ⇄ SWE/NOR — passed into `buildRouteRequest`:

```ts
const conditionalWaypoints = [
  // Von GBR
  {
    condition: {
      type: "origin-country",
      matchCountries: ["GBR"],
      excludeCounterpartCountries: ["GBR"],
    },
    waypoints: [{ latitude: 51.09699, longitude: 1.15538 }],
  },
  // Von Dänemark nach Zentraleuropa
  {
    condition: {
      type: "origin-country",
      matchCountries: ["DNK"],
      excludeCounterpartCountries: ["DNK", "SWE", "NOR"],
    },
    waypoints: [{ latitude: 54.65083, longitude: 11.34617 }],
  },
  // Von SWE/NOR nach Zentraleuropa (two ferry hops)
  {
    condition: {
      type: "origin-country",
      matchCountries: ["SWE", "NOR"],
      excludeCounterpartCountries: ["DNK", "SWE", "NOR"],
    },
    waypoints: [
      { latitude: 56.0417, longitude: 12.68771 },
      { latitude: 54.65083, longitude: 11.34617 },
    ],
  },
  // Von SWE/NOR nach DNK
  {
    condition: {
      type: "origin-destination-country",
      originCountries: ["SWE", "NOR"],
      destinationCountries: ["DNK"],
    },
    waypoints: [{ latitude: 56.0417, longitude: 12.68771 }],
  },
  // Nach GBR / Nach DNK / Nach SWE+NOR / Von DNK nach SWE+NOR — symmetric counterparts on destination side.
];

const routeRequest = utils.route.buildRouteRequest(
  input.request.tour.stops.map((s) => s.geocoded),
  {
    transportMode: feasibleClass.transportMode,
    avoidCountries: ["CHE"],
    conditionalWaypoints,
    emptyWeight: feasibleClass.emptyWeight,
    vehicle: {
      /* … */
    },
  },
  maxTourWeight
);
```

Build the `conditionalWaypoints` array in the **context brick** before calling `calculateRoutes`. The route returned to downstream bricks already accounts for the forced waypoints — no extra handling needed in feasibility/pricing.

### `utils.dataPools`

- `getDataPoolsByNames(names: string[])` — async; preferred runtime accessor. **Bindings are keyed by `DataPool.name`**, not by id or any other key. Renaming a DataPool breaks every brick that references the old name — there is no `id`-based fallback in production code today.
- `getSheetColumns(sheet, range, columnIndex | columnRange)`, `getSheetRows(sheet, range, rowIndex | rowRange)` — extract typed columns/rows. Both accept `{ startRow, endRow, parser? }` / `{ startColumn, endColumn, parser? }`. **Always pass an explicit `endRow`/`endColumn`** — sheets are zero-padded to a fixed shape on save, so naïve `.length` walks empty trailing cells.
- `parseObjectsFromSheetRows(zodSchema, sheet, columnRange, rowRange)` — turn a sheet into `{ col: value }` objects validated by a Zod schema. Canonical access pattern for column-oriented config tables (see § DataPool real-world shapes).
- `matrixToJson(data)` — single-arg. Takes a `string[][]` where **column 0 is the keys** and **each subsequent column is one object's values**. Returns an array of `{ [key]: value }` objects, one per non-key column. Don't pass row indices — extra args are silently ignored, but the API really does take only the sheet.
- `getDataPoolDimensions(payload)` — sparse-pool-safe dimensions.

> **Storage is string-only.** A `Sheet` is `string[][]` at the schema level — every value, including numbers and booleans, is stored as a string. The `parser: parseInt` / `parser: parseFloat` options on `getSheetColumns`/`getSheetRows` do the casting; without them, `"0"` from a sheet will not equal `0` in JS and your feasibility brick will silently let through the wrong cases. When in doubt, log a sample row and check `typeof`.

<!-- markdownlint-disable-next-line MD028 -->

> **Deprecated id-linking still required.** A brick reads DataPools by name (`data.<dataPoolName>`), but the runtime resolver also requires the brick's top-level `dataPools: string[]` field to list the **DataPool ids** it depends on. This is deprecated but not yet migrated — omit an id and `data.<name>` resolves to `undefined`. See § "Brick metadata fields you'll actually fill out" below.

## DataPool real-world shapes

Real-world DataPool payloads show three recurring shapes. Match yours to one of these before reaching for a custom parser.

### Column-oriented config table (vehicle classes)

`vehicleClasses` has one sheet `data`. **Row 0 is property names** (`name, id, capacityWidth, capacityLength, capacityHeight, capacityWeight, transportMode, emptyWeight, vehicleCategory, vehicleType, vehicleWidth, vehicleLength, vehicleHeight, vehicleSpeedCapKmh, vehicleAxleCount, heightAboveFirstAxle, weightPerAxle, engineSizeCc, vehicleWeightClass`). **Each column 1..N is one vehicle class** (`van`, `boxvan`, `rigid`, `tractor-trailer`). Read with `parseObjectsFromSheetRows` + a Zod schema:

```ts
const classSchema = utils.tools.z.object({
  name: utils.tools.z.string(),
  id: utils.tools.z.string(),
  capacityWidth: utils.tools.z.coerce.number(),
  capacityLength: utils.tools.z.coerce.number(),
  capacityHeight: utils.tools.z.coerce.number(),
  capacityWeight: utils.tools.z.coerce.number(),
  transportMode: utils.tools.z.literal("truck"),
  emptyWeight: utils.tools.z.coerce.number(),
  vehicleCategory: utils.tools.z
    .enum(["lightTruck", "tractor"])
    .optional()
    .or(utils.tools.emptyStringToUndefined),
  vehicleHeight: utils.tools.z.coerce.number(),
  vehicleSpeedCapKmh: utils.tools.z.coerce.number(),
});

const sheet = data.vehicleClasses_25FF["data"];
const classes = utils.dataPools.parseObjectsFromSheetRows(
  classSchema,
  sheet,
  { startColumn: 0, endColumn: 4 }, // cols 0..4 = 4 vehicle classes
  [0, 13] // properties on rows 0..13
);
```

Note the suffix (`_25FF`): when a DataPool is created from an upload the operator may end up with a generated suffix that becomes part of the canonical `name`. Bricks reference `data.vehicleClasses_25FF`, not `data.vehicleClasses`. Don't strip suffixes — copy the name verbatim.

### Country × country price matrix

`kilometerPrices` has **one sheet per vehicle class** (`van`, `boxvan`, `rigid`, `tractor-trailer`). Each sheet is a country×country price matrix. Look up by `indexOf` against a parallel country-list DataPool:

```ts
const countries = utils.dataPools.getSheetColumns(
  data.countryList_ZWTZ["countries"],
  { startRow: 0, endRow: 20 },
  0
)[0];
const oIdx = countries.indexOf(originCC);
const dIdx = countries.indexOf(destCC);

const matrix = utils.dataPools.getSheetColumns(
  data.kilometerPrices_YJSW[classId],
  { startRow: 1, endRow: 21, parser: parseFloat },
  [1, 21]
);
const kmPrice = matrix[oIdx][dIdx];
```

`oIdx === -1` is your unknown-country signal — return `[]` from a pricing brick (falls through to "request" mode) or flip `isFeasible: false` from a feasibility brick.

### Row-keyed multi-table "misc" sheet

`miscData` has one sheet `data` that stuffs four unrelated tables on four rows: row 0 = `Fuel Floater` (single cell), row 1 = `Minimum Prices` per class, row 2 = `Duration Multipliers` per class, row 3 = `Loading Times` per class. **Operators do this often — multiple unrelated tables on one sheet, keyed by row label.** Read each as a row-slice:

```ts
const misc = data.miscData_AB12["data"];
const fuelFloaterPct = parseFloat(
  utils.dataPools.getSheetRows(misc, { startColumn: 1, endColumn: 1 }, 0)[0][0]
);
const minPriceByClass = utils.dataPools.getSheetRows(
  misc,
  { startColumn: 1, endColumn: 4, parser: parseFloat },
  1
)[0]; // [van, boxvan, rigid, tractor]
const minPrice = minPriceByClass[classIndex];
```

The `classIndex` here is the same positional index returned by the context brick (see § "Pattern: pick a vehicle class once in context" below) — that's how surcharge bricks line up with the misc table without re-parsing the vehicle-class DataPool.

### `utils.loads`

- `hasDangerousGoods(loads)` — boolean check.
- `maxWeightForStopCountAndLoads(stopCount, loads)` — max simultaneous weight at any stop.
- `calculateLoadPlan3DsForContainers(loads, containers)` — async; 3D bin-packing via the load-planning engine.
- `getLoadPlanExtents(loadPlan)` — bounding-box dimensions of placed loads.
- `doesLoadPlanFit(loadPlan)` — single-arg boolean. Returns `true` iff `loadPlan.unplacedLoadIds.length === 0`. "Fit" means the load-planning engine managed to place every load — a partial fit returns `false`. Don't pass a container; the function ignores extra args, but the contract is one parameter.

### `utils.scheduling`

- `buildSchedule(params)` — primary scheduling API. `params.now` is auto-injected; you do not pass it. Pass `{ timezone, stops, selections?, recommendations? }`.
- `generateStopSchedule(params)` — lower-level per-stop builder. Returns a single `StopSchedule` rather than the full config; useful only when you need to compute one stop's `availableDates`/`disabledDates`/`options` outside `buildSchedule` (e.g. you stitch stops together yourself, or you reuse the same stop computation in two products). 99% of bricks should call `buildSchedule` and let it call this internally — reach for `generateStopSchedule` only when `buildSchedule`'s envelope is genuinely in the way.

### `utils.dateTime`

- `DateTime` — Luxon class. Use this, not `new Date()`. Time is frozen to `simulatedAt`.
- `Duration` — Luxon Duration.
- `getNextBookableDate(startEpochSec, bookingBuffer, holidays)` — next valid calendar day.
- `getNextBookableTime(startEpochSec, timeWindows, duration, bookingBuffer)` — next valid timestamp inside operating hours.

### `utils.conversions`

- `kmhToMetersPerSecond(kmh)` — convert km/h → m/s. The routing engine's vehicle speed caps (`vehicleSpeedCapKmh` on a vehicle class) are stored in km/h for human readability, but `buildRouteRequest` passes speed values to the routing engine in m/s. When forwarding a class's speed cap into routing options, run it through this helper rather than dividing by 3.6 inline.

### `utils.tools`

- `z` — Zod. Use `utils.tools.z.object({...})` for schema validation. The whole Zod surface is available; `utils.tools.z.coerce.number()` is especially useful since DataPool sheets are string-only.
- `emptyStringToUndefined(value)` — Zod transformer that turns `""` into `undefined`. Most useful as the right-hand side of `.or(...)` on optional schema fields fed by DataPool cells: an unfilled cell comes through as `""`, which would otherwise fail an `.optional().enum([...])` schema. See the `vehicleCategory` field in the vehicle-class schema below for the canonical use.

## The `input` shape — `ProductRequest`

The `ProductRequest` shape. Most-used fields:

```ts
input.request.tour?.stops; // ProductRequestStop[] — each has address (with zipCode!) + geocoded
// Country checks: read `stop.geocoded?.address?.countryCode` (ISO 3166-1 alpha-3, set by the
// geocoder) rather than `stop.address.country` — the latter carries whatever the booking
// form submitted, which may be a display name instead of a code.
input.request.tour?.loads; // ProductRequestLoad[] — pickupStop / dropoffStop, totalWeight, etc.
input.request.tour?.extras; // ExtraType[] — opt-in extras the customer chose
input.request.shipmentProperties; // PropertyRecord — custom fields per shipment
input.request.tourProperties; // PropertyRecord — custom fields on the tour
input.request.shipper; // tenant info (ShipperEntity, optional)
input.request.carrier; // carrier info if known
input.request.vehicle; // vehicle if assigned
input.request.scheduleSelections; // user-selected schedule from the wizard, when re-running
input.request.schedule; // pickup/dropoff windows when bypassing the wizard
```

**Field-naming gotchas (easy to get wrong):**

- The address field is `zipCode`, NOT `postalCode`.
- Loads in `ProductRequest` use `pickupStop` / `dropoffStop` (zero-based indices). The synthetic transport you submit to `/products/calculate` uses `pickupStopIndex` / `dropoffStopIndex` (different field names!) — see `references/rest-endpoints.md` § "TransportForProducts payload traps".
- `load.totalWeight` is a branded `Weight` type. At runtime it's a plain number. `Number(load.totalWeight)` works; bare arithmetic also works because TypeScript only flags it at compile time and brick code is transpiled without type-checking.

## LineItem schema

```ts
type LineItem = {
  type: "base" | "item" | "discount"; // sort order in the breakdown
  subtype: string; // REQUIRED — operator-internal label (e.g. "base", "distance", "fuel")
  name: string; // customer-facing string. NOT Localization. Pick one language for v1.
  amount: number; // cents, signed (negative for discounts)
  count: number; // multiplier — total = amount * count
  vatPercentage: number | null; // VAT percentage (e.g. 19 for DE). NOT `vat`.
  amountType?: "percentage" | "fixed"; // optional, defaults to "fixed"
  voucher?: string; // optional voucher reference
  description?: string; // optional description (trim().min(1) if present)
};
```

**Common slip-ups:**

- Writing `vat: 19` instead of `vatPercentage: 19` → 4xx-equivalent: bricks return invalid line items, calculate returns "unavailable".
- Writing `name: { en: "Distance", de: "Entfernung" }` instead of plain string → schema rejects.
- Forgetting `subtype` → schema rejects (it's required, not optional).

Cents, not euros. €49.00 base = `amount: 4900, count: 1`.

## Worked examples — five verified brick payloads

These brick payloads produced a fully green set of test cases for an express courier product. They're verified against the real schemas. Adapt to your spec.

### Context — route + distance + duration + total weight

```ts
(async (utils, input, data) => {
  const stops = input.request.tour?.stops ?? [];
  if (stops.length < 2) {
    return {
      isFeasible: false,
      isRequestable: true,
      errors: { tooFewStops: stops.length },
      messages: [
        {
          level: "error",
          text: {
            en: "At least two stops (pickup + delivery) are required.",
            de: "Mindestens zwei Stopps (Abholung + Zustellung) sind erforderlich.",
          },
        },
      ],
      result: {},
    };
  }

  const points = stops.map((s) => s.geocoded);
  const routeRequest = utils.route.buildRouteRequest(points, {
    transportMode: "car",
  });
  const [route] = await utils.route.calculateRoutes([routeRequest]);

  const distanceMeters = utils.route.getVehicleSectionDistanceSum(
    route.routes[0].sections
  );
  const durationSeconds = utils.route.getTotalRouteDuration(route.routes[0]);

  const loads = input.request.tour?.loads ?? [];
  const totalWeightKg = loads.reduce(
    (sum, l) => sum + Number(l.totalWeight),
    0
  );

  return {
    isFeasible: true,
    isRequestable: true,
    result: { route, distanceMeters, durationSeconds, totalWeightKg },
  };
}) satisfies ContextFunction;
```

### Feasibility — service-area whitelist (Berlin postcodes)

```ts
(async (utils, input, data, context) => {
  const stops = input.request.tour?.stops ?? [];

  // Berlin postcode whitelist: 10xxx, 12xxx, 13xxx, plus Berlin-West 14050-14199.
  // Excludes Potsdam (14400+).
  const isInBerlin = (zip) => {
    if (!zip || typeof zip !== "string" || zip.length < 5) return false;
    const prefix2 = zip.slice(0, 2);
    if (prefix2 === "10" || prefix2 === "12" || prefix2 === "13") return true;
    if (zip.startsWith("14")) {
      const n = parseInt(zip, 10);
      if (Number.isFinite(n) && n >= 14050 && n <= 14199) return true;
    }
    return false;
  };

  const offending = [];
  stops.forEach((s, i) => {
    const zip = s.address?.zipCode ?? "";
    if (!isInBerlin(zip)) offending.push({ stopIndex: i, zipCode: zip });
  });

  if (offending.length > 0) {
    const zips = offending.map((o) => o.zipCode || "(missing)").join(", ");
    return {
      isFeasible: false,
      isRequestable: true,
      errors: { outOfArea: offending },
      messages: [
        {
          level: "error",
          text: {
            en: `Service area is Berlin city limits. Out-of-area postcode(s): ${zips}.`,
            de: `Bedient wird ausschließlich das Berliner Stadtgebiet. Außerhalb liegende PLZ: ${zips}.`,
          },
        },
      ],
    };
  }

  return { isFeasible: true, isRequestable: true };
}) satisfies FeasibilityFunction;
```

### Feasibility — per-shipment weight cap

```ts
(async (utils, input, data, context) => {
  const WEIGHT_CAP_KG = 30;
  const loads = input.request.tour?.loads ?? [];

  // Group loads by shipment (pickupStop -> dropoffStop pair) and sum weight.
  const shipmentWeights = {};
  for (const l of loads) {
    const key = `${l.pickupStop}->${l.dropoffStop}`;
    const w = Number(l.totalWeight) || 0;
    shipmentWeights[key] = (shipmentWeights[key] ?? 0) + w;
  }

  let max = 0;
  for (const k of Object.keys(shipmentWeights)) {
    if (shipmentWeights[k] > max) max = shipmentWeights[k];
  }

  if (max > WEIGHT_CAP_KG) {
    return {
      isFeasible: false,
      isRequestable: true,
      errors: {
        overWeight: { maxShipmentWeightKg: max, capKg: WEIGHT_CAP_KG },
      },
      messages: [
        {
          level: "error",
          text: {
            en: `Shipment weight ${Math.round(max)} kg exceeds the ${WEIGHT_CAP_KG} kg per-shipment limit.`,
            de: `Sendungsgewicht ${Math.round(max)} kg überschreitet die Grenze von ${WEIGHT_CAP_KG} kg pro Sendung.`,
          },
        },
      ],
    };
  }

  return { isFeasible: true, isRequestable: true };
}) satisfies FeasibilityFunction;
```

## Common feasibility gates

A checklist of inputs every feasibility brick should run through. Real-world products typically use 4-6 of these — the brick fails fast on the first one that trips. Order them cheap-check-first to keep test runs snappy.

| #   | Gate                          | Code shape                                                                                                                                                   | When                                           |
| --- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| 1   | **Countries supported**       | Whitelist DataPool. `if (![originCC, destCC].every((c) => supportedCountries.includes(c))) return infeasible` — check **every** stop's country, not just one | Almost always — first gate to evaluate         |
| 2   | **Per-package max weight**    | `loads.every(l => l.totalWeight / l.count <= cap)` — per-package, **not** per-load                                                                           | Weight-restricted services (couriers, parcel)  |
| 3   | **Total goods value cap**     | `tour?.netGoodsValue <= 25_000_000` — also feeds the insurance pricing brick downstream                                                                      | Express, high-value insured services           |
| 4   | **Dangerous goods**           | `if (utils.loads.hasDangerousGoods(loads ?? [])) return infeasible` (or route to a hazmat-specific brick)                                                    | Standard non-hazmat products                   |
| 5   | **Extras blocklist**          | `if (tour?.extras.includes("Liftgate")) return infeasible`                                                                                                   | When the product can't honor a requested extra |
| 6   | **Vehicle-class load fit**    | Cross-reference § "Pattern: pick a vehicle class once" — context already chose the class; here you just verify `context.context.class` exists                | Multi-class fleet products                     |
| 7   | **Transit-section blocklist** | `utils.route.getTransitSections(context?.route)` → check each section's country / mode against a supported-transits DataPool                                 | Cross-border products, ferry-routed products   |
| 8   | **Time-of-day / cutoff time** | `if (now.hour >= 13) return infeasible` (or fall through to "next day") — read `now` via `utils.dateTime.DateTime.now()` so test-frozen time works           | Same-day services with hard cutoffs            |

Gate 5 is special: when the customer requests an extra (`Liftgate`, `Insurance`, `RigidBox`, etc.) but the product can't honor it, two patterns are valid: (a) flip `isFeasible: false`, or (b) keep the product feasible and let a pricing brick add a surcharge for the extra. Both patterns appear in production — e.g. `Liftgate` blocks; `Insurance` adds a surcharge.

A skeleton stitching gates 1-4 together:

```ts
(async (utils, input, data, context) => {
  const stops = input.request.tour?.stops ?? [];
  const loads = input.request.tour?.loads ?? [];

  // Gate 1: countries
  const supported = ["DEU", "AUT", "CHE", "FRA"];
  const countries = stops
    .map((s) => s.geocoded?.address?.countryCode)
    .filter(Boolean);
  const offending = countries.filter((c) => !supported.includes(c));
  if (offending.length > 0) {
    return {
      isFeasible: false,
      isRequestable: true,
      errors: { unsupportedCountries: offending },
    };
  }

  // Gate 2: per-package max weight
  const PACKAGE_CAP_KG = 1000;
  const pkgOk = loads.every(
    (l) => Number(l.totalWeight) / (l.count || 1) <= PACKAGE_CAP_KG
  );
  if (!pkgOk)
    return {
      isFeasible: false,
      isRequestable: true,
      errors: { perPackageWeightExceeded: PACKAGE_CAP_KG },
    };

  // Gate 3: total goods value cap
  const value = input.request.tour?.netGoodsValue ?? 0;
  if (value > 25_000_000)
    return {
      isFeasible: false,
      isRequestable: true,
      errors: { goodsValueOverCap: value },
    };

  // Gate 4: dangerous goods
  if (utils.loads.hasDangerousGoods(loads)) {
    return {
      isFeasible: false,
      isRequestable: true,
      errors: { dangerousGoodsNotSupported: true },
    };
  }

  return { isFeasible: true, isRequestable: true };
}) satisfies FeasibilityFunction;
```

### Pricing — base + per-km

```ts
(async (utils, input, data, context) => {
  const BASE_CENTS = 3900; // 39,00 EUR
  const PER_KM_CENTS = 150; // 1,50 EUR/km
  const VAT = 19;

  const distanceMeters = Number(context?.distanceMeters ?? 0);
  const distanceKm = Math.max(1, Math.ceil(distanceMeters / 1000));

  return [
    {
      type: "base",
      subtype: "base",
      name: "Grundpreis",
      amount: BASE_CENTS,
      count: 1,
      vatPercentage: VAT,
    },
    {
      type: "item",
      subtype: "distance",
      name: "Entfernung",
      amount: PER_KM_CENTS,
      count: distanceKm,
      vatPercentage: VAT,
    },
  ];
}) satisfies PricingFunction;
```

### Scheduling — fixed 2-hour windows + recommendations

```ts
(async (utils, input, data, context) => {
  const TZ = "Europe/Berlin";

  const t = (h, m) => ({ hour: h, minute: m, second: 0, millisecond: 0 });
  const buildOptions = () => [
    {
      id: "slot-08-10",
      granularity: "timewindow-fixed",
      label: { en: "08:00 – 10:00", de: "08:00 – 10:00 Uhr" },
      timewindowFixed: { from: t(8, 0), to: t(10, 0) },
    },
    {
      id: "slot-10-12",
      granularity: "timewindow-fixed",
      label: { en: "10:00 – 12:00", de: "10:00 – 12:00 Uhr" },
      timewindowFixed: { from: t(10, 0), to: t(12, 0) },
    },
    {
      id: "slot-12-14",
      granularity: "timewindow-fixed",
      label: { en: "12:00 – 14:00", de: "12:00 – 14:00 Uhr" },
      timewindowFixed: { from: t(12, 0), to: t(14, 0) },
    },
    {
      id: "slot-14-16",
      granularity: "timewindow-fixed",
      label: { en: "14:00 – 16:00", de: "14:00 – 16:00 Uhr" },
      timewindowFixed: { from: t(14, 0), to: t(16, 0) },
    },
    {
      id: "slot-16-18",
      granularity: "timewindow-fixed",
      label: { en: "16:00 – 18:00", de: "16:00 – 18:00 Uhr" },
      timewindowFixed: { from: t(16, 0), to: t(18, 0) },
    },
  ];

  const operatingHours = { from: t(8, 0), to: t(18, 0) };
  const disabledWeekdays = [0, 6]; // Sunday=0, Saturday=6

  const durationSeconds = Number(context?.durationSeconds ?? 1800);
  const transitSeconds = Math.max(900, durationSeconds + 600); // route + 10 min handling

  const now = utils.dateTime.DateTime.now().setZone(TZ);
  const findNextWeekday = (start) => {
    let d = start;
    while (d.weekday > 5) d = d.plus({ days: 1 });
    return d;
  };
  const todayLike = findNextWeekday(now);
  const tomorrowLike = findNextWeekday(todayLike.plus({ days: 1 }));

  const recommendations = [
    {
      id: "rec-same-day",
      scope: "global",
      label: {
        en: "Pickup today before 12:00 → delivery today afternoon",
        de: "Abholung heute vor 12:00 Uhr → Zustellung heute Nachmittag",
      },
      description: {
        en: "Same-day delivery when picked up before noon.",
        de: "Zustellung am selben Tag bei Abholung vor 12:00 Uhr.",
      },
      presets: [
        {
          stopIndex: 0,
          optionId: "slot-10-12",
          date: todayLike.toISODate(),
          windowFrom: "10:00",
          windowTo: "12:00",
        },
        {
          stopIndex: 1,
          optionId: "slot-14-16",
          date: todayLike.toISODate(),
          windowFrom: "14:00",
          windowTo: "16:00",
        },
      ],
    },
    // … add more recommendations
  ];

  return utils.scheduling.buildSchedule({
    timezone: TZ,
    stops: [
      { options: buildOptions(), operatingHours, disabledWeekdays },
      {
        options: buildOptions(),
        operatingHours,
        disabledWeekdays,
        transit: { durationSeconds: transitSeconds, anchor: "end" },
      },
    ],
    selections: input.request.scheduleSelections ?? [],
    recommendations,
  });
}) satisfies ScheduleFunction;
```

**Recommendation presets** must NOT reference `timewindow-flexible` options — `ScheduleConfig` rejects that. Use `timewindow-fixed` or `time` for any option you want to reference by `optionId`. Self-contained presets (no `optionId`) bypass this rule.

## Multi-stop scheduling — worked example (3-stop milk run)

> **STOP. If your product needs ASAP / "schnellstmöglich" recommendations OR has any `timewindow-fixed` option in a multi-stop flow, read `references/multistopp-scheduling.md` BEFORE this section.** That file documents 9 scheduling gotchas (transit-anchor inconsistency, intra-day-constraint trap, silent preset-dropping, wizard remount-on-recalc, etc.) and 7 brick coding rules (M1–M7) that this section's worked example does not cover. Skipping it has historically cost 4-5 publish→test→fail cycles per multi-stop product.

The 5 worked examples above are 2-stop (single-stop mode). For products on a `mode: "multi-stop"` TransportShape, scheduling needs N stops with `transit` constraints between consecutive pairs. The other 4 brick types (context / feasibility-area / feasibility-weight / pricing) from the canonical examples are already multi-stop tolerant: feasibility-weight groups loads by `(pickupStop, dropoffStop)`; the route-distance helpers sum across all vehicle sections of the full tour.

Example: a milk-run product where one truck does Pickup A → Drop A → Pickup B → Drop B (4 stops):

```ts
(async (utils, input, data, context) => {
  const TZ = "Europe/Berlin";
  const t = (h, m) => ({ hour: h, minute: m, second: 0, millisecond: 0 });
  const operatingHours = { from: t(7, 0), to: t(19, 0) };
  const disabledWeekdays = [0, 6];

  // Per-stop transit estimate from the route. route.routes[0].sections has
  // N-1 vehicle sections for an N-stop tour. groupRouteSectionsForWaypoints
  // returns the sections grouped per waypoint arrival.
  const sections = context?.route?.routes?.[0]?.sections ?? [];
  const transitDurations = sections
    .filter((s) => s.type === "vehicle")
    .map((s) => Number(s.summary?.duration ?? 600));

  const buildOptions = () => [
    {
      id: "morning",
      granularity: "timewindow-fixed",
      label: { en: "07:00 – 12:00", de: "07:00 – 12:00 Uhr" },
      timewindowFixed: { from: t(7, 0), to: t(12, 0) },
    },
    {
      id: "afternoon",
      granularity: "timewindow-fixed",
      label: { en: "12:00 – 19:00", de: "12:00 – 19:00 Uhr" },
      timewindowFixed: { from: t(12, 0), to: t(19, 0) },
    },
  ];

  const stopParams = (stopIndex) => ({
    options: buildOptions(),
    operatingHours,
    disabledWeekdays,
    // Stop 0 has no transit; subsequent stops anchor on previous stop's end.
    ...(stopIndex > 0
      ? {
          transit: {
            durationSeconds: Math.max(
              600,
              (transitDurations[stopIndex - 1] ?? 600) + 300
            ),
            anchor: "end",
          },
        }
      : {}),
  });

  const stops = (input.request.tour?.stops ?? []).map((_, i) => stopParams(i));

  return utils.scheduling.buildSchedule({
    timezone: TZ,
    stops,
    selections: input.request.scheduleSelections ?? [],
    recommendations: [
      {
        id: "rec-same-day-milk-run",
        scope: "global",
        label: {
          en: "All four stops in one day, morning + afternoon split",
          de: "Alle vier Stopps an einem Tag, Vor- und Nachmittag",
        },
        // One preset per stop; stopIndex maps 1:1 onto stops[].
        presets: stops.map((_, i) => ({
          stopIndex: i,
          optionId: i < 2 ? "morning" : "afternoon",
          date: utils.dateTime.DateTime.now()
            .setZone(TZ)
            .plus({ days: 1 })
            .toISODate(),
          windowFrom: i < 2 ? "07:00" : "12:00",
          windowTo: i < 2 ? "12:00" : "19:00",
        })),
      },
    ],
  });
}) satisfies ScheduleFunction;
```

Three things to internalize from this example:

- **Stop 0 has no `transit`** — the schema rejects it. Subsequent stops compute `transit` from the corresponding route section, plus a handling buffer.
- **`stops` array length is dynamic** — driven by `input.request.tour.stops.length`, not hardcoded. A multi-stop product handles 2, 3, or 7 stops with the same code path.
- **Recommendations.presets need ONE entry per stopIndex** the recommendation pre-fills. Skip stops the customer should still pick manually (presets are sparse-allowed).

This is **constructed from schema, not lifted from a live production brick** (the existing `ProductBrickMocks*.ts` only contain 2-stop scheduling examples). It validates against the buildSchedule schema; treat it as a starting template, run `/products/calculate` after every edit to confirm the wizard renders correctly.

## Pricing brick split — 1 base + N surcharges

> **Rule:** when a product has anything beyond a single flat-rate base, **split pricing into one base brick + one brick per surcharge**. Do not stack base + ferry + customs + insurance into one 200-line brick.

A typical express freight product is the canonical layout: 1 context + 1 feasibility + **4 pricing bricks** (base, ferry, customs, insurance) + 1 scheduling = 7 bricks. Each surcharge brick:

- Reads its own DataPool slice (`miscData[classIndex]`, country pair lookup, etc.).
- Returns `[]` when its condition doesn't apply — the line item simply doesn't appear.
- Owns one `subtype` — see the guidance taxonomy below. Subtype is operator-internal; the labels below are observed conventions, not a mandate.

Why this matters: pricing bricks get edited frequently (some tenants version a single base-pricing brick dozens of times). Splitting along concerns means a fuel-floater bump or a new ferry route does not touch the base brick — fewer regressions per change.

### Surcharge brick subtype taxonomy — guidance, not mandate

`subtype` is a free-form operator-internal label on each `LineItem`. The schema doesn't enforce a vocabulary, but downstream reporting and customer-facing line-item displays group on it, so consistency pays off.

The list below is what mature tenants use across their pricing bricks. **Use these values when they fit your case** — that keeps reports comparable across products and tenants. Coin a new subtype only when none of these match the surcharge's commercial meaning. There is no canonical set the skill enforces; this is a reuse hint.

| `subtype` (observed) | Used for                                                         |
| -------------------- | ---------------------------------------------------------------- |
| `base`               | The base freight line — typically exactly one per product        |
| `transit`            | Ferry passage / channel-tunnel / fixed transit cost              |
| `transit-baf`        | Bunker Adjustment Factor — fuel-cost-component on transit legs   |
| `customs-import`     | Import customs handling                                          |
| `customs-export`     | Export customs handling                                          |
| `insurance`          | Goods-value-percentage insurance line (often `vatPercentage: 0`) |
| `fuel`               | Fuel floater (when computed against the base, not the transit)   |
| `distance`           | Per-km surcharge that's separate from base                       |

When you do coin a new value, follow the existing kebab-case pattern (`tariff-zone-3`, `weekend-surcharge`) so it groups cleanly alongside the observed set.

Each surcharge brick's skeleton:

```ts
(async (utils, input, data, context) => {
  // Gate: does this surcharge apply at all?
  const stops = input.request.tour?.stops ?? [];
  const transits = utils.route.getTransitSections(context?.route);
  if (!transits.some((t) => t.type === "ferry")) return [];

  // Compute amount from DataPool, classIndex, route, etc.
  const classIdx = context?.context?.classIndex ?? 0;
  const ferryPrices = data.transitData_AB12["ferryPrices"];
  const amount = parseFloat(
    utils.dataPools.getSheetRows(
      ferryPrices,
      { startColumn: 1, endColumn: 4 },
      0
    )[0][classIdx]
  );

  return [
    {
      type: "item",
      subtype: "transit",
      name: "Fähre",
      amount: Math.round(amount * 100), // cents
      count: 1,
      vatPercentage: 19,
    },
  ];
}) satisfies PricingFunction;
```

## Pricing patterns library — observed in production

Real-world Orbit pricing bricks repeatedly combine the same components. Catalog (each row is a real pattern; combine 2-4 per product):

| Pattern                          | Code shape                                                              | Data source                                   | Purpose                               |
| -------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------- |
| **Per-km flat rate**             | `kmPrice * 100 * vehicleDistance / 1000`                                | const or DataPool country-pair matrix         | Distance-based base                   |
| **Minimum-charge floor**         | `Math.max(computed, minPrice)`                                          | const or DataPool row keyed by class          | Prevent giveaway short trips          |
| **Fuel floater multiplier**      | `factor = (rate/100 + 1); price *= factor`                              | DataPool single cell (percentage)             | Cushion against fuel cost swings      |
| **Distance-triggered surcharge** | `if (km >= threshold) add (rate * km) / 1000`                           | const                                         | Long-haul premium                     |
| **Class-indexed surcharge**      | `amount = matrix[classIdx]`                                             | DataPool row keyed by vehicle-class index     | Ferry / customs / vehicle-tier add-on |
| **Percentage of goods value**    | `amount = netGoodsValue * 0.001`                                        | const                                         | Insurance ‰                           |
| **Country-pair lookup matrix**   | `priceMatrix[classId][originIdx][destIdx]`                              | DataPool (rows=origins, cols=destinations)    | Cross-border tariff                   |
| **Voucher / discount line**      | LineItem with `type: "discount"`, negative `amount`, `vatPercentage: 0` | input.request.voucherCode → resolved upstream | Promo redemption                      |

**LineItem grain convention**: production bricks return 1-5 LineItems per offer. The base LineItem is always `type: "base", subtype: "base"`. Surcharges (ferry, customs, fuel, insurance) are separate entries with `type: "item"` (or `"base"` for fundamental cost components like ferry which are part of the route, not opt-in). Names typically German plain-string ("Grundpreis", "Entfernung", "Kraftstoffzuschlag", "Fähre GBR", "Versicherung").

### Skeleton: per-km + min-charge + fuel-floater (most common 3-component combo)

```ts
(async (utils, input, data, context) => {
  const distanceMeters = Number(context?.distanceMeters ?? 0);
  const distanceKm = Math.max(0, Math.ceil(distanceMeters / 1000));

  const [pricing] = await utils.dataPools.getDataPoolsByNames(["BasePricing"]);
  // matrixToJson takes ONE arg — col 0 is keys, each subsequent col is one
  // object. constants[] here is shaped as [["pricePerKmCents", "150"], ...].
  const consts = utils.dataPools.matrixToJson(pricing["constants"])[0] as Record<
    string,
    string
  >;
  const pricePerKm = parseFloat(consts.pricePerKmCents);
  const minPrice = parseFloat(consts.minPriceCents);
  const fuelPct = parseFloat(consts.fuelSurchargePct);

  const distanceCharge = pricePerKm * distanceKm;
  const beforeFuel = Math.max(distanceCharge, minPrice);
  const fuelFactor = fuelPct / 100 + 1;
  const total = Math.round(beforeFuel * fuelFactor);

  // Express the same total as 2 LineItems for transparency, OR roll into one
  // base item + a fuel surcharge entry, depending on customer preference.
  return [
    {
      type: "base",
      subtype: "base",
      name: "Grundpreis",
      amount: Math.round(beforeFuel),
      count: 1,
      vatPercentage: 19,
    },
    {
      type: "item",
      subtype: "fuel",
      name: "Kraftstoffzuschlag",
      amount: total - Math.round(beforeFuel),
      count: 1,
      vatPercentage: 19,
    },
  ];
}) satisfies PricingFunction;
```

### Skeleton: country-pair matrix lookup (cross-border tariff)

```ts
(async (utils, input, data, context) => {
  const stops = input.request.tour?.stops ?? [];
  const originCC = stops[0]?.geocoded?.address?.countryCode ?? "DEU";
  const destCC =
    stops[stops.length - 1]?.geocoded?.address?.countryCode ?? "DEU";
  const classId = context?.vehicleClass ?? "van";

  const [countries, prices] = await utils.dataPools.getDataPoolsByNames([
    "CountryList",
    "KilometerPrices",
  ]);

  const countryRows = utils.dataPools.getSheetColumns(
    countries["countries"],
    { startRow: 0, endRow: 30 },
    0
  )[0];
  const oIdx = countryRows.indexOf(originCC);
  const dIdx = countryRows.indexOf(destCC);

  if (oIdx < 0 || dIdx < 0) {
    // Unknown country → no quote. Pricing brick can't return error structure;
    // signal infeasibility in feasibility brick instead, OR return [] here so
    // the offer becomes "request" mode.
    return [];
  }

  const matrix = utils.dataPools.getSheetColumns(
    prices[classId],
    { startRow: 1, endRow: 31, parser: parseFloat },
    [1, 30]
  );
  const ratePerKm = matrix[oIdx][dIdx];
  const distanceKm = Math.ceil(Number(context?.distanceMeters ?? 0) / 1000);

  return [
    {
      type: "base",
      subtype: "base",
      name: "Grundpreis",
      amount: Math.round(ratePerKm * distanceKm),
      count: 1,
      vatPercentage: 19,
    },
  ];
}) satisfies PricingFunction;
```

### Skeleton: insurance surcharge (% of goods value)

```ts
(async (utils, input, data, context) => {
  const netGoodsValue = input.request.tour?.netGoodsValue;
  if (!netGoodsValue || netGoodsValue <= 0) return [];

  const insurancePromille = 1; // 0,1% — read from DataPool if operator-tunable
  const amount = Math.round(netGoodsValue * 100 * (insurancePromille / 1000)); // cents

  return [
    {
      type: "item",
      subtype: "insurance",
      name: "Versicherung",
      amount,
      count: 1,
      vatPercentage: 0,
    },
  ];
}) satisfies PricingFunction;
```

Note the `vatPercentage: 0` here — Insurance is a real production case where mixed VAT in the same offer is correct (Insurance 0% + Freight 19%). See § VAT semantics next.

## VAT semantics — per LineItem, never per product

`LineItem.vatPercentage: number | null` is the only VAT control surface. Three values, three meanings:

| Value         | Meaning                                                                                                                                  |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `19` (or `7`) | Standard / reduced VAT applies; line is gross-displayable                                                                                |
| `0`           | Steuerbefreit (export, NGO, certain insurance lines), still gross-displayable as 0%                                                      |
| `null`        | "VAT does not apply" — Reverse Charge B2B intra-EU, tax-exempt shipper. Orbit Hub does NOT display a VAT row when ALL line items are null. |

Mixed within one offer is supported and production-pattern (Insurance 0% + Freight 19% in the same `lineItems` array). The runner does not normalize. Operator decides per LineItem.

What Orbit does NOT do automatically (and the skill must not promise it does):

- **No automatic Reverse Charge detection.** The system does not look at Shipper.vatId or origin/destination country and flip vatPercentage. Operator sets it on the pricing brick per Product version.
- **No tenant-default VAT.** There is a single legacy hardcoded special-case for one tenant, explicitly marked as temporary — don't rely on extending it.
- **No shipper-level tax-exempt flag.** EntityInfo has `vatId` but no `taxExempt` flag.
- **No automatic VAT-by-destination.** Cross-border (DE → CH = export = 0%) is the operator's decision per product version.
- **No audit trail of VAT rate changes.** Only the product version's `validFrom` ordering tracks change history.

When the customer says "we ship intra-EU B2B, so no VAT" → that's a Product-version decision. The pricing brick must hardcode `vatPercentage: null` (or read from a DataPool that the customer commits to maintaining). Don't promise auto-detection.

## 3D bin-packing — when and how

`utils.loads.calculateLoadPlan3DsForContainers(loads, containers)` calls the load-planning engine over the network and returns a `LoadPlan3D` per container with `unplacedLoadIds`, `utilization.{volume,weight,ldm}.percentage`, and per-stop item positions. Two production-relevant uses:

1. **Feasibility-only** — does this set of N pallets physically fit in a vehicle X? Common pattern: iterate candidate vehicle classes, batch-call the load-planning engine once per class, pick the first class with `unplacedLoadIds.length === 0` AND weight/height pre-checks passing. If none fits, infeasible.

2. **Pricing-tier (theoretical)** — utilization-based pricing (e.g. discount if >75% volume utilization). **Not currently used by any production brick**; LoadPlan3D `utilization.volume.percentage` is returned but never read in pricing logic. The skill should not promise this without first prototyping it.

Skeleton for the feasibility-only pattern:

```ts
(async (utils, input, data, context) => {
  const loads = input.request.tour?.loads ?? [];
  const candidates = [
    {
      id: "van",
      containerWidth: 200,
      containerHeight: 220,
      containerLength: 380,
      weightCapacity: 1500,
    },
    {
      id: "rigid",
      containerWidth: 240,
      containerHeight: 260,
      containerLength: 720,
      weightCapacity: 7500,
    },
    {
      id: "tractor",
      containerWidth: 245,
      containerHeight: 270,
      containerLength: 1360,
      weightCapacity: 24000,
    },
  ];

  // Cheap pre-check first — drop classes that obviously can't carry the weight.
  const totalWeightKg = loads.reduce((s, l) => s + Number(l.totalWeight), 0);
  const weightOk = candidates.filter((c) => c.weightCapacity >= totalWeightKg);
  if (weightOk.length === 0) {
    return {
      isFeasible: false,
      isRequestable: true,
      errors: {
        overWeight: {
          totalWeightKg,
          maxClassCapacity: Math.max(
            ...candidates.map((c) => c.weightCapacity)
          ),
        },
      },
      messages: [
        {
          level: "error",
          text: {
            en: `Total ${Math.round(totalWeightKg)} kg exceeds all candidate vehicles.`,
            de: `Gesamtgewicht ${Math.round(totalWeightKg)} kg überschreitet alle Fahrzeuge.`,
          },
        },
      ],
    };
  }

  // Then ONE batch load-planning call across the remaining candidates.
  const plans = await utils.loads.calculateLoadPlan3DsForContainers(
    loads,
    weightOk
  );
  const fittingIdx = plans.findIndex((p) => p.unplacedLoadIds.length === 0);

  if (fittingIdx < 0) {
    return {
      isFeasible: false,
      isRequestable: true,
      errors: { dimensionsExceedFleet: true },
      messages: [
        {
          level: "error",
          text: {
            en: "Loads do not fit any vehicle in the fleet.",
            de: "Loads passen in kein Fahrzeug der Flotte.",
          },
        },
      ],
    };
  }

  const chosen = weightOk[fittingIdx];
  return {
    isFeasible: true,
    isRequestable: true,
    // Optional: stash chosen class on context for pricing/scheduling to read.
    // Note: feasibility bricks DO NOT have a `result` field — the type is
    // FeasibilityFunctionResult, not ContextFunctionResult. To pass this
    // forward, compute it in the CONTEXT brick instead.
  };
}) satisfies FeasibilityFunction;
```

The load-planning engine is billable per call. Always cheap-pre-check before invoking. Multi-vehicle consolidation ("if 1 doesn't fit, quote for 2 vehicles") is NOT in any current production brick — that's a custom pattern you'd be inventing if a customer asks for it.

## Common pitfalls

- **Using `context.result?.foo` instead of `context.foo`.** The 4th arg is the context's result already. Wrong access returns undefined → `count: 0` line items or NaN math → calculate returns `type: "unavailable"` with no detail.
- **`vat` instead of `vatPercentage`, missing `subtype`, `name` as Localization.** All three reject in the LineItem schema.
- **`getVehicleSectionDistanceSum(route)` instead of `getVehicleSectionDistanceSum(route.routes[0].sections)`.** The function takes a sections array, not the response or a `HereRoute`.
- **`getTotalRouteDuration(route.routes[0].sections)` instead of `getTotalRouteDuration(route.routes[0])`.** This one takes a `HereRoute`, NOT the sections array. Asymmetric vs `getVehicleSectionDistanceSum`. Easy mix-up.
- **Test-mode skips the scheduling brick.** Running a product test case skips schedule generation entirely, so a scheduling-brick bug only manifests in production `/products/calculate`. Always run `/products/calculate` after editing the scheduling brick — test cases will not catch the regression.
- **Returning `null`/`undefined` instead of `[]` from a pricing brick.** Return an empty array. Empty `lineItems` is the trigger for "request" mode (see `product-anatomy.md` § Availability states), not a bug.
- **Using `new Date()` for "now".** Use `utils.dateTime.DateTime.now()` so test-frozen time works.
- **Crashing on missing `context.foo`.** Always optional-chain. The context brick can be edited later, and downstream crashes return "unavailable" with NO error visible at the calculate API surface — only the `/test-cases/run` endpoint or the execution logs show the actual error.
- **Mixing currencies/units.** Cents everywhere. Meters in `getVehicleSectionDistanceSum`. Seconds for durations.
- **Trusting a DataPool sheet structure.** Validate column count / shape with `getDataPoolDimensions` before parsing.
- **Forgetting BrickMessages on infeasibility.** A feasibility brick that returns `{ isFeasible: false }` with no `errors` and no `messages` is a bad brick — operators see a greyed product card with no explanation. Always emit a `level: "error"` BrickMessage when you flip `isFeasible: false`.
- **Recommendation presets referencing `timewindow-flexible` options.** Schema-rejected by `ScheduleConfig`. Either use `timewindow-fixed`/`time` options or omit `optionId` from the preset.
