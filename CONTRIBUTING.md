# Contributing

This repo is maintained by Orbit. It's open for reading, forking, and adapting under the
[Apache-2.0 licence](LICENSE). We don't use GitHub Issues or PRs for intake — **reach us at
support@orbit.do** with bugs, requests, or questions.

If you're authoring or updating a skill (internally, or in a fork), follow the rules below. CI
(`.github/workflows/validate.yml`) enforces the mechanical ones.

## Skill layout

Each skill ships as a plugin so it's installable via the Claude Code plugin marketplace:

```
plugins/<skill-name>/
├── .claude-plugin/plugin.json     # name, description, version, author
└── skills/<skill-name>/
    ├── SKILL.md                   # frontmatter + workflow (keep < 500 lines)
    ├── references/*.md            # loaded on demand (progressive disclosure)
    └── scripts/*                  # optional; read secrets from env, never hard-code
```

- The skill folder name **must equal** the `name` in `SKILL.md` frontmatter, and equal the plugin
  name. Lowercase letters, numbers, hyphens only. Never contains "claude" or "anthropic".
- `description` in frontmatter: what it does **and** when to trigger, third person, ≤ 1024 chars.
- Every skill is **self-contained** — references and scripts live inside the skill, one level deep.
  There is no shared cross-skill library on purpose (portability beats DRY for a distributed
  artifact). Keep domain facts consistent by copying from the conventions below, not by linking out.

## Shared conventions (copy these into each skill; keep them identical)

Every Orbit skill must state and honour the same platform facts:

- **Base URL** — `https://api.{stage}.orbit.do/v5`, where `{stage}` is `staging` or `production`.
- **Auth** — header `X-API-KEY: <key>` (a literal value, **not** a `Bearer` token).
- **Environment first** — always confirm `staging` vs `production` before any mutating call; never
  assume production. A key is bound to one tenant and one environment.
- **Units & formats** — timestamps are Unix **epoch seconds** (GMT); money is **eurocent** (integer);
  dimensions **cm**; weight **kg**; coordinates decimal degrees; countries ISO 3166-1 **alpha-3**.
- **Secrets** — read keys from the environment or the automation tool's credential store; never
  hard-code, print, or commit them.
- **Identifiers** — Tour ids are 5-char codes; Shipment/Order ids are 6-char codes; most other
  entities are UUIDs.

## Domain glossary (one-liners — reuse verbatim)

- **Tour** — a planned route with an ordered list of stops, assigned to a carrier/driver/vehicle.
- **Shipment** — a single customer order being transported (one pickup, one dropoff).
- **Order** — a customer booking grouping one or more shipment requests.
- **Carrier** — a transport company executing deliveries for the operator.
- **TransportShape** — a configurable template controlling which fields and products appear in the
  booking composer.
- **Product** — a versioned, code-driven logistics offering (pricing/feasibility/scheduling), gated
  through a TransportShape.
- **Document** vs **DocumentTemplate** — the template is the recipe (HTML + Liquid); the document is
  the generated, versioned PDF.

## No vendor leaks (hard rule — CI-checked)

Skill text is customer-facing. **Name no infrastructure vendors.** Companies/products are out;
languages, formats, and syntaxes are fine.

- ❌ AWS, Lambda, DynamoDB, Cognito, EventBridge, S3, CloudWatch, Meilisearch, Postmark, Expo,
  HERE Maps (in prose), internal solver/codenames, internal tenant/customer names, internal ticket
  IDs, repo paths.
- ✅ Describe the behaviour instead ("the execution logs", "the datastore", "the geocoder"). Liquid,
  cron, ISO/E.164 formats, TypeScript, and the customer's own tools (e.g. n8n) are fine.
- Field/type names that already carry a vendor and are part of the wire/type contract (e.g. a
  DataPool field name, an injected route type) may stay — keep the surrounding description neutral.

## What CI checks

- `SKILL.md` frontmatter present and valid: `name` (regex, no reserved words), `description`
  (non-empty, ≤ 1024 chars).
- Folder name == frontmatter `name` == plugin name.
- Forward-slash relative paths only (no absolute or backslash paths).
- No-vendor-leaks grep across all skill text.
- `marketplace.json` and each `plugin.json` parse as valid JSON.

Run it locally: `python3 scripts/validate_skills.py`.
