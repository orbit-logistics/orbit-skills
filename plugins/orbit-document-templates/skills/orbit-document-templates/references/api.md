# v5 REST API — documents reference

Everything the public Orbit v5 API exposes for document templates, documents, downloads, and the
one document-related webhook. Field names are exact — use them verbatim.

## Contents

- [Auth, base URL, conventions](#auth-base-url-conventions)
- [Document templates](#document-templates)
- [Render a template to a PDF](#render-a-template-to-a-pdf)
- [Download a document](#download-a-document)
- [List and manage documents](#list-and-manage-documents)
- [Webhook](#webhook)
- [Pagination](#pagination)

---

## Auth, base URL, conventions

- **Base URL:** `https://api.orbit.do/v5` (production) or `https://api.staging.orbit.do/v5`
  (staging). Confirm the environment with the user first.
- **Auth header:** `X-API-KEY: <key>` (literal value, not `Bearer`). Case-insensitive header name.
  Missing/invalid → `401`.
- **Units & formats** (apply everywhere, including inside templates):
  - timestamps: **Unix epoch seconds**, GMT
  - money: **eurocent** (integer)
  - dimensions: **cm**; weight: **kg**
  - coordinates: decimal degrees
  - countries: ISO 3166-1 **alpha-3** (e.g. `DEU`, `FRA`, `GBR`)
- A key is bound to one tenant and one environment.

---

## Document templates

Routes are mounted directly under the base URL. Note the path is `documenttemplates` — one word, no
hyphen.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/documenttemplates` | List templates for the tenant (paginated) |
| `GET` | `/documenttemplates/{templateId}` | Get one template |
| `POST` | `/documenttemplates/{templateId}/actions` | Create or update a template |
| `POST` | `/documenttemplates/{templateId}/render` | Render to a PDF (see below) |

There is **no delete endpoint.** Deletion is only available in MissionControl.

### The template object

```jsonc
{
  "id": "<uuid>",
  "tenantId": "<tenant>",
  "name": "Lieferschein DE",              // 1–100 chars; carries the informal "type"
  "dataObjects": ["tour", "order"],        // which entity types the template reads
  "fileNameTemplate": {                    // localised; each value is itself a Liquid string
    "de": "Lieferschein_{{ tour.id }}.pdf",
    "en": "DeliveryNote_{{ tour.id }}.pdf"
  },
  "content": {                             // localised HTML with Liquid; see references/liquid.md
    "de": "<html>…</html>",
    "en": "<html>…</html>"
  },
  "createdAt": 1737045600,
  "updatedAt": 1737049200
}
```

`dataObjects` allowed values: `order`, `shipment`, `tour`, `carrier`, `carrier-user`,
`carrier-team`. (These are what the template *reads*; a rendered document can be *attached* to a
wider range of entity types — see the render endpoint's `documentLinks`.)

### Create or update (the actions endpoint)

Create and update are collapsed into `POST /documenttemplates/{templateId}/actions`. The body is a
discriminated union on `type`, and **every action wraps its fields in a `payload` object** —
`{ "type": …, "payload": { … } }`. A flat body (fields next to `type`) is rejected with a `400`
`ZodError` complaining that `payload` is missing.

- **Create** — the path segment **must be the literal `new`**:

  ```bash
  curl -sS -X POST "$ORBIT_BASE_URL/documenttemplates/new/actions" \
    -H "X-API-KEY: $ORBIT_API_KEY" -H "Content-Type: application/json" \
    -d '{
      "type": "create",
      "payload": {
        "name": "Lieferschein DE",
        "dataObjects": ["tour"],
        "fileNameTemplate": { "de": "Lieferschein_{{ tour.id }}.pdf" },
        "content": { "de": "<html>…</html>" }
      }
    }'
  ```

- **Update** — use the real template id and one of (each with its own `payload`):
  - `{"type":"update-content","payload":{"content":{…}}}` — replace the HTML only
  - `{"type":"update-metadata","payload":{"name":…,"dataObjects":[…],"fileNameTemplate":{…}}}`
  - `{"type":"update","payload":{"content":{…},"name":…,"dataObjects":[…],"fileNameTemplate":{…}}}` — content + metadata together

  Using `new` for a non-create action, or a real id with `type:"create"`, is a `400`.

Both return the template after the action.

---

## Render a template to a PDF

`POST /documenttemplates/{templateId}/render` — resolves the supplied ids to entities, fills the
template, converts to PDF, stores it, and optionally attaches it.

### Request body

```jsonc
{
  "dataObjectIds": {                 // one id per data object the template declares
    "tour": "<tourId>",
    "order": "<orderId>"
  },
  "language": "de",                  // optional; default "de"; falls back if absent in template
  "documentLinks": [                 // optional; attach the PDF to entities
    {
      "targetEntityType": "tour",    // wider set than dataObjects: tour, shipment, order,
      "targetEntityId": "<tourId>",  //   carrier, vehicle, shipper, load, …
      "slotType": "general",         // optional; default "general".
                                     //   "proof"/"stop_document" pin to a stop,
                                     //   "property" fills a property slot
      "slotContext": {},             // slot-specific: stop position, or { propertyId }
      "documentType": "delivery-note", // free-text label shown in the UI
      "accessRules": {               // optional; per-role visibility
        "shipperVisibility": "visible",   // "visible" | "none" | "restricted"
        "operatorVisibility": "visible",
        "carrierVisibility": "visible"
      }
    }
  ],
  "upsert": false                    // optional; see below
}
```

- **`dataObjectIds`** must cover exactly the template's declared `dataObjects`. A missing or unknown
  type is a `400`.
- **`documentLinks`** is optional. Without it the PDF is stored but attached to nothing (and no
  webhook fires — see below).
- **`upsert: true`** appends a new **version** to the document already filed for this template +
  `documentLinks[0]` key, instead of creating a new document. It requires **exactly one**
  `documentLinks` entry. Serialise concurrent upserts against the same document — they can collide
  on the version id.

### Response

```jsonc
{
  "document": {
    "id": "<uuid>",
    "name": "Lieferschein_12345.pdf",
    "key": "documents/<tenantId>/<documentId>/Lieferschein_12345.pdf",  // NO "public/" prefix
    "fileType": "application/pdf",
    "fileSize": 24680,
    "versions": [ … ],
    "latestVersionId": 1
  },
  "documentLinks": [                 // present only if you requested links
    { "id":"<uuid>", "documentId":"<uuid>", "targetEntityType":"tour",
      "targetEntityId":"<uuid>", "slotType":"general" }
  ]
}
```

The response gives you **metadata, not the file**. To get the PDF bytes, take `document.key` and
call `/storage/download`.

Errors: `400` (missing/invalid data objects or ids, or a render error), `401` (bad key), `404`
(template not found).

---

## Download a document

`POST /storage/download` — turns a document's storage key into a presigned URL valid for **15
minutes**.

```bash
curl -sS -X POST "$ORBIT_BASE_URL/storage/download" \
  -H "X-API-KEY: $ORBIT_API_KEY" -H "Content-Type: application/json" \
  -d '{"key":"documents/<tenantId>/<documentId>/<fileName>"}'
# → { "url": "https://…presigned…" }
```

- Pass `document.key` **exactly as the render (or list) response returned it** — do not add or strip
  any prefix. The endpoint prepends its internal prefix and validates the key against your tenant;
  a key that already carries the prefix is rejected with `403`.
- The returned `url` is a direct GET link to the PDF; fetch it to save the bytes. It expires after
  15 minutes — generate it just-in-time.

---

## List and manage documents

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/documents` | List documents (filter `uploadStatus`, `fileType`, `from`/`to` epoch secs) |
| `GET` | `/documents/{targetEntityType}/{targetEntityId}` | **List an entity's linked documents** |
| `POST` | `/documents` | Create a document with a presigned upload URL (upload-your-own flow) |
| `POST` | `/documents/{documentId}/actions` | `create-version`, `delete`, `edit-metadata` |
| `POST` | `/documents/links/{documentLinkId}/actions` | `create-link`, `delete-link`, `edit-link` (use `new` to create) |

To see the documents on a tour/shipment/order, call
`GET /documents/{targetEntityType}/{targetEntityId}` — e.g. `GET /documents/tour/<tourId>`. Each item
is a link plus the embedded document (with `key`, `versions`, …), optionally filtered by `slotType`.
Download any of them via `/storage/download` with the embedded `document.key`.

`POST /documents` (upload-your-own): returns `{ document (uploadStatus:"inUpload"), uploadUrl, key }`;
`PUT` the bytes to `uploadUrl`; the status flips to `completed` once stored. New versions come from
`POST /documents/{documentId}/actions` with `type:"create-version"`, which returns a fresh
`uploadUrl`.

---

## Webhook

Only one document-related event is subscribable as a webhook:

- **`document-link-action-created`** — fires when a DocumentLink is created or updated (i.e. a
  document gets attached to an entity, including template-rendered PDFs that request
  `documentLinks`). Payload: `{ documentLink, action }`.

A render **without** `documentLinks` creates no link and therefore **fires no webhook**. There is no
"document rendered" or "document created" webhook. Subscribe and configure webhooks in
MissionControl → Settings → Webhooks; see `references/automation.md`.

---

## Pagination

Cursor-based, but note the field name differs between the two families:

- **Templates** (`GET /documenttemplates`): query `cursor`, `limit`, `sorted`; response
  `{ items, cursors: { after } }`. Pass `cursors.after` back as the next `cursor`.
- **Documents** (`GET /documents…`): response `{ items, cursor }` (flat). Pass `cursor` back.
