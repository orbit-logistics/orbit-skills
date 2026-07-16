# Triggering generation automatically

Orbit does not generate persisted documents by itself — there is no built-in rule that says "on tour
dispatched, produce the delivery note". A stored document appears when something calls the render
endpoint. That "something" is normally the customer's own automation tool. This file is the wiring
pattern and the trust posture; it deliberately stays pointer-level on the automation tool itself,
because running that tool is the customer's side, not Orbit's.

## The pattern: Orbit webhook → automation tool → render call

```
Orbit lifecycle event ──webhook──▶ automation tool ──HTTP POST /documenttemplates/{id}/render──▶ Orbit
                                        (n8n or similar)
```

1. **Subscribe to the trigger event.** In MissionControl → Settings → Webhooks, add a webhook on the
   lifecycle event that should produce the document — for example a shipment or tour reaching a
   status such as `Routed` or `Delivered`. Webhook subscriptions can carry a filter so only matching
   payloads are delivered.
2. **Point it at the automation tool.** Give the webhook the automation tool's inbound URL. Webhooks
   support Basic auth on the receiving side.
3. **Call render from the automation tool.** An HTTP request step calls
   `POST {base}/documenttemplates/{templateId}/render`, taking the entity ids out of the webhook
   payload and building `dataObjectIds`. Include `documentLinks` so the resulting PDF is attached
   back to the entity (and, if you want a webhook confirming attachment, so that
   `document-link-action-created` fires).
4. **(Optional) download and forward.** If the workflow needs the file — email it, push it to a
   partner — add a second step calling `POST {base}/storage/download` with `document.key`, then
   fetch the presigned URL.

n8n is the automation tool Orbit customers most commonly use (its webhook trigger node + HTTP
request node map exactly onto steps 1–4), but the pattern is tool-agnostic: anything with a webhook
trigger and an authenticated HTTP request step works. Keep the tool-specific node-by-node build out
of scope here — point the user at their tool's docs and focus on the Orbit payloads.

## The document webhook

The only document-specific event you can subscribe to is:

- **`document-link-action-created`** — fires when a DocumentLink is created or updated. Payload:
  `{ documentLink, action }`. This is your "a document was attached to an entity" signal.

Consequences for automation design:

- A render call **without** `documentLinks` creates no link and therefore **fires no webhook**. An
  automation that waits for `document-link-action-created` after a link-less render will hang —
  always request the link in the render call if a downstream step depends on the event.
- There is **no** "document rendered" or "document created" webhook. Do not design around one.
- To trigger the *generation* itself, subscribe to a business lifecycle event (shipment/tour/order
  status), not to a document event — the document does not exist yet at that point.

## API keys and least privilege

The render workflow authenticates with `X-API-KEY`. Treat it as production credentials:

- **Store the key in the automation tool's own credential/secret store**, never as a literal in a
  workflow node, a script, or anything committed to version control. In n8n that is a stored
  credential referenced by the HTTP node; the equivalent exists in every serious tool.
- **Use a key scoped to the environment and the job.** A workflow that only renders and attaches
  documents does not need broad write access elsewhere. Prefer the narrowest key the customer's key
  management allows, and keep staging and production keys separate.
- **Never log or echo the key**, and never send it anywhere other than the Orbit API host for the
  chosen environment.
- Rotating the key should be a credential-store change, not a workflow edit — another reason to keep
  it out of node bodies.

## Environment discipline in automations

An automation is where a staging/production mix-up does the most damage, because it runs unattended.
Pin each workflow to one environment: the base URL and the key must both point at the same
environment, and a staging workflow must never hold a production key. When helping a user build one,
confirm which environment the workflow targets before writing any URL.
