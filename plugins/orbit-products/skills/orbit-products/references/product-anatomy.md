# Product Anatomy

Deep reference on the entities, their fields, relations, and lifecycle. Read when designing the brick split, deciding what goes in a DataPool, or debugging "why isn't this product showing up".

## The four entities

### Product

Single-table, versioned by `validFrom`.

Key attributes:

| Field                             | Type                                                  | Notes                                                                                                                                                                                                                                                                                                               |
| --------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                              | string (uuid)                                         | Stable across versions.                                                                                                                                                                                                                                                                                             |
| `tenantId`                        | string                                                | Tenant isolation.                                                                                                                                                                                                                                                                                                   |
| `validFrom`                       | number (epoch s)                                      | SK. Each edit creates a new version.                                                                                                                                                                                                                                                                                |
| `type`                            | `"sales"` \| `"purchasing"` \| `"salesAndPurchasing"` | **Required.** Where the product can be booked. Sales = customer-facing (Orbit Hub, TransportComposer-Order). Purchasing = carrier-facing (Tour creation). Every product sets it.                                                                                                                                   |
| `status`                          | `"active"` \| `"inactive"`                            | Inactive products never show.                                                                                                                                                                                                                                                                                       |
| `productBricks`                   | `string[]`                                            | Brick IDs. Order matters within type but the engine groups by type.                                                                                                                                                                                                                                                 |
| `name`                            | `Localization`                                        | `{ en, de }` required.                                                                                                                                                                                                                                                                                              |
| `description`                     | `Localization`                                        | `{ en, de }` required.                                                                                                                                                                                                                                                                                              |
| `bulletPoints`                    | `{ icon: string, text: Localization }[]`              | Shown on the product card. `icon` accepts both Mantine icon names AND SF Symbols glyphs (some tenants store encoded SF Symbols glyphs like `􀐫`, `􀉉`, `􀋓`); the operator UI accepts either.                                                                                                                               |
| `tooltipInfo`                     | `Localization[]`                                      | **Array** (not a single value). Bilingual paragraphs the operator sees at the price breakdown. Almost every product uses it; usually one entry, but the schema allows N.                                                                                                                                          |
| `isRequestable`                   | boolean                                               | If product is infeasible/unpriced, can the customer still request it? Feasibility bricks can override per-request.                                                                                                                                                                                                  |
| `requestCTAConfig`                | `{ title?, info?, text: Localization }`               | Custom CTA when shown as request.                                                                                                                                                                                                                                                                                   |
| `otherOfferSelectedText`          | `Localization?`                                       | Fallback line when another offer is selected.                                                                                                                                                                                                                                                                       |
| `operatingHours`                  | `{ from, to: TimeObjectUnits }?`                      | Default operating hours; overridable in scheduling brick.                                                                                                                                                                                                                                                           |
| `disabledWeekdays`                | `number[]?`                                           | 0=Sun..6=Sat.                                                                                                                                                                                                                                                                                                       |
| `shipperFilter` / `carrierFilter` | RuleGroupType                                         | Query-builder rules controlling who sees the product. **No `audienceFilter` field exists** — only these two. See `references/audience-and-extras.md` § "Audience filtering" for the real production field syntax (`name`, `properties.<key>`, `team.properties.<key>`) and the four operators actually in use. |
| `source`                          | `{ type: "operator-user", operatorUserId }`           | Required on every entity. Persist on every soft-save with the current operator's ID.                                                                                                                                                                                                                                |
| `createdAt`                       | number                                                | First version timestamp.                                                                                                                                                                                                                                                                                            |

**Versioning behavior.** Orbit picks the version with the largest `validFrom` ≤ the **evaluation time** (`validAt`). The evaluation time depends on the flow:

