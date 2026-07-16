# Audience, Extras, Vouchers, and Hub Activation

Reference for the configuration surfaces that aren't bricks but shape what a product _does_ and who it's _for_. Read when the spec mentions audience-targeting, vouchers, opt-in add-ons, or Hub visibility.

## Audience filtering: `shipperFilter` / `carrierFilter`

Both fields are `RuleGroupType` from `react-querybuilder`. They gate visibility at render time — a product whose `shipperFilter` doesn't match the current shipper is invisible to that shipper, even if everything else (TransportShape, status, version) is right. `carrierFilter` is symmetric for purchasing-side products gated to specific carriers.

The note "audienceFilter" is a convenient shorthand only — the actual fields on the Product entity are `shipperFilter` and `carrierFilter`. There is no `audienceFilter` field.

### Real production shape (verified against many live filters)

```ts
type RuleGroupType = {
  combinator: "and"; // always "and" in production. nested groups not seen.
  rules: Array<{
    id?: string; // UI-generated identifier, harmless to include
    field: string;
    operator: "=" | "!=" | "beginsWith" | "contains";
    value: unknown;
  }>;
};
```

Three field families cover every real-world filter we've observed:

- **`name`** — direct shipper company-name string match. Used with `=`, `beginsWith`, `contains` for "all shippers whose name starts with TES".
- **`properties.<key>`** — a shipper-level custom property. The key is either the property's UUID (e.g. `properties.2eca96d7-5e41-42e7-abb1-4ce5ccd4f12e`) or its tenant-defined string key (e.g. `properties.CustomerWithCargoSoftRate`). Operator usually `=` / `!=`. Value type matches the property type — booleans, strings, etc.
- **`team.properties.<key>`** — a property that lives on the shipper's **team**, not the shipper itself. Note there is no `shipper.` prefix — it's a bare `team.properties.<key>` (e.g. `team.properties.shipperteam-is-tarifkunde`).

### Operators in use

Only four operators appear in production:

- `=` — exact match.
- `!=` — exact non-match.
- `beginsWith` — string prefix match (most often on `name`).
- `contains` — substring match (most often on `name`).

The kit's TypeScript union may list more (`<`, `>`, `in`, `notIn`), but these have not been seen in production so far. Don't reach for them without checking with the user — they may not render in the operator UI.

### Worked example — "only customers with the CargoSoft rate flag"

```ts
shipperFilter = {
  combinator: "and",
  rules: [
    {
      field: "properties.CustomerWithCargoSoftRate",
      operator: "=",
      value: true,
    },
  ],
};
```

### Worked example — "only shippers whose name begins with TES"

```ts
shipperFilter = {
  combinator: "and",
  rules: [{ field: "name", operator: "beginsWith", value: "TES" }],
};
```

### Worked example — "only carriers on the contracted-rates team"

```ts
carrierFilter = {
  combinator: "and",
  rules: [
    {
      field: "team.properties.shipperteam-is-tarifkunde",
      operator: "=",
      value: true,
    },
  ],
};
```

When the user says "only show this to TES customers" or "carriers on the contracted-rate team", reach for the filter and verify the property key with the tenant — property keys are tenant-defined and the agent should never invent one. When they don't mention audiences, leave both filters `null` (default — visible to everyone).

## Vouchers / discount codes

The Voucher entity. Key fields:

- `code` — string, unique per tenant. The customer-facing code.
- `internalName` — operator-facing label.
- `localizedExternalName` — `{ en, de }` shown on the price breakdown.
- `validFrom` / `validUntil` — epoch second bounds.
- `discountType` + `discountValue` — flat amount, percentage, or per-line-item.
- `maxRedemptions` / `redemptions` — usage cap and counter.
- audit fields.

### `LineItem.name` is a plain string — not a `Localization`

Counter-intuitive given that most other user-facing strings on Products / DataPools are `{ en, de }` objects. `LineItem.name` is `string` at runtime and at the schema level. Pick the **primary-language** label for the tenant (German for German-speaking tenants) and put the secondary-language label into `description` if you need bilingual surfacing. Example: `name: "Zonenzuschlag (13)"`, `description: "Zone surcharge for postcode 13xxx"`. Don't pass `{ en, de }` here — it'll get coerced to `"[object Object]"` on the customer-facing breakdown.

