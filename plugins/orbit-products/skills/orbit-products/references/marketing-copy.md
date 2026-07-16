# Marketing Copy

Patterns for EN + DE product metadata. Read when filling `name`, `description`, `bulletPoints`, `tooltipInfo`, `requestCTAConfig`, `otherOfferSelectedText`, and any `BrickMessage.text`.

## The two style rules to internalize

1. **German is formal: `Sie / Ihr / Ihnen`.** German copy uses the formal `Sie/Ihr` for operator/shipper-facing apps (Orbit MissionControl, Orbit Hub); only the driver app uses informal `du`. Never `du / dein / dir` in product metadata — operators and shippers are professional users; the informal form is wrong.
2. **English uses Title Case for headings, German uses sentence case.** Names, bullet titles, and CTAs are Title Case in EN: `"Same-Day Berlin Courier"`. The same in DE follows German orthography: `"Same-Day-Kurier Berlin"` — only nouns and proper nouns capitalized.

The rest is craft. Below: per-field guidance with examples.

## `name`

Short, recognizable, scannable in a list. Treat it like a SKU label.

| Field | Good                        | Bad                             | Why                                                      |
| ----- | --------------------------- | ------------------------------- | -------------------------------------------------------- |
| EN    | `"Same-Day Berlin Courier"` | `"Our Premium Courier Service"` | Specific scope (Same-Day, Berlin) beats marketing fluff. |
| DE    | `"Same-Day-Kurier Berlin"`  | `"Unser Premium-Kurierservice"` | Same. Note hyphenation per German rules.                 |

Length: ≤ 40 chars. If you can't fit the geography or speed in 40 chars, you're trying to say too much.

## `description`

The product's elevator pitch. One or two short sentences. Tells the customer what they get and the most distinctive constraint.

| Lang | Example                                                                            |
| ---- | ---------------------------------------------------------------------------------- |
| EN   | `"Pickup and delivery within Berlin city limits, same business day. Up to 30 kg."` |
| DE   | `"Abholung und Zustellung innerhalb von Berlin am selben Werktag. Bis 30 kg."`     |

Don't list every rule (`bulletPoints` does that). Don't write three paragraphs. Customers read the first 12 words and decide.

## `bulletPoints`

3-5 short feature highlights with icons. Each `text: { en, de }` is a fragment, not a sentence.

`icon` is a free-form string. The operator UI accepts **either** form below — pass through whatever the user gives you, don't normalize:

- **Mantine icon name** — a string like `"Clock"`, `"MapPin"`, `"Package"`. Used by tenants who pick from Orbit's built-in icon picker.
- **SF Symbols glyph** — a single Unicode character from Apple's SF Symbols set, like `"􀐫"`, `"􀉉"`, `"􀋓"`, `"􀋂"`. Used by tenants whose operators copy glyphs out of the macOS SF Symbols app (some production tenants do this — operators paste the glyph straight from the picker).

Both render correctly today. There's no "right" answer; mirror the tenant's existing convention. If you're editing a product whose other bullet points use SF Symbols glyphs, keep using glyphs. If they use Mantine names, stay with names. Don't translate one to the other.

```jsonc
// Mantine-name style (greenfield, English-speaking tenants)
[
  { "icon": "Clock",   "text": { "en": "Same-day delivery",        "de": "Lieferung am selben Tag" } },
  { "icon": "MapPin",  "text": { "en": "Berlin city limits",       "de": "Innerhalb Berliner Stadtgrenzen" } },
  { "icon": "Package", "text": { "en": "Up to 30 kg per shipment", "de": "Bis 30 kg pro Sendung" } },
  { "icon": "Bell",    "text": { "en": "Live tracking & ETA",      "de": "Live-Tracking und ETA" } }
]

// SF Symbols glyph style (production tenants that paste glyphs from the SF Symbols picker)
[
  { "icon": "􀐫", "text": { "en": "",                  "de": "Taggleiche Abholung möglich" } },
  { "icon": "􀉉", "text": { "en": "",                  "de": "Sofort-Zustellung" } },
  { "icon": "􀋓", "text": { "en": "",                  "de": "Inkl. Sendungsverfolgung" } },
  { "icon": "􀋂", "text": { "en": "",                  "de": "Premium Fixtermin-Zustellung" } }
]
```

Rules:

