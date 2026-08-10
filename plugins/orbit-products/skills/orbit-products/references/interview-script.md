# Spec Interview Script

Read when the user comes in with a fuzzy idea ("we want a same-day Berlin courier") and you need to crystallize it into a complete product spec **and a test contract** before authoring code.

## Greenfield only — for edits, route to EDIT mode

This interview is the **greenfield** entry point. Use it when the user is creating a new product from scratch, or when the change is structural enough to need a re-spec (new brick added, TransportShape gating changed, audience filter rewritten).

For a **scoped edit to an existing product** — bumping a fuel floater, raising a per-km rate, fixing marketing-copy, adding one feasibility rule — skip this script entirely and route to SKILL.md's EDIT-mode branch (steps E1–E7). The interview is heavyweight on purpose; running it for a fuel-floater bump frustrates the user and silently invents new contract surface for changes the customer just wanted patched in place. The seven blocks below are designed for the contract-creation moment, not the iterate moment.

If you're not sure which mode applies: ask the user a focused, structured question with the concrete options. "Is this a new product, a structural change to an existing product, or a scoped edit (a value, a rule, a copy fix)?" — the third answer routes to EDIT mode.

## Why this script is shaped the way it is

Two ideas drive everything below:

1. **The customer is a logistics operator, not a software engineer.** Every probe is in plain language with a concrete example. Feature names like "displayHint" or "stop-scoped recommendation" never reach the customer — those are agent-side translations, not interview vocabulary.
2. **Every brick-affecting answer becomes a test.** During the interview the agent maintains a **running test ledger**. Each feasibility rule, pricing component, isRequestable per-rule decision, and BrickMessage spec automatically appends a row. The ledger is the deliverable customers sign off on at Block 7 — it's the contract that gets executed by `POST /products/{id}/test-cases/run` at workflow Step 6.

If you take only one thing from this file: **the interview's output is not a spec doc, it's a spec doc + a test ledger + a manual-UAT list.** The spec doc says what we're building; the ledger says what "done" means; the manual-UAT list says what only a human can verify.

## Principles

- **Match the user's language.** German message → German interview. German copy uses the formal `Sie/Ihr` for operator/shipper-facing apps (Orbit MissionControl, Orbit Hub); only the driver app uses informal `du`. English → English. Mixed → ask. **This rule extends past the interview into the artifacts you'll author later** — brick `name`, brick `description`, marketing copy, and `requestCTAConfig` text should all match the tenant's working language. If the user is operating in German, brick names and descriptions go in German, full stop. Established German-speaking tenants have all-German brick descriptions because their operators search the brick library in German; an English description is unsearchable for them. Don't second-guess this when you reach Step 3 (authoring) — the tenant's language wins.
- **Ask focused, structured questions, never free-text walls.** Present the concrete options, one decision at a time; 1-3 questions per turn, max. The user picks; an "Other" option lets them write custom.
- **Plain language with a concrete example for every probe.** "Are there specific dates the product should be unbookable, like 2026-12-25 or company shutdown days?" — never "do you need disabledDates?".
- **Always offer free-form text on tax/legal questions.** EU/UK VAT, audience-filter fields, custom Properties — these are domain-knowledge questions where the customer often has a nuance the four options don't capture. Use "Other" actively.
- **Coarse → fine.** Start with what/who/where. Drill into rules, scheduling, pricing only after the identity is clear.
- **Hold a recap mirror after every block.** Print three things: (1) what you understood, (2) the test rows the block added to the ledger, (3) the manual-UAT items it added. Cheap and prevents 30 minutes of misunderstanding.
- **Catch hidden plurals.** When the user says "depends on…", that's often two products in disguise. Name it: "It sounds like the small-parcel and the pallet flow have different rules — should we model these as two products?"
- **Mark the unknown.** Anything the user can't answer becomes `OFFEN: …` (DE) or `OPEN: …` (EN) in the spec doc and an `OPEN-LEDGER:` placeholder in the test ledger. Never silently assume.

## What the interview produces

Three artifacts at the end, presented inline before the user signs off:

1. **Spec doc (markdown)** — sections 1-7 below, plus marketing copy.
2. **Test ledger (markdown table)** — the 1:1 mapping of brick-affecting answers → ProductTestCases the agent will create at Step 6. Columns: `#`, `name`, `category` (happy/boundary/infeasibility/surcharge/voucher/multi-stop), `expected outcome` (feasible/infeasible + price band or error key), `BrickMessages expected`, `derived from` (which interview answer).
3. **Manual UAT list** — answers that affect product behavior but **cannot** be expressed as on-platform tests. Things like audience-filter visibility, Orbit MissionControl tooltip rendering, the SchedulingWizard appearance (per `testing-sop.md` schedule output is intentionally NOT asserted in test cases), Orbit Hub storefront visibility, marketing-copy correctness.

The customer signs off on **all three**. The agent then proceeds to Step 2 (structure).

## The seven blocks

Walk through these in order. Skip a block only if the user has clearly already given that information. After every block, print the recap (understood / ledger rows added / manual-UAT items added).

### Block 1 — Identity

What is this product? Who books it? How does it differ from any existing product?

