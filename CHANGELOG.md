# Changelog

All notable changes to the skills in this repo are documented here. Each skill is versioned
independently (SemVer); a change to the Orbit API that affects a skill is released as a new
version of that skill.

## 2026-08-10

### Changed

- **`orbit-products` 0.1.1** — four documentation refinements from field usage.
  - Product tooltips (`tooltipInfo`) are customer-visible: Orbit Hub renders them as the info
    popover on the product card. The spec interview now asks for customer-facing copy there and
    routes operator-internal nuance to ProductBrick descriptions, which surface only in the
    operator's brick library.
  - Test-case cohorts are preserved across every kind of hard-save. The cohort-rotation rule now
    spells out that product, brick and data-pool hard-saves all rotate cohorts, and that the
    active cohort ids belong in `keepTestCaseIds` on each of them — an empty array archives what
    exists.
  - Orbit Hub visibility follows the booking flow's shape gating (`products.sales.ids`), which is
    editable via REST; `Shop.offeredProducts` is documented as the fallback for shapes without
    sales products and as the source for the embeddable price calculator.
  - Brick authors are pointed at the geocoder's ISO country codes
    (`stop.geocoded.address.countryCode`) for country logic, since the form-submitted
    `address.country` may carry a display name.

## 2026-08-06

### Added

- **`orbit-document-templates` 0.4.0** — document how to print a tenant's custom properties.
  - Custom fields — a colour code, a delivery day, a handling flag — travel on an entity as a
    `properties` record keyed by the property's stable id. The reference now shows the pattern that
    reads them onto a document, and why assigning to locals first gives an unfilled property a
    clean empty state on the page instead of a stray label.
  - Property ids are tenant data: the same business concept carries a different id in every tenant,
    so a template that names them belongs to that tenant.
  - The save-step error list grows from two shapes to three, so a template that reaches for a
    property the long way round points at its own fix.
  - A note for anyone drafting templates as files: keep Liquid tags out of HTML attribute position,
    where formatters rewrite them.

## 2026-07-28

### Added

- **`orbit-document-templates` 0.3.0** — document the renderer's font support.
  - The curated font set: web-safe names (Arial, Helvetica, Times New Roman, Courier New) resolve
    to metric-compatible equivalents (Liberation Sans / Serif / Mono), plus Noto Sans, Roboto
    Condensed, Open Sans, and DejaVu Sans by name, with real bold/italic cuts.
  - Symbol glyphs (▲ ▼ → ❄ …) now render via automatic fallback instead of disappearing.
  - Templates without an explicit `font-family` render in a serif face — guidance to always set
    one on `body`.
  - Custom corporate fonts via `@font-face` with a publicly reachable URL, embedded at render
    time, with fallback-stack guidance.

- **`orbit-document-templates` 0.2.0** — document the render-time enrichment now available on the
  `tour` data object and the full set of deep-link filters.
  - `tour.loads[].shipment` — a curated per-load shipment summary (`id`, `displayName`,
    `shipperId`, `shipperName`, `extras`, `pickupCompanyName`, `dropoffCompanyName`), so a tour
    document can show who booked each shipment, its handling requirements, and the origin and
    destination parties without declaring a second data object.
  - `generateShipmentDeepLink` and `generateTourDeepLink` alongside the existing
    `generateLoadDeepLink`, so any row or footer of a document can carry a scannable ORN rather
    than a bare id (which resolves to nothing when scanned).
  - Guidance on sizing QR codes for ORN payloads, and on the best-effort nature of the tour
    enrichment (guard fields with `default`).

## 2026-07-16

### Added

- **`orbit-document-templates` 0.1.0** — initial release. Author, render, attach, download, and
  version document templates via the public REST API; Liquid authoring with barcode filters;
  logistics document catalogue (delivery note, loading list, shipment label, CMR, invoice, transport
  order, proof of delivery); webhook-to-automation trigger pattern.
- **`orbit-products` 0.1.0** — initial release. End-to-end Product setup/edit/audit via the public
  REST API; the four ProductBricks; DataPools; **Product Metrics**; TransportShape gating; EN/DE
  marketing copy; the product testing framework; spec-interview and EDIT/VERIFY workflows.