- **`/products/calculate`** (live offer flow) — `validAt` is computed by `getProductValidAtFromTransport`: it's the transport's pickup time when both `pickup.timeFromDay` and `pickup.timeFromTime` are set, otherwise it falls back to wall-clock now (`getCurrentEpochSeconds()`).
- **Test runs** (`runProductTests`, the editor's "▶ Test Cases", and the soft-save `testCaseResults` block) — `validAt` is the test case's `simulatedAt` (epoch seconds). Time-sensitive code inside the brick (`Date.now()`, `DateTime.now({ zone: "Europe/Berlin" })`) is also frozen to `simulatedAt` via `runWithFrozenTime` so reads of "now" stay consistent with version resolution.
- **TransportDraft/Tour recalculations** — `validAt` flows from the transport the same way as `/products/calculate`.

A `validFrom` set in the past silently rewrites pricing for any future calculation whose `validAt` lands ≥ that timestamp — never set `validFrom` to the past unless you mean it. Conversely, a future `validFrom` is invisible until `validAt` catches up, which is the safe way to schedule a price change.

### ProductBrick

Versioned the same way.

| Field         | Type                                                            | Notes                                                                                                         |
| ------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `id`          | string (uuid)                                                   | Stable across versions.                                                                                       |
| `tenantId`    | string                                                          |                                                                                                               |
| `validFrom`   | number (epoch s)                                                |                                                                                                               |
| `type`        | `"context"` \| `"feasibility"` \| `"pricing"` \| `"scheduling"` | **Cannot be edited after creation.**                                                                          |
| `payload`     | string                                                          | The TypeScript code. Top and bottom lines are reserved for the function signature.                            |
| `name`        | string                                                          | Plain string, not Localization (operator-internal).                                                           |
| `description` | string                                                          |                                                                                                               |
| `dataPools`   | `string[]`                                                      | DataPool IDs that should be preloaded. Deprecated path — runtime lookup is preferred but this is still wired. |
| `status`      | `"active"` \| `"inactive"`                                      |                                                                                                               |

A brick is referenced by ID from `Product.productBricks[]`. One brick can be reused across many products — common pattern for shared "DangerousGoods feasibility" or "FuelSurcharge pricing" bricks.

### ProductTestCase

Keyed by `id+tenantId`, indexed in the datastore by `tenantId+productId` sorted by `cohortTimestamp`.

| Field             | Type                                      | Notes                                                                               |
| ----------------- | ----------------------------------------- | ----------------------------------------------------------------------------------- |
| `id`              | string (uuid)                             |                                                                                     |
| `tenantId`        | string                                    |                                                                                     |
| `productId`       | string                                    | The product under test.                                                             |
| `name`            | string                                    | Operator-facing label.                                                              |
| `simulatedAt`     | number (epoch s)                          | Frozen execution time. Pick a stable value (e.g., a fixed Tuesday at 10:00 Berlin). |
| `cohortTimestamp` | number                                    | `0` = current cohort (mutable). Non-zero = archived cohort.                         |
| `draftSnapshot`   | unknown                                   | Full TransportDraft used as input.                                                  |
| `expectedOutput`  | `{ lineItems?, feasibility?, schedule? }` | Stored ground truth. **Schedule is not asserted** even if present.                  |
| `lastRunAt`       | number?                                   |                                                                                     |
| `lastRunStatus`   | `"pass"` \| `"fail"` \| `"error"`?        |                                                                                     |

### DataPool

Keyed by `name+tenantId`, versioned by `validFrom`.

| Field                   | Type                                               | Notes                                                |
| ----------------------- | -------------------------------------------------- | ---------------------------------------------------- |
| `name`                  | string                                             | The handle bricks reference. Stable across versions. |
| `tenantId`              | string                                             |                                                      |
| `validFrom`             | number (epoch s)                                   |                                                      |
| `payload`               | `Record<string, Sheet>` where `Sheet = string[][]` | Multi-sheet spreadsheet-like data.                   |
| `meiliSearchPrimaryKey` | string                                             | For full-text search of pool content.                |
| `status`                | `"active"` \| `"inactive"`                         |                                                      |
| `description`           | string?                                            |                                                      |
| `source`                | string?                                            | Where the data came from.                            |

Common shapes: `{ "rates": [["zone", "price"], ["A", "10"], ["B", "15"]] }`, `{ "regions": [["postcode", "zone"], ["10115", "A"]] }`, `{ "vehicles": [...] }`.

## How bricks plug into a Product

`Product.productBricks` is a flat array of brick IDs. The engine fetches each brick at the product's `validAt` and groups them by `type`:

```text
context:    [ctx-1]                  (must be exactly 1)
feasibility:[fea-1, fea-2, fea-3]    (1..N, AND-combined)
pricing:    [pri-1, pri-2]           (0..N, line items concatenated)
scheduling: [sch-1]                  (must be exactly 1; first wins)
```

Execution order on a calculate request:

1. **Context brick** runs first. Its return `{ result, isFeasible, isRequestable, messages }` becomes the shared context. If `isFeasible: false` here, the rest is skipped.
2. **Feasibility bricks** run in parallel. Results are AND-combined for `isFeasible`. `isRequestable` takes the most-restrictive value across bricks. `errors` and `messages` are merged.
3. **Pricing bricks** run in parallel. `LineItem[]` results are concatenated, then sorted by type order: `base` (1) → `item` (2) → `discount` (3).
4. **Scheduling brick** runs. The first scheduling brick's result is used.
5. **BrickMessages** from context + feasibility are deduplicated and sorted by severity (`error` > `warning` > `info`).

Final response shape:

```ts
type ProductResponse = {
  feasibility: {
    isFeasible: boolean;
    isRequestable: boolean;
    errors?: Record<string, unknown>;
  };
  lineItems: LineItem[];
  schedule: Schedule;
  brickMessages: BrickMessage[];
};
```

## Availability states: offer / request / unavailable

The combination of `isFeasible`, `lineItems`, and `isRequestable` collapses into one of three states the frontend renders very differently. Get this right or your product looks broken to operators and customers.

| `isFeasible` | `lineItems` | `isRequestable` | State           | What the frontend does                                                                                                                  |
| ------------ | ----------- | --------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `true`       | non-empty   | (any)           | **offer**       | Bookable. Shows the price breakdown, the SchedulingWizard, the "Book now" CTA.                                                          |
| `true`       | empty       | `true`          | **request**     | "Price on request" mode. Shows `requestCTAConfig` (title + info + button label). The customer can submit a request; no instant booking. |
| `true`       | empty       | `false`         | **unavailable** | Hidden in Orbit Hub entirely. In TransportComposer the product appears greyed-out with a neutral "Not available" label.                 |
| `false`      | (any)       | `true`          | **request**     | Same as above. Use this for "we can't quote automatically but we'll handle it manually".                                                |
| `false`      | (any)       | `false`         | **unavailable** | Hidden in Orbit Hub. In TransportComposer it appears greyed-out and the BrickMessages explain why.                                      |

A few rules that follow from this:

- **Always emit a BrickMessage when you flip `isFeasible: false`.** Without one, the operator sees a greyed product card with no explanation. With one, they see a colored alert ("Distance 850 km exceeds the 500 km limit"). This is the single biggest UX hygiene rule for feasibility bricks.
- **`isRequestable` is the safety net for "we'd still like to capture this lead".** If the product would otherwise be hidden, `isRequestable: true` keeps it visible as a request. Use it for products that handle exception cases manually (oversized cargo, custom routing).
- **Most-restrictive wins across feasibility bricks.** If brick A says `isRequestable: true` and brick B says `isRequestable: false`, the resolved value is `false`. So a single brick can demote a product from "request" to "unavailable" — keep that in mind when adding new feasibility rules.
- **The `Product.isRequestable` field is the default**, not the truth. Feasibility bricks can override it per-request. Use the product field to set the conservative baseline; let bricks soften it where appropriate.
- **The TransportShape's `mustBeFeasible: true` filter runs _after_ the state above is computed.** A "request" product with `isFeasible: false` will be hidden by the shape filter even though it's `isRequestable`. If your client wants request-mode to bypass shape filtering, set `mustBeFeasible: false` on the shape.
- **Empty `lineItems` is a meaningful signal**, not a bug. A product can be feasible but unpriced — that's the trigger for "request" mode. Don't reflexively return a `[]` LineItem with `amount: 0` to "make pricing show something".

When deciding `isRequestable` in feasibility code, ask: _"If we can't price this automatically, do we still want the customer to be able to ask?"_ Yes → `isRequestable: true`. No → `isRequestable: false`. Never set both `isFeasible: false` and `isRequestable: false` without an explicit `error` BrickMessage that tells the operator why.

## TransportShape

The TransportShape entity gates which Products operators see in the TransportComposer and shapes the booking-form surface around them. The skill's other docs cover `products` deeply because product gating is the most common edit; the rest of this section covers the full configuration surface, which operators touch routinely once the product layer is settled.

Live cross-reference: a tenant's handful of TransportShapes typically covers most real-world combinations.

### Top-level entity

```ts
type TransportShape = {
  id: string;
  tenantId?: string; // absent for managed (platform-level) shapes
  type: "managed" | "custom";
  configuration: Configuration;
  status: "active" | "inactive";
  createdAt: number; // epoch seconds
  createdBy: string;
  properties?: PropertyRecord;
};
```

**managed vs custom.** `type: "managed"` shapes are platform-shipped (e.g. the default TransportComposer shapes) and edited by Orbit, not the tenant. `type: "custom"` shapes belong to the tenant and are the normal edit target. Don't switch a custom shape to managed — that's a platform-level change.

### Product gating — `configuration.products`

Note the path: gating lives at `shape.configuration.products`, **not** `shape.products`.

```ts
shape.configuration.products = {
  sales:       { ids: string[]; mustBeFeasible: boolean };
  purchasing:  { ids: string[]; mustBeFeasible: boolean; defaultId?: string };
}
```

A Product is invisible until at least one TransportShape has its ID in `configuration.products.sales.ids` or `configuration.products.purchasing.ids`. This is the most common reason for "I created a product but I can't see it" — it's not gated on the product, it's gated on the shape.

`mustBeFeasible: true` filters infeasible products out at render time. With `false`, infeasible products show as "request" or "unavailable" depending on `isRequestable`.

Adding/removing product IDs here is the most frequent shape edit, and the only edit that's routine on `migrated-shop-shape-{tenantId}-{tenantId}` (see below).

### `configuration` — the surface operators edit

The `Configuration` schema lives at the bottom of `TransportShape.ts`. It contains the following sub-keys, all optional unless noted.

#### `name: { de, en }` (required)

Human-readable shape name in both locales. Shown in the shape picker (Orbit MissionControl → Settings → Transport Shapes), in the TransportComposer header, and in operator-facing dropdowns. Edit this when the tenant rebrands a shape (e.g. "Webshop (Public)" / "Webshop (Öffentlich)" on the tenant's `migrated-shop-shape-{tenantId}-{tenantId}`).

#### `description: { de, en }` (required)

Operator-facing one-liner describing what the shape is for. Not customer-facing.

#### `outputs: ("order" | "shipment" | "tour")[]` (required, ≥ 1)

Enumerates which entities the booking flow materializes. Three patterns in production:

- `["order", "shipment"]` — single-stop product (Express, B2C, point-to-point).
- `["order", "shipment", "tour"]` — single-stop with a tour wrapper, **or** any multi-stop shape.
- `["order"]` / `["shipment"]` — uncommon; only when the tenant explicitly wants to suppress one of the two default outputs.

**Multi-stop rule.** If `mode === "multi-stop"`, `outputs` **must** contain `"tour"`. Without it the multi-stop draft serializes order + shipments but the tour entity is silently dropped, which breaks `tour.extras`, vehicle assignment, and any downstream tour-keyed automation. The failure is silent: the order and shipments persist, but the multi-stop semantics evaporate.

#### `mode: "single-stop" | "multi-stop"` (default `"single-stop"`)

The hard switch that changes how bricks see the transport (data lives in `transport.shipments[0]` vs `transport.multiStopData.stops[]`/`loads[]`). See § "Multi-stop topology" below for the runtime implications.

#### `bookableExtras: { id: ExtraType, enabled: boolean, hint, displayName? }[]`

Drives which `tour.extras` checkboxes the operator sees in TransportComposer. Each entry binds an extra (`Liftgate`, `Insurance`, `Customs`, `RigidBox`, …) to a hint and a per-locale display name. Couples directly to feasibility/pricing bricks: if the operator ticks `Insurance`, the pricing brick reads `tour.extras.includes("Insurance")` and adds the surcharge line item.

```ts
bookableExtras = [
  {
    id: "Liftgate",
    enabled: true,
    displayName: { en: "Liftgate", de: "Hebebühne" },
    hint: { en: "", de: "Nutzen Sie das Kommentarfeld …" },
  },
  // …
];
```

Extra IDs come from the Extra entity (VehicleExtraType, OtherExtraType, …). See `references/audience-and-extras.md` § "Extras" for the catalog.

#### `allowedLoadCarrierIds: string[]` (optional)

Whitelist of load-carrier types the operator can pick from in the load editor. If absent, all load carriers are allowed. A tenant's Orbit Hub shape might restrict to a 14-entry list (Europallet, IndustrialPallet, RollContainer, …) to match what their fleet actually handles. Empty array ≠ unset — an empty array means "no load carriers allowed", which breaks the load editor.

#### `documents: DocumentConfiguration[]` (optional)

Per-shape document-attachment slots. Each entry is a discriminated union on `slotType`:

- `slotType: "general"` — order-level document slot.
- `slotType: "stop_document"` with `stopIndices: number[] | "all"` — slot tied to specific stop indices, or all stops.
- `slotType: "property"` with `propertyId: string` — slot bound to a tenant-defined property.

Each entry has `id`, `label: Localization`, optional `description`, optional `rules` (Validation rules — same shape as form rules below), and optional `accessDefaults` (link-access policy).

#### `form: Record<TransportKey, FieldConfig>` (required, may be empty `{}`)

Per-field rules and copy for the transport form. Keys are dotted paths into the Transport schema (e.g. `order.customer.companyName`, `shipments.[number].pickup.address.zipCode`, `tour.extras`). Each value is a partial:

```ts
type FieldConfig = Partial<{
  label: Localization;
  placeholder: Localization;
  hint: Localization;
  defaultValue: string | number | boolean | string[] | DynamicDateValue | …;
  isVisible: boolean;
  isDiscovered: boolean;
  rules: ValidationRule[];
}>;
```

`rules` covers `isNotEmpty`, `isEmail`, `matches`, `isInRange`, `hasLength`, `isAfterOrEqual`, `isBeforeOrEqual`, `hasMinDocuments`, `hasMaxDocuments`, `allowedFileTypes`, `hasMaxFileSize`. Each rule carries an `error: Localization` plus rule-specific params.

Example — make company name required with a localized error and a placeholder:

```ts
configuration.form["shipments.[number].dropoff.address.companyName"] = {
  isVisible: true,
  placeholder: { en: "Company Name", de: "Firma" },
  rules: [
    {
      type: "isNotEmpty",
      error: {
        en: "Company Name is mandatory",
        de: "Firma ist ein Pflichtfeld",
      },
    },
  ],
};
```

`exceptions` on a rule lets you skip the rule when another field is non-empty (e.g. require `houseNumber` only if `street` is filled). Use sparingly.

#### `features: Record<FeatureKey, { isEnabled?, isVisible? }>`

Booleans toggling small UX behaviours in TransportComposer. Most-used keys in production:

- `customerCompanyHereSuggestion`, `customerStreetHereSuggestion` — autocomplete the customer address from the geocoder.
- `customerCompanyAddressBookSuggestion`, `customerStreetAddressBookSuggestion` — autocomplete from the tenant's saved address book.
- `stopCompanyHereSuggestion`, `stopStreetHereSuggestion`, `stopCompanyAddressBookSuggestion`, `stopStreetAddressBookSuggestion` — same, on stops.
- `invoiceRecipientCompanyHereSuggestion`, `invoiceRecipientStreetHereSuggestion`, `invoiceRecipientCompanyAddressBookSuggestion`, `invoiceRecipientStreetAddressBookSuggestion` — same, on invoice recipient.
- `importShipmentsButton` — show the bulk-import button in the shipments editor.

Each entry can carry `isEnabled` (turn the behaviour on/off) and/or `isVisible` (hide its UI without disabling). A typical Orbit Hub shape sets the eight `*HereSuggestion` + `*AddressBookSuggestion` flags plus `importShipmentsButton`.

#### `templates: string[]` (optional)

IDs of `TransportTemplate` entities pre-bound to this shape. Populates the template picker in the TransportComposer header. Empty array is the common default.

#### `actions: TransportAction[]`

The buttons the operator sees in the TransportComposer footer. Each action has an `id`, `label: Localization`, and a discriminated `effect`:

- `{ type: "create" }` — plain "Create booking".
- `{ type: "create-and-navigate", to: "order" | "shipment" | "tour" }` — create then jump to the freshly-created entity.
- `{ type: "convert-to-multi-stop", targetMultiStopShapeId: string }` — promote a single-stop draft into a multi-stop draft on a sibling shape.

A typical Orbit Hub shape ships three: bare "Create booking", "Create booking and open order", "Create booking and open shipment".

#### `timing: { earliestPickupFromNow?, latestPickupFromNow?, minRuntime?, maxRuntime?, disabledWeekdays?, disabledDates? }` (optional)

Shape-level scheduling defaults. All fields optional. `earliestPickupFromNow` / `latestPickupFromNow` are seconds-from-now bounds for pickup; `disabledWeekdays` is `0=Sun..6=Sat`; `disabledDates` is an array of `YYYY-MM-DD` strings. Scheduling bricks usually compute their own windows on top of these — treat the shape's timing as a coarse default, not as the source of truth for a single product.

#### `countries: string[]` (optional)

Three-letter country codes the shape supports. Restricts the country dropdown in the address editor and short-circuits geocoding for unsupported countries. A typical Orbit Hub shape lists 28 EU/EEA countries.

#### `properties: { shipmentsCreator?, tourBar? }` (optional)

Lists property configurations that surface on specific UI surfaces — `shipmentsCreator` for the shipments editor, `tourBar` for the tour bar. Each entry binds a `propertyId` to a `target: ("order" | "shipment" | "tour")[]`. Tenant-specific.

### The migrated-shop-shape convention

Tenants that use the public Orbit Hub have a TransportShape with id literally `migrated-shop-shape-{tenantId}-{tenantId}`. It was created by an automated migration during the Hub rollout and is the **canonical Hub-gating shape**.

Treat it as **leave-alone surface**. Specifically:

- **Don't rename it.** The id is referenced by other systems and the migrator.
- **Don't restructure** its `form`, `features`, `outputs`, `documents`, `bookableExtras`, or `actions`. Any of those can break Hub bookings silently.
- **Don't toggle `mode`.** It's typically `single-stop` for tenants whose Orbit Hub sells point-to-point products.

The one routinely-safe edit is **adding or removing product IDs in `configuration.products.sales.ids`** — that's how operators control which products appear on the public Orbit Hub. If a tenant asks for anything beyond that on this shape, surface it as a deliberate decision, not a skill-driven edit.

When debugging "my product isn't visible in Orbit Hub", default to checking this shape's `configuration.products.sales.ids` first.

### What changes vs what doesn't

A quick mental model for the agent when shape edits come up:

| Sub-key                               | Routine to edit?            | Notes                                                                             |
| ------------------------------------- | --------------------------- | --------------------------------------------------------------------------------- |
| `products`                            | Yes                         | Most common shape edit. Agent-driven OK.                                          |
| `bookableExtras`                      | Sometimes                   | When a new extra is added to a product. Agent-driven OK with confirmation.        |
| `allowedLoadCarrierIds`               | Sometimes                   | When the fleet capability changes.                                                |
| `outputs`, `mode`                     | Rarely                      | Switching mode is a structural change — confirm with user, never silently.        |
| `form`, `features`                    | Tenant-specific, deliberate | Edit per ticket, not as a side effect.                                            |
| `actions`, `templates`                | Rarely                      | Operator workflow design.                                                         |
| `timing`, `countries`                 | Sometimes                   | When a tenant expands geography or hours.                                         |
| `documents`                           | Sometimes                   | When a new document slot is required by a product.                                |
| `name`, `description`                 | Sometimes                   | Localization fixes.                                                               |
| `properties`                          | Tenant-specific             | Couples to `Property` entity setup.                                               |
| _Anything on `migrated-shop-shape-…`_ | Only `products.sales.ids`   | Everything else on this shape is leave-alone — confirm with user before touching. |

## Multi-stop topology — `shape.configuration.mode`

A TransportShape is either `mode: "single-stop"` or `mode: "multi-stop"` (default `"single-stop"`). The mode is a hard switch that changes how bricks see the transport — choose the right shape for the product, or the bricks see no data.

**single-stop mode**:

- Data lives in `transport.shipments[]`. The factory uses `shipments[0]` only.
- Stops always become `[shipment.pickup, shipment.dropoff]` — always exactly 2.
- Loads come from `shipments[0].loads`. Each load is wired to `pickupStop=0, dropoffStop=1` automatically (single-stop mode has no per-load topology).
- Use cases: Express, B2C-Lieferung, klassische Punkt-zu-Punkt-Transporte.

**multi-stop mode**:

- Data lives in `transport.multiStopData.stops[]` (N stops) and `transport.multiStopData.loads[]` (N loads, each with explicit `pickupStopIndex` / `dropoffStopIndex`).
- The factory filters out loads where either index is `null` (= staged-but-not-yet-routed).
- After the factory normalizes, bricks see `pickupStop` / `dropoffStop` (no `Index` suffix) — uniform with single-stop mode. The bricks themselves do NOT have to branch on mode.

### Five standard topologies the multi-stop mode unlocks

| Topology           | `stops[]`              | `loads[]` pattern                                      | Typical use                                                          |
| ------------------ | ---------------------- | ------------------------------------------------------ | -------------------------------------------------------------------- |
| Point-to-Point     | `[A, B]`               | all loads `0→1`                                        | Most products. Use single-stop mode unless one of the below applies. |
| Distribution (1→N) | `[Hub, D1, D2, …, DN]` | all loads `0→k` for k=1..N                             | Hub-Spoke, Routenplan ab Lager                                       |
| Collection (N→1)   | `[P1, P2, …, PN, Hub]` | all loads `k→N` for k=0..N-1                           | Sammelfahrt, Retouren-Sammlung                                       |
| Milk Run           | `[P1, D1, P2, D2, …]`  | each load `2k → 2k+1`                                  | Sequenzielle B2B-Rundtour, Cross-Docking                             |
| Cross-stop / mixed | arbitrary              | loads cross multiple legs (load A `0→3`, load B `1→2`) | Konsolidierungs-Touren, Parking-Lot-Buchungen                        |

### Implications for the four brick types

- **Context brick**: route is built from `stops.map(s => s.geocoded)`. The router returns one route with N-1 vehicle sections for N stops. `getVehicleSectionDistanceSum(route.routes[0].sections)` sums all of them, so total-distance pricing is multi-stop-friendly without code change. Per-leg distance: walk `route.routes[0].sections` and group/sum.
- **Feasibility bricks**: load-related rules (weight cap, dangerous goods) should iterate `loads[]` and group by `(pickupStop, dropoffStop)` if the rule is per-shipment. Stop-related rules (service area whitelist) should iterate `stops[]`. Both work the same regardless of mode.
- **Pricing brick**: total-distance pricing is mode-agnostic. Per-leg pricing requires walking sections. Per-shipment pricing requires grouping loads by `(pickupStop, dropoffStop)` — the load's "shipment identity" within the multi-stop tour.
- **Scheduling brick**: this is where mode matters most. `buildSchedule({ stops })` takes one stop config per `stops[]` entry, with `transit` constraints between consecutive pairs (stop 0 has no transit; stop k>0 has transit from stop k-1). Recommendations' `presets[].stopIndex` maps 1:1. See `references/brick-authoring.md` § "Multi-stop scheduling — worked example" for a 4-stop milk-run skeleton.

A product gated through a single-stop shape will silently see only the first shipment's pickup+dropoff regardless of how many stops the transport draft has — there is no error, the data is just truncated. **If the product is anything but Point-to-Point, gate it through a multi-stop TransportShape**.

## ProductMessages = BrickMessage

The shape:

```ts
type BrickMessage = {
  level: "info" | "warning" | "error";
  text: { en: string; de: string };
};
```

Emitted from context or feasibility bricks via the `messages` field. Aggregated and sorted by severity. They surface as alerts in Orbit MissionControl and the customer-facing Orbit Hub. They **do not** gate booking — only `isFeasible` does. Use them for "this product is available but transit time is +1 day due to ferry schedule" kinds of soft signals, and for explaining infeasibility ("Distance 850 km exceeds the 500 km limit").

## DataPools — why and when

A DataPool is the right home for any tabular value an operator might want to tweak without redeploying brick code. Examples:

- Per-zone base prices.
- Postcode → zone mappings.
- Fuel surcharge percentages over time.
- Vehicle class capabilities.
- Carrier-specific rate cards.

In-code constants are fine for things that are genuinely fixed by physics or contract (`SECONDS_PER_HOUR = 3600`, an absolute weight cap baked into a license). Anything operations might tune in 6 months belongs in a DataPool.

DataPools are accessed by name from brick code via `data["PoolName"]["SheetName"]` (preloaded path) or `await utils.dataPools.getDataPoolsByNames(["PoolName"])` (runtime path — preferred for new bricks).

## Product Metrics

**Product Metrics are display-only, localized key/value badges that bricks emit and that surface on the Offer, on the Order, and in the TransportComposer UI.** They are NOT a brick type, NOT a priced entity, and NOT part of feasibility/pricing logic — they are presentational annotations. The canonical examples are **Distance** and **Duration** (the basic pricing brick emits them).

The entity is two fields, and only two:

```ts
{
  title: Localization,  // { en: "Distance", de: "Entfernung" }
  value: string,        // pre-formatted display string, e.g. "142 km" — NOT a number
}
```

`value` is a plain **string** (already formatted; there is no unit or number typing). There is **no `icon` field** — one existed briefly and was removed by a later change; a payload that adds `icon`, or types `value` as a number, is rejected by the server-side TS validator with `BRICK_PAYLOAD_INVALID`.

**How metrics are produced.** Every brick result now carries an optional `metrics: ProductMetric[]`, added backward-compatibly in a later change:

- **context** and **feasibility** results gained an optional `metrics` field directly.
- **pricing** returns a backward-compatible union: either the legacy bare `LineItem[]` **or** `{ lineItems: LineItem[]; metrics?: ProductMetric[] }`.
- **scheduling** returns a backward-compatible union: either a bare `Schedule` **or** `{ schedule: Schedule; metrics?: ProductMetric[] }`.

A brick that returns the legacy bare form keeps working; a brick opts into metrics by returning the object form. See `brick-authoring.md` § "Emitting Product Metrics" for the exact return shapes.

**How metrics are merged and surfaced.** The calculator normalizes every brick result to the object form and merges metrics from all four phases, keyed by a canonical serialization of `title`, **last group wins on collision** (merge order is context → feasibility → pricing → schedule, so a pricing/schedule metric can override an earlier one with the same title). The merged array is attached to:

- **`Offer.metrics`** — visible in the `POST /products/calculate` and `POST /products/{id}/execute` responses (the only way to read metrics over the API; there is no dedicated metrics endpoint).
- **`Order.metrics`** — persisted on the Order when a transport is booked, and rendered on the order-details page and the product card in the TransportComposer.

**Testing caveat — metrics are NOT asserted by the test framework.** `ProductRunOutput` (what a ProductTestCase captures and asserts) has **no top-level `metrics` field** — metrics only appear nested inside its `context`/`feasibility` sub-results, and are not part of the asserted ground truth. So do not tell the user that test cases verify a product's merged offer metrics; they don't. If a customer needs metrics validated, that's a manual-UAT item (read `Offer.metrics` off a `/calculate` or `/execute` response), not an on-platform ProductTestCase assertion.

## Common lifecycle

```text
Author      → soft-save brick → soft-save product → review test failures → hard-save
Edit pricing→ soft-save brick → soft-save product → review test failures → hard-save
Add rule    → create new feasibility brick → soft-save product (with new brick added)
Retire      → set Product.status = "inactive" via edit + hard-save (no version cleanup needed)
```

Old versions are never deleted — they remain bound to historical orders that priced against them.