How a pricing brick uses a voucher:

```ts
(async (utils, input, data, context) => {
  const lineItems: LineItem[] = [
    {
      type: "base",
      subtype: "base",
      name: "Grundpreis", // canonical LineItem.name is a plain string, not a Localization object
      amount: 4900,
      count: 1,
      vatPercentage: 19,
    },
  ];

  // The voucher is resolved upstream by the engine; the resolved discount line item
  // is added by ProductCalculator.generateVoucherLineItem after pricing bricks return.
  // You don't have to do anything in the brick — but you CAN read input.request.voucherCode
  // if you want to gate other logic on its presence.
  if (input.request.voucherCode) {
    // e.g., suppress a competing surcharge when a voucher is present
  }

  return lineItems;
}) satisfies PricingFunction;
```

CRUD: operator-only — `operators.vouchers.{create,edit,list,get}`. No REST endpoint with API key today. To create or inspect vouchers you need Orbit MissionControl (there is no public REST endpoint for vouchers today).

## Extras (opt-in add-ons)

Extras are an **enumerated** set, not free-form. The catalog lives in the Extra entity:

- **VehicleExtraType** — 15 values incl. `Liftgate`, `Sideloading`, `Forklift`, `RigidBox`, …
- **OtherExtraType** — 10 values incl. `Cancellation`, `WaitingTime`, `Manual`, `PalletExchange`, …
- **CarrierExtraType** — 7 values incl. `CarrierADR`, `Waste53`, `HACCP`, `AEO`, …
- **CarrierUserExtraType** — 3 values incl. `CarrierUserADR`, `ForkliftLicense`, `UKSuitable`.

How operators wire them up: on the **TransportShape** (not the Product). `shape.bookableExtras: { id: ExtraType, enabled: boolean, …pricing }[]`. The Orbit MissionControl surface is Settings → TransportShapes → [shape] → Bookable Extras. Mutation goes through `transportShapes.createAction` with payload type `"shape-bookable-extras"`.

How a pricing brick reads the customer's chosen extras:

```ts
const extras = input.request.tour.extras ?? [];
const hasLiftgate = extras.includes("Liftgate");
if (hasLiftgate) {
  lineItems.push({
    type: "item",
    subtype: "liftgate",
    name: "Hebebühne",
    amount: 2500,
    count: 1,
    vatPercentage: 19,
  });
}
```

If the spec says "we want to charge €25 for liftgate", that's a TransportShape configuration step + a pricing-brick branch. Both are needed.

## Hub activation: `Shop.offeredProducts`

Orbit Hub (the customer-facing storefront) has its **own** activation gate, separate from `TransportShape.configuration.products.{sales|purchasing}.ids`. Even if a product is sales-typed, in a shape, and active — it does **not** appear in Orbit Hub unless the tenant's Shop has its ID in `Shop.offeredProducts`.

The Shop entity carries the field `offeredProducts: string[]`.

Failure mode: "I created a sales product, gated it through the shape, but it still doesn't show in Orbit Hub." → Check `Shop.offeredProducts`. Add the product ID and re-load.

**The TransportShape that gates Orbit Hub visibility is conventionally `migrated-shop-shape-{tenantId}-{tenantId}`.** When debugging Orbit Hub visibility, default to checking that shape's `configuration.products.sales.ids` first — it is almost always the second layer below. See `references/product-anatomy.md` § TransportShape for what is and isn't safe to edit on that shape.

The three gating layers, ordered (any one missing = invisible to customer):

1. **Product status** — `status: "active"` and `validFrom` ≤ transport date.
2. **TransportShape** — product ID in `shape.configuration.products.{sales|purchasing}.ids` (and `mustBeFeasible` matches the product's feasibility). For Hub: this is normally `migrated-shop-shape-{tenantId}-{tenantId}`.
3. **Orbit Hub** (only relevant for sales products visible in the customer-facing storefront) — product ID in `Shop.offeredProducts`.

For products visible only in Orbit MissionControl/TransportComposer, layers 1 + 2 are enough. For Orbit Hub-visible products, all three layers must align.

CRUD on `Shop.offeredProducts` is operator-only via `operators.shops.edit` (no API-key REST today). Use Orbit MissionControl: Settings → Shop → Offered Products → toggle the product → Save.
