# Logistics document catalogue

Customers ask for real documents — a Lieferschein, a Rollkarte, a label, a CMR — not "a template".
This catalogue maps each common logistics document to the Orbit **data objects** it reads, the
Liquid patterns it needs, and the gotchas specific to it. Use it to translate a request like "we
need a loading list per tour" into the right `dataObjects` and render call.

Field names differ per tenant and per entity — always confirm the actual properties by fetching a
real entity (see `references/liquid.md` → _Discovering an entity's fields_). This catalogue tells
you _which entities_ and _what to put on the page_, not tenant-specific property ids.

---

## Delivery note — "Lieferschein"

The document that travels with the goods and is signed on delivery. Lists what is being delivered,
from whom, to whom.

- **Reads:** `tour` and/or `shipment` (often `order` too, for customer/reference data).
- **On the page:** consignor and consignee addresses, the shipment reference / display id, an
  itemised list of loads (iterate `shipment.loads` or the tour's loads), quantities, weights (kg),
  planned delivery date (`formatDate`), and a signature area.
- **`documentType`:** `delivery-note`. Attach it to the `shipment` (or `tour`) via `documentLinks`.
- **Gotcha:** one physical delivery note per stop/shipment, not per tour — if a tour has several
  drop-offs, render one document per shipment rather than cramming a tour into a single note.

## Loading list — "Rollkarte" / "Ladeliste"

The driver's plan for a tour: the ordered stops and what to load/unload at each. Printed and handed
to the driver, or shown in the cab.

- **Reads:** `tour` (with its stops and loads); often `carrier` / `carrier-user` for the driver
  block.
- **On the page:** the tour display id and date, the driver/vehicle, then a table iterating
  `tour.stops` in order (`{% for stop in tour.stops %}`) — sequence number, address, time window
  (`formatTime`), and the loads to handle at that stop. A deep-link QR per row (and one for the
  tour in the footer) lets staff and drivers scan straight back into the system.
- **Per-shipment detail:** each entry of `tour.loads` carries a `load.shipment` summary resolved at
  render time — `shipperName`, `extras`, `pickupCompanyName`, `dropoffCompanyName`, `displayName`.
  That is what makes a loading list actually useful: who the goods belong to, which party they came
  from and go to, and any handling requirement (e.g. a temperature `extra`) shown per row. Guard
  each with `default` — the enrichment is best-effort.
- **`documentType`:** `loading-list`. Attach to the `tour`.
- **Gotchas:** (1) stop order is the whole point — rely on the tour's stop ordering, and show
  `forloop.index` as the visible sequence. Don't sort client-side in ways that diverge from the
  planned route. (2) Only the curated `load.shipment` summary is on a tour load — not the full
  shipment. If you need a field that is not in that summary, render a separate shipment document
  instead of expecting it here.

## Shipment / parcel label

A small-format sticker for a package or pallet, dominated by a scannable barcode.

- **Reads:** `shipment` (sometimes `order` for the recipient block).
- **On the page:** recipient address, the shipment/tracking id encoded as a **barcode**
  (`{{ shipment.displayId | code128 }}` or `| qrcode`), and a human-readable id beneath it. Weight,
  piece count, and any handling flags.
- **`documentType`:** `label`. Attach to the `shipment`.
- **Gotchas:** (1) keep the barcode payload short — an id, not an address — or it renders the red
  ERROR placeholder. (2) Labels are a fixed physical size; set the page/box dimensions in CSS in the
  HTML so the PDF matches the label stock.

## CMR consignment note

The international road-freight consignment note (CMR convention). A structured multi-box form with
consignor (box 1), consignee (box 2), carrier (box 16), goods, and successive-carrier fields.

- **Reads:** `shipment` and/or `tour`, `carrier`, and `order` — a CMR spans all three parties, so it
  usually declares several data objects at once.
- **On the page:** the fixed CMR box layout in HTML/CSS, filled from the three parties; goods
  description, gross weight (kg), number of packages; place and date of taking over the goods and of
  delivery (`formatDate`); signature/stamp areas for sender, carrier, and consignee.
- **`documentType`:** `cmr`. Attach to the `shipment` (and optionally the `tour`).
- **Gotcha:** the CMR layout is regulated — reproduce the standard box structure faithfully in CSS;
  this is a form, not free prose. Keep country codes in ISO alpha-3 as Orbit stores them.

## Invoice / freight invoice

A billing document for a completed transport.

- **Reads:** `order` (and `tour`/`shipment` for the delivered detail); carrier or shipper party
  data as needed.
- **On the page:** invoice number and date, biller and recipient, line items with amounts, subtotal,
  VAT, and total. **All money is eurocent** — divide/format for display in the template.
- **`documentType`:** `invoice`. Attach to the `order`.
- **Gotchas:** (1) eurocent → currency formatting is on you in the template; a raw `2450` is
  €24.50. (2) Invoices are legally retained — prefer creating a new document per invoice rather than
  `upsert`-versioning an existing one, so each issued invoice is immutable.

## Transport order — "Transportauftrag"

The order a carrier receives to execute a tour — the instruction sheet, not the customer invoice.

- **Reads:** `tour`, `carrier` (and `carrier-user`/`carrier-team` for the assignee).
- **On the page:** the tour reference, agreed price/terms, the stop sequence and time windows, the
  assigned carrier and driver, and any special requirements/extras.
- **`documentType`:** `transport-order`. Attach to the `tour`.
- **Gotcha:** show the carrier-facing agreed terms, not internal margins — mind what belongs in
  front of a carrier. Use `accessRules` to scope visibility if the same document is linked for
  multiple roles.

## Proof of delivery (POD)

Confirmation that goods were delivered — often a rendered summary that references the captured
signature/photos.

- **Reads:** `tour`/`shipment` for the delivery detail.
- **On the page:** delivered items, delivery date/time, recipient name, and delivery status per
  stop.
- **`documentType`:** `proof-of-delivery`. Attach to the `shipment`; when it belongs to a specific
  stop, use `slotType: "proof"` (or `"stop_document"`) with the stop position in `slotContext`.
- **Gotcha:** the _captured_ proof (the driver's photos and signature taken in the mobile app) is a
  separate concept from a _rendered_ POD document. This template produces a paper summary; it does
  not replace the in-app capture. If the captured images must appear, reference them by their
  document links rather than expecting raw image data in the template variables.

---

## Choosing `documentType` and slots

`documentType` is free text — it is the label operators see and filter by, and the practical stand-in
for the "type" a template does not have. Use stable, lower-case, hyphenated values
(`delivery-note`, `loading-list`, `label`, `cmr`, `invoice`, `transport-order`,
`proof-of-delivery`) consistently across renders so downstream filtering works.

`slotType` defaults to `general`. Reach for `proof` / `stop_document` only when the document belongs
to a specific stop (POD, stop paperwork), and `property` only when filling a custom document
Property slot.
