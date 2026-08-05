# Authoring templates — Liquid, data, filters, barcodes

A document template's `content` (and its `fileNameTemplate`) is **HTML with Liquid** — the same
Liquid templating language used widely for text generation. Orbit renders it against real entity
data and converts the result to a PDF. This file is everything you need to write correct templates.

## Contents

- [Data objects and their root variables](#data-objects-and-their-root-variables)
- [Discovering an entity's fields](#discovering-an-entitys-fields)
- [Date and time filters](#date-and-time-filters)
- [Barcode filters](#barcode-filters)
- [The load deep-link filter](#the-load-deep-link-filter)
- [Fonts and typography](#fonts-and-typography)
- [Localisation and language fallback](#localisation-and-language-fallback)
- [Loops, conditionals, and validation](#loops-conditionals-and-validation)
- [Custom properties on a document](#custom-properties-on-a-document)

---

## Data objects and their root variables

A template declares which **data objects** it reads in its `dataObjects` array. At render time you
supply an id for each, and each becomes a **root variable** in the template, keyed by a camelCased
name:

| Data object (declared / API) | Root variable in Liquid |
| ---------------------------- | ----------------------- |
| `order`                      | `order`                 |
| `shipment`                   | `shipment`              |
| `tour`                       | `tour`                  |
| `carrier`                    | `carrier`               |
| `carrier-user`               | `carrierUser`           |
| `carrier-team`               | `carrierTeam`           |

So a template that declares `["tour","order"]` accesses `{{ tour.* }}` and `{{ order.* }}`.

Notes that matter:

- **`tour`** is enriched at render time with fields that are not part of the stored tour — you can
  use them in a document even though they are not persisted tour properties:
  - `{{ tour.driverName }}` — the assigned driver's name.
  - `{{ load.shipment.* }}` on every entry of `tour.loads` — a **curated summary** of the shipment
    that load belongs to: `id`, `displayName`, `shipperId`, `shipperName`, `extras`,
    `pickupCompanyName`, `dropoffCompanyName`. This is what lets a tour document show per-shipment
    facts (who booked it, temperature/handling requirements, the origin and destination parties)
    without declaring `shipment` as a second data object — which you cannot do per load anyway,
    since a tour carries many.
- Both tour enrichments are **best-effort**: they never fail a render. If a lookup fails or the
  load has no shipment, the fields are simply absent and render empty. Guard anything load-bearing
  with a `default` filter, e.g. `{{ load.shipment.shipperName | default: "—" }}`.
- **`carrier`** is passed through a masking step so that carrier credentials/secrets can never leak
  into a rendered document. Do not expect secret fields to be present.
- **`carrier-team`** requires `carrier` to be resolvable, so declare `carrier` alongside it.
- The engine is lenient (undefined variables and unknown filters do not hard-fail the render) — a
  typo'd path renders empty rather than throwing. That makes silent blanks the failure mode: an
  empty field usually means a wrong path, not missing data. Preview before you trust it.

## Discovering an entity's fields

The template variables mirror the entity as the API returns it. There is no separate "template
field" list to memorise — to see exactly what is available on a `tour` / `shipment` / `order` /
`carrier`, either:

1. **Fetch a real one from the API** and read its JSON — e.g. `GET {base}/tours/{id}`,
   `GET {base}/shipments/{id}`, `GET {base}/orders/{id}` — and use the property names you see.
2. **Use MissionControl's template editor**, which renders a live preview against sample data and
   lets a human confirm each placeholder resolves.

Prefer real data when you are building through the API: it is the ground truth for field names,
nesting, and which fields are actually populated for that tenant. Remember the unit conventions —
timestamps are epoch seconds, money is eurocent, dimensions cm, weight kg, countries alpha-3 — and
format them with the filters below.

## Date and time filters

Times arrive as epoch seconds. Two filters format them in Europe/Berlin local time:

- `{{ someTimestamp | formatDate: 'de' }}` → `dd.MM.yyyy` (e.g. `16.07.2026`). Any other/absent
  locale argument falls back to an ISO date.
- `{{ someTimestamp | formatTime }}` → `HH:mm` (e.g. `14:30`).

```liquid
Loaded: {{ tour.plannedStart | formatDate: 'de' }} at {{ tour.plannedStart | formatTime }}
```

## Barcode filters

Three filters turn a string value into an inline **SVG** barcode embedded in the PDF:

| Filter    | Symbology      | Practical cap                                        |
| --------- | -------------- | ---------------------------------------------------- | ------------ |
| `{{ value | code128 }}`    | Code 128 (linear, with human-readable text under it) | ~2,000 chars |
| `{{ value | qrcode }}`     | QR Code                                              | ~4,000 chars |
| `{{ value | datamatrix }}` | Data Matrix                                          | ~2,000 chars |

```liquid
<div class="label">
  <span>{{ shipment.displayId }}</span>
  {{ shipment.displayId | code128 }}
</div>
```

If the encoded value exceeds the cap, the filter renders a red **"ERROR"** placeholder SVG in the
PDF rather than throwing — the render still "succeeds", so a broken barcode is a visual defect you
only catch by looking at the output. Keep encoded payloads short (an id or a tracking string, not a
whole address block).

## Deep-link filters (scannable ORNs)

Three filters turn ids into an Orbit deep link — `orbit-cockpit://resolve?orn=orn:<tenant>:…` —
that the driver app resolves when scanned. Pipe the result into `qrcode` to make it scannable.

| Filter                                                       | Resolves to                                                      |
| ------------------------------------------------------------ | ---------------------------------------------------------------- |
| `{{ loadId \| generateLoadDeepLink: shipmentId, tenantId }}` | one physical load (the app also learns _which_ load was scanned) |
| `{{ shipmentId \| generateShipmentDeepLink: tenantId }}`     | the whole shipment                                               |
| `{{ tourId \| generateTourDeepLink: tenantId }}`             | the tour                                                         |

In a tour document every argument is already on the data object:

```liquid
{{ tour.id         | generateTourDeepLink: tour.tenant     | qrcode }}
{{ load.shipmentId | generateShipmentDeepLink: tour.tenant | qrcode }}
{{ load.id         | generateLoadDeepLink: load.shipmentId, tour.tenant | qrcode }}
```

Pick the level that matches what the row _is_: a row per pallet → load; a row per shipment →
shipment; the document footer → tour.

**Encode the deep link, never a bare id.** The app extracts the ORN from whatever it scanned; a
raw id like `B0VITJ` carries no ORN and resolves to nothing. This is the single most common way a
document's QR codes end up as dead ends.

**Give an ORN QR room.** A deep link is ~50 characters, which QR encodes as a 33×33 module grid —
roughly twice the density of a bare id. Below about 12 mm the modules get too fine for phone
cameras and office printers to read reliably. Size the QR box accordingly, and scan a printed
proof rather than trusting the on-screen preview.

## Fonts and typography

The renderer resolves fonts from a curated set it ships itself — nothing is loaded from the
reader's device, so a PDF looks the same everywhere.

**Web-safe names resolve to metric-compatible equivalents.** `Arial` and `Helvetica` render as
Liberation Sans, `Times New Roman` as Liberation Serif, `Courier New` as Liberation Mono. These
have identical character widths to their proprietary namesakes, so layouts built against the
originals do not shift.

**Families you can name directly:**

| `font-family` value                                        | Renders as                     | Use for                              |
| ---------------------------------------------------------- | ------------------------------ | ------------------------------------ |
| `Arial`, `Helvetica`                                       | Liberation Sans                | general sans-serif text              |
| `Times New Roman`                                          | Liberation Serif               | serif/letter-style documents         |
| `Courier New`                                              | Liberation Mono                | reference numbers, tabular figures   |
| `Liberation Sans` / `Liberation Serif` / `Liberation Mono` | themselves                     | same, by their real names            |
| `Noto Sans`                                                | Noto Sans                      | modern sans with wide glyph coverage |
| `Roboto Condensed`                                         | Roboto Condensed               | dense tables, narrow columns         |
| `Open Sans`                                                | Open Sans                      | the classic default sans             |
| `DejaVu Sans`                                              | DejaVu Sans                    | broad symbol coverage                |
| `sans-serif` / `serif` / `monospace`                       | Liberation Sans / Serif / Mono | generic fallbacks                    |

Regular, **bold**, _italic_, and **_bold-italic_** are real cuts for the Liberation and Noto
families (Roboto Condensed: regular + bold) — no faux styling.

**A template that sets no `font-family` at all renders in a serif face** — standard browser
behaviour. Set an explicit `font-family` on `body` in every template.

**Symbols render reliably.** Glyphs like ▲ ▼ → ❄ ✓ ● ★ fall back to symbol fonts automatically
instead of disappearing. Not covered by design: CJK scripts and colour emoji — use a custom font
(below) if a document needs them.

### Custom fonts via `@font-face`

Corporate fonts don't need to be pre-installed: declare them with a publicly reachable URL and the
renderer downloads and embeds them at render time.

```css
@font-face {
  font-family: "BrandFont";
  src: url("https://example.com/fonts/BrandFont-Regular.ttf");
}
body {
  font-family: "BrandFont", "Liberation Sans", sans-serif;
}
```

- The URL must be publicly accessible without authentication at render time.
- TrueType/OpenType files are the verified path.
- Always keep a provided family in the stack as fallback — if the URL is unreachable the text
  falls through to it instead of failing the render.
- Declare one `@font-face` per cut (regular, bold, italic) with matching `font-weight` /
  `font-style`, or the browser will fake the styling.

## Localisation and language fallback

Both `content` and `fileNameTemplate` are **localised** objects: `{ "de": "…", "en": "…", … }`. When
rendering you pass a `language` (default `"de"`). Orbit picks the content in this order:

**requested language → `de` → `en` → any available language.**

So a template only needs the languages you actually use; a render in a language the template lacks
still produces a document, in the best available fallback. Author every language you intend to
deliver in — do not rely on machine translation of the HTML.

## Loops, conditionals, and validation

Standard Liquid control flow works — iterate a tour's stops or an order's shipments, branch on a
status:

```liquid
{% for stop in tour.stops %}
  <tr>
    <td>{{ forloop.index }}</td>
    <td>{{ stop.address.city }}</td>
    <td>{{ stop.plannedArrival | formatTime }}</td>
  </tr>
{% endfor %}

{% if shipment.status == "Delivered" %}<span class="ok">Delivered</span>{% endif %}
```

Variables you define locally with `assign`, `capture`, or a `for` loop are fine and do not need to
be declared as data objects.

When a template is created or updated, Orbit **validates** it server-side and rejects an invalid
template with a `400` — the Liquid must parse, and every variable path you reference must either
resolve against the template's declared `dataObjects` or be locally defined (`assign`/`capture`/`for`).
Use this validation as a correction loop rather than fighting it: the error message is precise and
tells you exactly what to fix. Three shapes you will see, per language key:

- **Syntax error**, with line and column, e.g.
  `[de] content: Syntax error: tag {% for s in tour.stops %} not closed, line:1, col:13`
  → fix the Liquid at that position (a missing `{% endfor %}`/`{% endif %}`, a malformed tag).
- **Undeclared variable**, e.g. `[de] content: Variable "carrier" is not available.`
  → either add `carrier` to the template's `dataObjects`, or remove the reference. This is the more
  common trap: referencing `{{ carrier.name }}` while `dataObjects` is only `["tour"]` fails at save
  time, not silently at render time.
- **Property access on a non-object**, e.g.
  `[de] content: Cannot access property "service-level" on non-object "properties"`
  → see the custom-properties section below; reach the value by iterating the record rather than
  indexing into it.

So the discipline is simple: **declare every data object your content reads.** If the create/update
call 400s with a `content:` message, read the `[lang]` prefix to see which localisation failed and
the message to see whether it is a syntax fix or a missing `dataObjects` entry, correct it, and
resubmit. A template only saves once all its localisations validate.

## Custom properties on a document

Tenants define their own fields — a colour code, a delivery day, a handling flag — and Orbit carries
them on the entity as a `properties` record keyed by the property's stable id. Printing one is a
common reason to reach past the standard fields.

**Index into that record and the template will not save.** `{{ shipment.properties["colour"] }}`
fails validation with `Cannot access property "colour" on non-object "properties"`, because the
record is not addressable that way while the template is being checked. The pattern that saves and
renders is to walk the record and pick out the ids you care about:

```liquid
{% assign colour = nil %}
{% assign deliveryDay = nil %}
{% for property in shipment.properties %}
  {% case property[0] %}
    {% when "colour" %}{% assign colour = property[1] %}
    {% when "delivery-day" %}{% assign deliveryDay = property[1] %}
  {% endcase %}
{% endfor %}

{% if colour %}<span class="chip">{{ colour }}</span>{% endif %}
```

Each entry yields `property[0]` as the id and `property[1]` as the value. Assigning to locals first
also gives you a natural empty state: a property nobody filled in stays `nil`, so the `{% if %}`
simply prints nothing instead of leaving a stray label on the page.

**Property ids are tenant data, not a shared vocabulary.** The same business concept has a different
id in every tenant, and an id can be renamed. Read the ids from the tenant you are authoring for,
and treat a template that references them as belonging to that tenant.

> **Authoring in files?** Liquid tags sitting in HTML attribute position — for example
> `<tr {% if isEven %}class="band"{% endif %}>` — look like malformed attributes to HTML formatters,
> which happily rewrite them into something that no longer parses. Either keep the tag out of
> attribute position (build the class into a variable first, then print it inside the quotes), or
> exclude template files from your formatter.