- Name (working title is fine — you'll iterate on marketing copy later).
- Customer audience (existing shippers? a new segment? a specific carrier-tier?).
- One-sentence description ("Same-day pickup and delivery within Berlin city limits up to 30 kg.").
- Demarcation: how is it different from the next-most-similar offering already on the tenant?

**Ledger contribution:** none — identity is metadata, not brick behavior.
**Manual-UAT contribution:** "marketing copy renders correctly in EN+DE on the product card."

### Block 2 — Feasibility (Machbarkeit)

Under what conditions is a transport request _eligible_ for this product? This is the most under-coverage-prone block — drill carefully.

#### 2.1 Service area

```text
Question: "What's the service area for this product?"
Header:   "Service area"
Options:
  - "Single city (e.g., Berlin only — postcodes 10*, 12*, 13*, plus 14050-14199)"
  - "Region (e.g., NRW, Bayern, Greater London)"
  - "Country-wide (e.g., all of Germany)"
  - "International (cross-border, e.g., DE↔FR↔NL)"
```

Follow up with: "Are there islands, exclusion zones, or specific postcode ranges to exclude (e.g., Helgoland, Heligoland, Channel Islands)?"

**Ledger row added:** 1 in-area happy-path test, 1 out-of-area infeasibility test (with the customer's chosen "obviously out of area" example, e.g., Berlin product → Potsdam 14467).

#### 2.2 Temperature

"Does this product require a specific temperature class — ambient (room temperature), chilled (2-8 °C), or frozen (-18 °C and below)?"

**Ledger row added (only if non-ambient):** 1 infeasibility test for a request without the matching temperature spec.

#### 2.3 Weight, dimensions, pallet count

"Are there hard limits on weight, dimensions, or pallet count? For example, 'max 30 kg per shipment', 'max 120×80×100 cm', 'max 12 Euro pallets'."

If weight: "Is the limit per shipment (each pickup-delivery pair), or total for the whole booking?"

**Ledger row added:** 1 boundary test (right at the limit), 1 over-limit infeasibility test.

#### 2.4 Dangerous goods (ADR)

```text
Question: "How does this product handle dangerous goods (ADR — flammable, toxic, corrosive, etc.)?"
Header:   "Dangerous goods"
Options:
  - "Not accepted — block the booking" (Recommended for most products)
  - "Accepted, no extra charge — driver/carrier already has ADR licence"
  - "Accepted, with surcharge — extra LineItem"
  - "Other (free text)"
```

If "accepted, with surcharge": this becomes a pricing-component answer too — append a pricing ledger row.

**Ledger row added:** 1 dangerous-goods test (either infeasibility test if blocked, or pricing test if surcharge).

#### 2.5 Custom Properties (Shipper / Shipment / Tour)

Plain ask with concrete examples. Many tenants have custom fields the rules should react to.

> "Tenants can attach custom fields to shippers, shipments, and tours — for example a shipper might have an `isKeyAccount: true` flag, a shipment might have a `hazardClass: 'IMO-3'` field, a tour might have a `customerSegment: 'pharma'` tag. Do any of your feasibility rules need to look at fields like these? If yes, which fields and what's the rule?"

If yes: each rule appends a ledger row. If the customer can't name fields, write `OPEN-LEDGER: confirm Property names with operator before authoring`.

#### 2.6 Lead time and operating-day cutoffs

> "How much notice does the customer need to give before pickup — for example, 'must be requested at least 2 hours before pickup'?"

Follow up:

```text
Question: "Is the same-day cutoff different on different weekdays?"
Header:   "Cutoff per day"
Options:
  - "No, same cutoff every day (Recommended for most products)"
  - "Yes, Friday is earlier (e.g., 10:00 instead of 12:00)"
  - "Yes, Monday is later (e.g., 14:00 to allow weekend backlog)"
  - "Yes, custom per weekday (free text)"
```

```text
Question: "How are public holidays handled?"
Header:   "Holidays"
Options:
  - "Federal German holidays only (e.g., 01.01, Easter Mon, 03.10, 25.12, 26.12)"
  - "Federal + per-Bundesland (e.g., Allerheiligen 01.11 in NRW only)"
  - "Custom holiday list — operator-managed (DataPool)"
  - "No holiday handling needed"
```

**Ledger row added:** if cutoff or holidays asymmetric: 1 weekend/holiday infeasibility test.
**Manual-UAT contribution:** holiday list rendering correctly in the SchedulingWizard.

#### 2.7 Vehicle / loads-check strategy

```text
Question: "How should we check that the loads physically fit?"
Header:   "Loads check"
Options:
  - "Just check max weight (Recommended for clear weight-cap products)"
  - "Pallet count + weight (vehicle-capacity check, no 3D)"
  - "3D bin-packing — for products with mixed-dimension pallets and operator picks vehicle class"
  - "No check needed — product is purely time-based"
```

If 3D-bin-packing: point to `references/brick-authoring.md` § "3D bin-packing" for the skeleton. Don't drill into vehicle-class catalog details in the interview — that's an authoring step. Note the answer in the ledger as `requires 3D-bin-packing skeleton + vehicle-class DataPool`.

#### 2.8 Per-rule isRequestable and BrickMessage severity

For **each** feasibility rule the customer named in 2.1-2.7, ask two crisp questions:

```text
Question: "If a request fails the [rule] check, what should happen?"
Header:   "If failed: rule X"
Options:
  - "Hide the product entirely — customer doesn't see it"
  - "Show as 'request' — customer can submit a manual request and operator handles it (Recommended for capturing leads)"
  - "Show as request, but only for known-customer audiences (combine with audience filter in Block 6)"
```

```text
Question: "How loud should the alert be when [rule] fails?"
Header:   "Alert level: rule X"
Options:
  - "Hard rejection (red — error level, default)"
  - "Soft warning (yellow — warning level, e.g., 'transit time +1 day this week')"
  - "Just informational (gray — info level, FYI only)"
```

This pair of answers expands the rule's ledger row with `isRequestable` and `messageLevel` columns and informs how the brick is authored.

**Recap pattern at end of Block 2:**

> Understood: this product covers [area], up to [weight cap], with [dangerous-goods rule], [N custom-property rules], minimum [lead time] notice, [holiday rule]. Loads check via [strategy].
>
> Test ledger added (5 rows):
>
> 1. happy-path: [in-area, mid-weight, mid-day weekday] → feasible, expect price band [X-Y €]
> 2. boundary-weight: [in-area, exactly 30 kg] → feasible
> 3. over-weight: [in-area, 50 kg] → infeasible, isRequestable=[picked], error 'overWeight', message-level 'error', EN+DE text
> 4. out-of-area: [other-region postcode] → infeasible, isRequestable=[picked], error 'outOfArea'
> 5. dangerous-goods: [in-area, ADR-3 load] → [picked outcome]
>
> Manual UAT added (1 item):
>
> 1. Holiday list shows correctly disabled in SchedulingWizard for the next 90 days.

### Block 3 — Scheduling (Zeitfenster & Laufzeiten)

When can pickups and deliveries happen, and what's the transit promise?

#### 3.1 Topology

```text
Question: "How many stops does a typical booking have, and how are they linked?"
Header:   "Topology"
Options:
  - "Point-to-point (1 pickup → 1 dropoff) — most courier and express products"
  - "Distribution (1 pickup → many dropoffs) — hub-spoke, route from a central warehouse"
  - "Collection (many pickups → 1 dropoff) — collect from suppliers, return to hub"
  - "Milk run (sequenced pickup-dropoff legs) — B2B route, cross-docking"
```

If anything but Point-to-point, immediately follow up:

```text
Question: "This requires a multi-stop TransportShape. Do you already have one we can use?"
Header:   "Shape availability"
Options:
  - "Yes, we have a multi-stop shape configured already — I'll tell you the name"
  - "No — we need to create or modify one (Orbit MissionControl step before product gating)"
  - "Not sure — please check"
```

Note this in the spec under § Structure-implications.

**Ledger row added:** if non-P2P: 1 multi-stop variant test (typical N-stop request, all feasibility rules pass).

#### 3.2 Operating days and hours

"Which weekdays does this product operate? (Mon-Fri is typical; some products run weekends; some only Tue-Thu.)"

"What are the operating hours each day — for example 08:00-18:00?"

> **These two answers MUST land on the Product entity itself**, not just inform the scheduling brick. The fields are `Product.operatingHours: { from, to }` and `Product.disabledWeekdays: number[]` (0=Sun..6=Sat — list the weekdays the product does NOT operate). Their unset defaults are wide open: `00:00:00 → 23:59:59` and `[]` (every day). A scheduling brick that reads `input.product.operatingHours` will silently inherit the all-day default if the field is left unset, and every Shipment booked through that brick will be persisted with a 00:00–23:59 time window. A common way this bug slips in: a multi-stop product is copied from a sibling product, the field is never filled in on the copy, the scheduling brick reads the empty default, and every booking gets an all-day window. Record the values explicitly in the spec doc as "Product.operatingHours = { from: 08:00:00, to: 16:00:00 }, Product.disabledWeekdays = [0, 6]" so the author at Step 3 has no excuse to leave them at default.

For multi-stop products only:

```text
Question: "Do all stops use the same operating hours, or are they different per stop?"
Header:   "Hours uniform?"
Options:
  - "Same hours at every stop (Recommended)"
  - "Pickup site has different hours from delivery (e.g., warehouse 06-22, recipient 09-17)"
  - "Different hours per stop (rare — different sites in different time zones)"
```

For point-to-point products: assume uniform hours unless the customer says otherwise. (Asking per-stop on every P2P creates fatigue.)

#### 3.3 Holiday list

> "Are there specific dates the product should be unbookable beyond just weekends — for example 2026-12-25 (Christmas Day), 2026-12-26 (Boxing Day), 2026-01-01 (New Year), or company-shutdown days?"

If yes: capture as ISO-date list. If "we don't know yet": `OPEN: holiday list to be provided by ops before go-live`.

**Manual-UAT contribution:** SchedulingWizard correctly disables those dates.

#### 3.4 Pickup window granularity

```text
Question: "How does the customer pick the pickup time?"
Header:   "Pickup granularity"
Options:
  - "Fixed slots (e.g., 08-10, 10-12, 12-14, 14-16, 16-18) (Recommended for parcel/express)"
  - "Flexible window (customer picks a 2h block within operating hours)"
  - "Exact time (customer picks 09:30 or 10:15 from a 15-minute grid)"
  - "No choice — pickup happens whenever the route reaches the address (route-driven products)"
```

#### 3.5 Same-day cutoff

> "Is there a cutoff time for same-day delivery — e.g., 'pickup before 12:00 → delivery same-day, after 12:00 → next business day'? If different from your block 2 lead-time cutoff, mention here."

#### 3.6 Show date only or date + time?

> "When the wizard tells the customer 'Delivery: tomorrow at 14:00', some products only want to show 'Delivery: tomorrow' (no time). Which fits this product better?"

Most express/courier products show date + time. Most overnight / next-day products show date only.

#### 3.7 Delivery window granularity

Same question pattern as 3.4 for delivery time.

For distribution / milk run products: "Per drop-stop, can the granularity differ (e.g., warehouse pickup is fixed-slot, customer drops are flexible)?"

#### 3.8 Transit constraint between stops

> "How long should the system reserve for transit between stops? Most products derive this from the calculated route automatically, but some need a fixed buffer (e.g., 'always at least 30 min between pickup and dropoff') or a maximum cap."

For multi-stop: "Per consecutive pair (stop 0→1, 1→2, …) computed automatically from the calculated route, or fixed values from a DataPool?"

#### 3.9 Wizard recommendations (one-click presets)

Plain ask with concrete examples:

> "Should the wizard offer one-click 'shortcuts' — like a button that pre-fills 'Pickup today before 12:00 → delivery today afternoon' or 'Pickup tomorrow morning'? Which presets fit this product?"

Follow up if the customer wants more than one preset and the product is multi-stop:

```text
Question: "When the customer clicks a preset, should it pre-fill all stops or just one?"
Header:   "Preset scope"
Options:
  - "All stops at once (one click → all dates and slots filled)"
  - "Only the next un-selected stop (so the customer reviews each in turn)"
  - "Only the pickup stop (delivery is auto-derived from transit time)"
```

This maps to `recommendations[].scope: "global" | "stop"` in the schema (don't say that to the customer).

#### 3.9b Multi-stop scheduling deep-dive (only if topology > P2P)

Skip this entire sub-block for point-to-point products. For multi-stop, ask all six questions before authoring scheduling code — they gate the brick author into the M1–M7 rule set documented in `references/multistopp-scheduling.md`. Wrong answers here cost 4-5 publish→test→fail cycles.

**Q1 — Stop count.** "How many stops does this product support? 2 (pickup + delivery), exactly 3 (pickup + 1 middle + delivery), or variable (the customer can add more middle stops)?"

```text
Header: "Stop count"
Options:
  - "Exactly 2 — point-to-point only"
  - "Exactly 3 — pickup, one middle stop, delivery (Recommended for first multi-stop iteration)"
  - "Variable — customer chooses 2 to N stops"
```

3+ stops triggers the multistopp-scheduling.md rule set (M2 middle-stop-on-day+1, M3 delivery-strictly-after-middle, M4 maxRuntime floor). 2-stop products skip those rules.

**Q2 — Operating hours topology.** "What are the operating hours? Specifically, is the carrier 24/7 or are there finite hours like 07:00–18:00?"

```text
Header: "Operating hours"
Options:
  - "Finite hours (e.g., 07:00–18:00) — typical for daytime carriers"
  - "24/7 (00:00–23:59) — long-haul / international carriers"
  - "Different — please specify"
```

24/7 dramatically worsens the kit's `windowTo`-anchored transit math: with `windowTo = 23:59`, every intermediate stop "burns" almost a full calendar day before the next leg can start. The Rule M4 `maxRuntime` floor becomes mandatory rather than belt-and-braces. Capture this answer in the spec doc — it directly drives the brick math.

**Q3 — maxRuntime formula.** "How is the maximum tour runtime computed? Most products derive it from the route duration with a multiplier (e.g., `base × 5`); some are operator-set."

```text
Header: "maxRuntime source"
Options:
  - "Derived from route × factor (e.g., total_runtime × 5) — typical"
  - "Fixed cap (e.g., 'always at most 72 hours regardless of route')"
  - "DataPool-driven (operator edits a sheet)"
```

Whichever source the customer chooses, the brick MUST apply `maxRuntime ≥ stops.length × 24h` as a floor (Rule M4). Otherwise short-route 3-stop tours produce a `latestDate` cap _before_ the recommendation's delivery date and the preset gets dropped during kit validation. Note this as a hard requirement in the spec, not a discussion point.

**Q4 — Recommendation pre-fill scope.** "When the customer clicks the ASAP / 'schnellstmöglich' card, should it pre-fill ALL stops in one click, or only pickup + delivery (leaving middle stops for the customer)?"

```text
Header: "Pre-fill scope"
Options:
  - "All stops at once — one click solves the whole tour (Recommended for the magic-feel UX)"
  - "Only pickup + delivery — customer reviews each middle stop manually"
  - "Only pickup — middle and delivery auto-derived from transit time"
```

"All stops" is the high-leverage UX but requires the full M1–M6 stack. "Only pickup + delivery" lands the customer on middle's date phase after click — defeats the magic for 3-stop tours, but avoids the M2/M3 complexity. Most customers want all-stops; default to that unless the customer signals otherwise.

**Q5 — Pickup-window discipline.** "Should the recommendation lock a tight pickup window (e.g., 'morning 08:00–12:00') or a generous one (e.g., 'anytime during operating hours')?"

```text
Header: "Pickup window"
Options:
  - "Generous — full operating-hours width, all-day option (Recommended for forwarder dispatch room)"
  - "Tight 4-hour AM window (e.g., 08:00–12:00) — feels committed but reduces operational flexibility"
  - "Tight 4-hour PM window"
```

Tight windows feel committed to the customer but kill the carrier's dispatch room. Default to a generous all-day window with a `timewindow-fixed` "Im Laufe des Tages" option referenced by the recommendation. Operators who need finer pickup control can use the `flexible` option in the manual flow.

**Q6 — Recommendation tier count.** "Should the wizard show a single ASAP card, or multiple tiers (e.g., 'ASAP', 'Standard', 'Geplant')?"

```text
Header: "Recommendation tiers"
Options:
  - "Single ASAP card (Recommended unless pricing differentiation exists)"
  - "Two tiers — ASAP and a 'plan ahead' option (e.g., D+5)"
  - "Three tiers — ASAP, Standard, Geplant"
```

Multiple tiers add cognitive load and look like price differentiation. Don't offer them unless the price genuinely differs across tiers — otherwise the customer thinks the cheaper option is being hidden behind ASAP. Single-card default ships the magic without the implication.

**Recap pattern at end of 3.9b:**

> Understood: [N]-stop product, [hours topology], maxRuntime [source + floor noted], recommendation pre-fills [scope] with [window discipline] and [tier count] cards.
>
> Implementation note recorded in spec § Structure-implications: scheduling brick must follow `references/multistopp-scheduling.md` M1–M7 rules. Maximum runtime floor: `stops.length × 24h`.
>
> Test ledger added (1-2 rows):
>
> 1. ASAP recommendation pre-fills all stops → resulting `/products/calculate` returns `type: "offer"` with all `stops[*].preset` set when selections are echoed back.
> 2. Short-route variant (e.g., 200km tour with 3 stops) → recommendation still produces dates within `latestTourEnd`.
>
> Manual UAT added (1-2 items):
>
> 1. Customer clicks ASAP card in Orbit Hub → wizard lands on Summary phase, NOT on a stop's date phase.
> 2. After publishing the brick, manually regenerate offers on any test draft (refresh address page) so `offer.schedule` carries the new recommendation.

#### 3.10 Surcharge hint on certain slots

> "Should some slots show a 'surcharge' badge in the wizard — e.g., 'Saturday delivery (+15 €)'? This helps the customer see the price impact before picking."

If yes: capture which slots get the hint and the amount. The amount becomes a pricing ledger row in Block 4.

#### 3.11 Booking window: earliest / latest date

> "How far ahead can the customer book? Most products allow 30-60 days ahead; some products only 7 days; some require at least 2 days advance booking."

If multi-stop: "Is the booking window the same for all stops, or can the pickup be booked further out than the drops?" Almost always uniform; ask only if customer signals difference.

**Recap pattern at end of Block 3:**

> Understood: [topology] product, operates [days] [hours], pickup [granularity], delivery [granularity], transit [strategy], [N] recommendations, booking window [earliest..latest].
>
> Test ledger added (1-2 rows):
>
> 1. multi-stop variant (only if topology > P2P): typical N-stop request → feasible.
> 2. weekend / holiday infeasibility (only if asymmetric): Saturday request → infeasible (weekend) or out-of-window error.
>
> Manual UAT added (3-5 items):
>
> 1. SchedulingWizard renders [granularity] correctly per stop.
> 2. Holiday list disables the right dates.
> 3. Recommendations appear and pre-fill the right stops.
> 4. (if surchargeHint enabled) Hint shows on the right slots.
> 5. (if non-P2P) TransportShape mode is `multi-stop`.

<!-- separator: keep these two callouts visually distinct without triggering MD028 -->

> Note: schedule output is **not asserted** by ProductTestCases (per `testing-sop.md`). Scheduling-correctness lives in manual UAT.

### Block 4 — Pricing (Preisbildung)

Pricing in Orbit is a composition of LineItems. Walk the customer through this as a decision tree, not a single question. **Each pricing component the customer names appends one ledger row** (a test that exercises that component).

#### 4.1 Base component

```text
Question: "What's the main component of the price?"
Header:   "Base"
Options:
  - "Flat fee (e.g., 39 € per booking, regardless of distance)"
  - "Per-km (price × distance from the calculated route)"
  - "Per-zone (lookup in a zone table, e.g., postcode → zone, zone → price)"
  - "Country-pair lookup (e.g., DE→FR = 250 €, DE→NL = 180 €)"
  - "Per-weight (e.g., 0.50 € per kg)"
```

#### 4.2 Source per component

For each component named in 4.1: "Is this rate constant in code (stable for ≥6 months) or should ops be able to edit it without engineering (DataPool)?"

If the customer says "depends on the carrier" or "we negotiate per shipper" → **DataPool is mandatory** — surface this.

#### 4.3 Multi-stop pricing variant

(Ask only if topology in Block 3 was not Point-to-point.)

```text
Question: "Does the price change with the number of stops?"
Header:   "Per-leg pricing"
Options:
  - "No — total price is the same regardless of stops (Recommended for fixed-route distribution)"
  - "Yes — each extra drop after the first adds a fee (e.g., +5 € per drop)"
  - "Yes — total distance × per-km, summed across all legs"
  - "Hybrid (free text)"
```

#### 4.4 Minimum / maximum charge

> "Is there a minimum charge that always applies (so a 1-km trip doesn't cost less than X €)? Is there a maximum cap?"

For 3D-bin-packing products: "If the chosen vehicle class affects the price (e.g., van = 39 €, truck = 89 €), tell us the per-class minimums."

#### 4.5 Surcharges and discounts

For each named surcharge, append one pricing ledger row.

- **Fuel-floater** (multiplicative, often DataPool-driven): "Do you have a fuel-surcharge factor that ops update monthly? (Common pattern: 1.085 = +8.5%.)"
- **Distance-triggered surcharge**: "Is there a long-haul surcharge that kicks in above X km — e.g., '720+ km adds 0.26 €/km on top'?"
- **Weekend / peak surcharge**: "Saturday or out-of-hours bookings cost extra?"
- **Insurance** — see 4.6.
- **Ferry / customs / toll**: "Is there a per-route fixed surcharge for ferry crossings, customs handling, or toll-heavy corridors?"

#### 4.6 Insurance pricing model

```text
Question: "If insurance is offered, how is it priced?"
Header:   "Insurance"
Options:
  - "Flat fee (e.g., 5 € per booking, regardless of value)"
  - "Per-mille of declared goods value (e.g., 1‰ — a 10,000 € shipment costs 10 €)"
  - "Tiered (e.g., 5 € up to 1000 €, 15 € up to 5000 €, 25 € above)"
  - "Not offered for v1"
```

Insurance is a real production case for **`vatPercentage: 0`** in the same offer where freight is `vatPercentage: 19`. Note this in the ledger row — the test should assert mixed-VAT in the lineItems.

#### 4.7 Bin-packing → pricing-tier handoff

(Ask only if 2.7 picked 3D-bin-packing.)

> "When the system picks the smallest vehicle that fits — does that change the price? For example, van = 39 € base, rigid truck = 79 € base, tractor = 199 € base?"

If yes: each class becomes a pricing ledger row (one test per class to verify the price tier).

#### 4.8 Extras → pricing branch

Bridge from Block 5 (Inclusions). If the customer has named extras (Liftgate, ADR-handling, etc.), for each:

> "When the customer adds the [extra] option, what's the surcharge — flat (e.g., 25 €), per-stop (5 €/stop), or percentage of base (10%)?"

Each extra-with-surcharge appends a ledger row: the test enables the extra and asserts the matching LineItem.

#### 4.9 EU+UK VAT

This is a tax decision, not a software decision. Ask it carefully and **always offer free-form** — every customer has a wrinkle.

```text
Question: "How is VAT charged for this product? All Orbit customers operate in the EU+UK, so the four common cases:"
Header:   "VAT"
Options:
  - "Standard German 19% — most domestic DE bookings (or 7% reduced for specific goods)"
  - "Reverse Charge for B2B intra-EU (e.g., DE→FR with valid VAT-ID): vatPercentage = null, no VAT row in the offer"
  - "UK 20% post-Brexit, or 0% for DE→UK exports treated as outside-EU export"
  - "Mixed (e.g., freight 19% + insurance 0% in the same offer — most common when insurance is offered)"
  - "Other — free text (use this if your accountant has a specific case)"
```

**Important things the system does NOT do automatically** (set the customer's expectation now):

- No automatic Reverse Charge detection from `Shipper.vatId`. Operator decides per product version.
- No automatic VAT-by-destination. Cross-border (DE→CH = export = 0%) is a per-product decision.
- No tenant-default VAT.
- No audit trail of VAT changes — only `validFrom` ordering is the change history.

If the customer wants reverse-charge or per-shipper VAT differentiation: that's a per-product version choice; if they want it dynamic per shipper, surface that **the brick must hardcode the rule based on a DataPool the operator commits to maintaining**. Don't promise auto-detection.

**Ledger row for VAT:** the per-component pricing tests should assert the right `vatPercentage` per LineItem. Mixed-VAT (insurance 0% + freight 19%) needs an explicit assertion.

#### 4.10 Voucher / discount codes

Plain language — and reassure the customer the engine handles it:

> "Should the customer be able to enter promo codes that reduce the price (e.g., 'WELCOME10' for 10% off)? If yes: Orbit handles the discount automatically when a voucher is valid — you don't need to write code for it. We'll set up the voucher records separately after the product is live."

If yes: append a ledger row "voucher path: input has voucherCode, expected output has discount LineItem appended by the engine".

#### 4.11 Display details (one sentence each)

- "Currency: all prices in EUR. Orbit doesn't currently support multi-currency."
- "LineItems can show as fixed amount (e.g., '+25 €') or percentage (e.g., '+10%') — we'll match what your customers expect."

**Recap pattern at end of Block 4:**

> Understood: base = [strategy], surcharges = [list], insurance = [strategy], VAT = [strategy], voucher = [yes/no].
>
> Test ledger added (one row per pricing component, typically 3-7 rows):
>
> 1. base + per-km: typical request, expect [base + km × rate] with vat 19%.
> 2. fuel-floater: same request with active surcharge → expect computed factor.
> 3. min-charge floor: 1-km request → expect minimum-charge LineItem, not 1.50 €.
> 4. insurance + mixed-VAT (if offered): request with declared goods value → expect insurance LineItem at 0% vat alongside freight at 19%.
> 5. (if multi-stop per-leg) 3-stop request → expect drop-fee LineItems for stops 2 and 3.
> 6. (if voucher) request with voucherCode → expect discount LineItem appended.
> 7. (if extras) request with extra X → expect surcharge LineItem.

### Block 5 — Inclusions and extras

What's standard, and what costs more? Keep this **focused** — every extra is brick + TransportShape config debt; default to "skip for v1" unless the customer asks for it.

#### 5.1 Standard inclusions

> "What's included in the base price — for example tracking, proof of delivery, customer notification, basic insurance?"

These usually appear as bullet points on the product card, not as priced LineItems.

#### 5.2 Extras catalog (the four most-used)

Walk these one by one:

- **Liftgate (Hebebühne)** — "Customer has no loading dock and needs a hydraulic lift on the truck. Should this be a bookable add-on for this product?"
- **Insurance** — "Should the customer be able to opt into shipment insurance (priced per Block 4.6)?"
- **ADR / Dangerous-goods handling** — "If you accept dangerous goods, should ADR be a customer-selectable add-on, or always automatic when ADR cargo is detected?"
- **Cancellation** — "Note: Orbit doesn't have an automated cancellation-window feature (no 'free until 24h before pickup' enforcement). The 'Cancellation' extra is a manual operator-side LineItem for adding a charge after the fact. So 'cancellation policy' for this product is text on the marketing copy / requestCTAConfig info, not a platform feature. What policy text do you want shown?"

For each "yes" extra: this gets wired into Block 4.8 (extras → pricing surcharge).

#### 5.3 The TransportShape config step

Tell the customer plainly:

> "Heads up: extras are configured on the **TransportShape** (`bookableExtras`), not on the product itself. After we ship the product, we'll add the [extra1, extra2] to the shape's bookable-extras list. That's an Orbit MissionControl step (Settings → TransportShapes → [shape] → Bookable Extras). We'll handle that as part of the gating step."

This pre-empts the "I created the product but the liftgate option doesn't show" follow-up.

#### 5.4 Skip-for-v1 default

```text
Question: "Any opt-in add-ons for v1, or punt to v2?"
Header:   "Extras for v1"
Options:
  - "Punt to v2 — keep v1 lean (Recommended for first-version products)"
  - "Liftgate only"
  - "Insurance only"
  - "Multiple — I'll list them"
```

**Recap pattern at end of Block 5:**

> Understood: standard inclusions = [list]. Extras for v1 = [punt / liftgate / insurance / list]. Cancellation policy = marketing text only.
>
> Test ledger added (0-N rows depending on extras): one per extra-with-surcharge.
> Manual UAT added: TransportShape.bookableExtras config done before customer can see the extras in the wizard.

### Block 6 — Capability radar (drilled-down where it matters)

After Blocks 1-5, walk the user through Orbit capabilities they may not know exist. Most customers ship a stripped-down product because they didn't know a feature was available. **Some of the items below are already answered earlier** (isRequestable per-rule in Block 2.8, recommendations in Block 3.9, vouchers in Block 4.10, extras in Block 5) — don't re-ask; just confirm.

For the remaining capabilities below, drill-down where the configuration matters; binary yes/no everywhere else creates surprises later.

#### 6.1 Audience filter — drill into fields

> "Is this product visible to all shippers, or only to a specific segment (e.g., enterprise customers only, a single team, contract group X)?"

If "only to a specific segment", follow up:

```text
Question: "Which field gates the visibility?"
Header:   "Filter field"
Options:
  - "Shipper company name (`name`) — match by name string (=, beginsWith, contains), e.g. 'all shippers whose name starts with TES'"
  - "Shipper custom property (`properties.<key>`) — tenant-defined property on the shipper itself (e.g. `properties.CustomerWithCargoSoftRate = true`)"
  - "Shipper-team custom property (`team.properties.<key>`) — property on the shipper's team (no `shipper.` prefix), e.g. `team.properties.shipperteam-is-tarifkunde = true`"
  - "Other / multiple (free text — describe the rule)"
```

Field syntax matters: there is no `shipper.id`, `shipper.team.id`, or `audienceFilter` field on the Product entity. The actual fields are `shipperFilter` and `carrierFilter` (both `RuleGroupType` from `react-querybuilder`), and the only valid field families are the three above. See `references/audience-and-extras.md` for full examples and how property keys are sourced from the tenant.

Note: this is **render-time** filtering. It cannot be expressed as a ProductTestCase (calculate ignores it). It goes to manual UAT.

**Manual-UAT contribution:** filter rule verified by logging in as a non-matching shipper and confirming the product is hidden.

#### 6.2 Sales / Purchasing / both

This isn't binary — the operator workflow is very different:

```text
Question: "Where does this product live in the operator's day?"
Header:   "Sales/Purchasing"
Options:
  - "Sales — customers book it via Orbit Hub or TransportComposer-Order. Most products."
  - "Purchasing — operators procure transports from carriers via Tour creation. The product appears in the carrier-facing flow; you'll likely set it as the shape's purchasing.defaultId."
  - "Both — same rules apply on the customer side and the carrier side. Rare; usually ends up cleaner as two products."
```

**Manual-UAT contribution:** product appears in the right operator workflow (Orbit Hub / TransportComposer-Order for sales; Tour creation for purchasing).

#### 6.3 validFrom strategy — explicit go-live date

> "When should this product start being bookable? Now (today's epoch) is the most common, but you can also schedule it for a future date — for example 2026-06-01 if a new contract starts then."

If a future date: capture it as the spec's `validFrom` and remind the agent to use that exact epoch second when creating the product version.

If a price change is also scheduled (e.g., "rates go up 1 January"): note this for follow-up — that's a future brick edit, not a v1 concern.

#### 6.4 Product info tooltips (`tooltipInfo`)

> "Is there anything the booker should learn from the info icon on the product card — beyond the short description? For example: 'Price includes two hours of waiting time at loading and unloading', 'Delivery dates are confirmed within one working day'."

This becomes `Product.tooltipInfo` — and it is **customer-visible**: Orbit Hub renders it as the info popover next to the product name on the product card. Write it as customer-facing copy in the tenant's languages, to the same standard as the product description.

There is **no operator-internal free-text field on the Product.** Internal nuance ("rates renegotiated 2026-01-01", "requires manual confirmation by sales") belongs in the ProductBrick `description` fields, which surface only in the operator's brick library.

**Manual-UAT contribution:** the info popover on the product card shows customer-appropriate copy in Orbit Hub.

#### 6.5 Orbit Hub activation

(Ask only if Block 6.2 = Sales or Both.)

> "Should this product appear in the customer-facing Orbit Hub storefront, or only inside Orbit MissionControl (TransportComposer)?"

If Orbit Hub: append a manual-UAT row "after hard-save, add product ID to the storefront's offered-products list via Orbit MissionControl Settings → Shop". The product **will not** appear in Orbit Hub until this is done — three gating layers (status / shape / storefront).

#### 6.6 Confirm earlier answers

Quick recap pass — no new probing, just confirm:

- isRequestable defaults (Block 2.8 per-rule)
- Recommendations (Block 3.9)
- DataPool needs (Block 4.2)
- Vouchers (Block 4.10)
- Extras (Block 5)

**Recap pattern at end of Block 6:**

> Understood capabilities:
>
> - Audience filter: [yes/no, fields if yes]
> - Type: [sales/purchasing/both]
> - Go-live: [now / specific epoch]
> - Tooltips: [N items]
> - Orbit Hub: [yes/no]
>
> Manual UAT added (varies):
>
> - Audience filter behavior verified by logging in as in-scope and out-of-scope shipper.
> - Tooltips render in the Orbit MissionControl product list.
> - (if Orbit Hub) Product visible in Orbit Hub after the offered-products edit.

### Block 7 — Test ledger review and sign-off

The accumulated ledger from Blocks 2-5 is now the customer's acceptance contract. Print it as a markdown table:

```markdown
| #   | Name                   | Category      | Expected outcome                     | BrickMessages | Derived from    |
| --- | ---------------------- | ------------- | ------------------------------------ | ------------- | --------------- |
| 1   | happy-path             | happy         | feasible, ≈ 45 €                     | (none)        | Block 2.1 + 4.1 |
| 2   | boundary-weight        | boundary      | feasible, ≈ Y €                      | (none)        | Block 2.3       |
| 3   | over-weight            | infeasibility | infeasible, error 'overWeight'       | error EN+DE   | Block 2.3 + 2.8 |
| 4   | out-of-area            | infeasibility | infeasible, error 'outOfArea'        | error EN+DE   | Block 2.1 + 2.8 |
| 5   | dangerous-goods        | infeasibility | (depends on 2.4 answer)              | (depends)     | Block 2.4       |
| 6   | min-charge floor       | boundary      | 1-km request → min-charge LineItem   | (none)        | Block 4.4       |
| 7   | mixed-VAT (insurance)  | surcharge     | insurance LineItem 0% + freight 19%  | (none)        | Block 4.6 + 4.9 |
| 8   | voucher path           | voucher       | discount LineItem appended by engine | (none)        | Block 4.10      |
| 9   | (if multi-stop) 3-stop | multi-stop    | feasible, expected per-leg LineItems | (none)        | Block 3.1 + 4.3 |
```

Then print the **manual UAT list** as a separate section.

Then ask the final sign-off:

```text
Question: "Do you sign off on this spec, the test ledger, and the manual-UAT list as the contract for v1?"
Header:   "Sign-off"
Options:
  - "Yes — start building (Recommended)"
  - "Fix specific points — let me tell you which"
  - "Resolve the OPEN items first"
  - "Trim the ledger — some of these aren't critical for v1"
```

If "trim": let the customer remove rows, but **always keep at least 1 happy + 1 boundary + 1 infeasibility-per-rule** (the SKILL.md hard gate at workflow Step 10).

When the user picks "start building", proceed to brick design (`references/product-anatomy.md` § brick split decisions, then `references/brick-authoring.md`). The ledger rows are now your Step 6 (capture ProductTestCases) work-list — walk them in order.

## Output: the product spec doc

End the interview with a markdown spec doc presented inline. Use this exact structure (German variant in parens):

```markdown
# Product Spec: <Name>

## 1. Identity (Identität)

- **Name (working title):** …
- **Audience:** …
- **One-liner:** …
- **Demarcation from existing products:** …

## 2. Feasibility (Machbarkeit)

- Service area: …
- Temperature: …
- Weight / dimensions / pallet count: …
- Dangerous goods: …
- Custom Properties rules: …
- Lead time + per-weekday cutoffs: …
- Holiday handling: …
- Loads-check strategy: …
- Per-rule isRequestable + message-level: (see ledger)
- OPEN: …

## 3. Scheduling (Zeitfenster)

- Topology: …
- Required TransportShape mode: single-stop / multi-stop
- Operating days + hours (uniform / per-stop): …
- Holiday list: …
- Pickup + delivery granularity: …
- Same-day cutoff: …
- Display: datetime / date-only
- Transit constraints: …
- Recommendations (with scope): …
- Surcharge hints: …
- Booking window (earliestDate / latestDate): …
- OPEN: …

## 4. Pricing (Preisbildung)

- Base component: …
- Variable components: …
- Source per component (constant / DataPool): …
- Min / max charge: …
- Multi-stop per-leg pricing: …
- Insurance model: …
- Bin-packing → pricing-tier: …
- Extras → pricing surcharges: …
- VAT strategy (EU+UK aware): …
- Voucher: …
- OPEN: …

## 5. Inclusions and extras

- Standard inclusions: …
- Extras for v1 (with surcharges): …
- Cancellation policy text (marketing-copy only): …
- TransportShape.bookableExtras config items: …
- OPEN: …

## 6. Capabilities

- Audience filter (fields if any): …
- Sales / Purchasing / both: …
- validFrom strategy + go-live date: …
- Orbit MissionControl tooltips: …
- Orbit Hub activation: …
- isRequestable defaults (per Block 2.8): …
- DataPools planned: …
- TransportShape gating target: …
- OPEN: …

## 7. Test ledger (the acceptance contract)

| #   | Name | Category | Expected outcome | BrickMessages | Derived from |
| --- | ---- | -------- | ---------------- | ------------- | ------------ |
| 1   | …    | happy    | feasible, ≈ X €  | (none)        | Block 2.1    |
| …   | …    | …        | …                | …             | …            |

## 8. Manual UAT list (not on-platform-testable)

- [ ] Audience filter: log in as in-scope and out-of-scope shipper, confirm visibility.
- [ ] SchedulingWizard renders [granularity] correctly per stop.
- [ ] Holiday list disables the right dates in the wizard.
- [ ] Orbit MissionControl tooltips render in product list.
- [ ] (if Orbit Hub) Product visible in Orbit Hub after the offered-products edit.
- [ ] (if non-P2P) TransportShape mode is `multi-stop`.
- [ ] Cancellation-policy text appears in marketing copy / requestCTAConfig info.

## Marketing copy (EN + DE)

- Name (en/de): …
- One-line description (en/de): …
- Bullet points (en/de): …
- Request CTA (en/de): …
```

Always present the spec inline and **wait for sign-off** before authoring brick code. Iteration on the spec + ledger is cheap; iteration on bricks + tests is not.

## Splitting into multiple products

Trigger phrases that mean "this is two products":

- "Depends on whether it's a parcel or a pallet."
- "If it's same-day it's flat, if it's next-day we charge per km."
- "Some carriers want a hard cut, others negotiate."
- "B2B is one thing, B2C is another."

Surface it explicitly, propose closing one product first:

> "It sounds like the same-day and next-day flows have different feasibility windows and different pricing — these will be cleaner as two separate products. Want me to focus on the same-day product first and we can do next-day after?"

## Question patterns — quick reference

Ask a focused, structured question with 2-4 options, max. Lead with the recommended option (mark it "(Recommended)"). Allow multi-select when answers can stack (e.g., "which weekdays operate"). For tax / domain questions, **always include "Other (free text)"** as the last option.

Examples already used in the script above:

- Service area (Block 2.1)
- Dangerous goods handling (Block 2.4)
- Same-day cutoff per weekday (Block 2.6)
- Holiday handling (Block 2.6)
- Loads check (Block 2.7)
- Per-rule isRequestable + alert level (Block 2.8)
- Topology (Block 3.1)
- Multi-stop hours (Block 3.2)
- Pickup granularity (Block 3.4)
- Preset scope (Block 3.9)
- Base pricing (Block 4.1)
- Multi-stop pricing variant (Block 4.3)
- Insurance pricing model (Block 4.6)
- VAT strategy EU+UK (Block 4.9)
- Audience filter field (Block 6.1)
- Sales/Purchasing/both (Block 6.2)
- Sign-off (Block 7)

## Why this works

- Plain language with examples means a logistics operator (not an engineer) can sign off without a glossary.
- The running test ledger turns "we'll write tests later" into "we agreed what done means up front" — the customer signs off on the contract before any code runs.
- Manual UAT separation prevents the silent assumption that "everything I said is automated" — the operator knows which checks they have to do by hand.
- Drilling into per-rule isRequestable and BrickMessage severity catches the most-common product-quality issue (greyed products with no explanation) at design time, not after the first customer complaint.
- EU+UK VAT framing matches the actual customer base — none of Orbit's clients ship outside this region, so a generic "uniform / mixed / null / 0%" probe is wasted vocabulary.