- ≤ 6 words per bullet.
- Start with the noun or verb that carries the meaning. "Same-day delivery", not "We offer same-day delivery".
- Don't repeat what's in `name` or `description`.

## `tooltipInfo`

Optional. Use for "why is this product more expensive?" or "what counts as same-day?" — operator-facing nuance that doesn't fit on the card. Same length discipline as `description`.

## `requestCTAConfig`

The text shown when the product is in "request" state (infeasible/unpriced but `isRequestable`). Three optional fields: `title`, `info`, `text` — all `Localization`.

```js
{
  title: { en: "Request a custom quote", de: "Individuelles Angebot anfragen" },
  info:  { en: "We'll respond within 1 business day.", de: "Wir antworten innerhalb eines Werktages." },
  text:  { en: "Send Request", de: "Anfrage senden" },  // the button label
}
```

Make it clear what happens after the click. "Send Request" is good; "Submit" is too vague.

## `otherOfferSelectedText`

Shown when the user has another offer selected and is hovering this one. Subtle nudge, not a sales pitch.

```js
{ en: "Switch to this offer", de: "Zu diesem Angebot wechseln" }
```

Optional — leave undefined and Orbit shows a sensible default.

## `BrickMessage.text`

Short, plain-language, ends with what to do next when applicable. Three levels:

| Level     | When                                         | Example                                                                                                                                                |
| --------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `info`    | Neutral context.                             | EN: `"Standard transit time is 1 business day."` / DE: `"Reguläre Laufzeit beträgt 1 Werktag."`                                                        |
| `warning` | Bookable but with a caveat.                  | EN: `"Pickup after 11:00 will be delivered the next business day."` / DE: `"Abholungen nach 11:00 Uhr werden am nächsten Werktag zugestellt."`         |
| `error`   | Used to explain why a product is infeasible. | EN: `"Distance 850 km exceeds the 500 km limit for this product."` / DE: `"Entfernung 850 km überschreitet die Grenze von 500 km für dieses Produkt."` |

Copy rules:

- No jargon (`CONFLICT`, `payload`, `mutation`). Domain language only.
- No error codes or stack traces.
- Title ≤ 60 chars (BrickMessage has no title field, but the `text` body should still be short).
- Be specific about cause and remedy. `"Distance exceeds limit"` is worse than `"Distance 850 km exceeds the 500 km limit"`.

## `LineItem.name`

Customer sees this on the price breakdown. Treat it like a receipt line item.

| Good                                        | Bad                  |
| ------------------------------------------- | -------------------- |
| `"Distance"` / `"Entfernung"`               | `"distanceKmCharge"` |
| `"Fuel surcharge"` / `"Kraftstoffzuschlag"` | `"fuel"`             |
| `"Loyalty discount"` / `"Treuerabatt"`      | `"discount"`         |

Match the granularity of the line item — a single line for "Distance" beats fifteen lines for each kilometer band.

## Spec → metadata mapping cheat-sheet

When you finish the spec interview, the spec doc should already have most of this. Map fields like so:

| Spec field                            | Product field                                                       |
| ------------------------------------- | ------------------------------------------------------------------- |
| Working title                         | `name`                                                              |
| One-liner                             | `description`                                                       |
| Top 3-5 features                      | `bulletPoints`                                                      |
| "Why is this more expensive?" tooltip | `tooltipInfo[0]`                                                    |
| Request mode CTA                      | `requestCTAConfig.text`                                             |
| Service area                          | bullet + feasibility brick error message                            |
| Operating hours                       | bullet + scheduling brick + product-level `operatingHours` fallback |
| Pricing model                         | LineItem names + `description` only if novel                        |
| Cancellation policy                   | `tooltipInfo` (operator-facing)                                     |

If the spec didn't capture a field, ask the user a focused, structured question rather than inventing.

## Anti-patterns to avoid

- **Marketing-speak that's empty.** "Premium service tailored to your needs" tells the customer nothing.
- **Mismatched specificity across EN and DE.** If EN says "Up to 30 kg", DE says "Bis 30 kg" — not "Bis zu maximal dreißig Kilogramm".
- **English text in DE fields.** `description.de = "Same-day delivery available"` is broken localization.
- **Untranslated jargon.** "Same-day" is widely understood in DE business and OK to leave; "white-glove" is not. Translate or replace.
- **Long bullet points that read like sentences.** Bullets are fragments. Sentences are the description.
