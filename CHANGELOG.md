# Changelog

All notable changes to the skills in this repo are documented here. Each skill is versioned
independently (SemVer); a change to the Orbit API that affects a skill is released as a new
version of that skill.

## 2026-08-05

### Added

- **`orbit-document-templates` 0.4.0** — document how to print a tenant's custom properties.
  - Custom fields arrive as a `properties` record keyed by the property's stable id. Indexing into
    it directly stops the template from saving; the reference now shows the iteration pattern that
    works, and explains why assigning to locals first gives you a clean empty state.
  - Adds the corresponding validation error — "Cannot access property … on non-object" — to the
    list of messages the save step can return, alongside the syntax and undeclared-variable shapes.
  - Notes that property ids belong to the tenant you are authoring for, and are not a shared
    vocabulary between tenants.
  - Adds a caution for anyone drafting templates as files: HTML formatters rewrite Liquid tags that
    sit in attribute position into markup that no longer parses.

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
