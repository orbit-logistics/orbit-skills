# Orbit Skills

*Do more. With Orbit.*

Official [Agent Skills](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview)
for **Orbit** — the AI-first Logistics Operating System. Each skill teaches your AI agent how to
accomplish a real Orbit task end-to-end against Orbit's **public REST API** — no internal access,
just your API key.

The Agent Skills format (`SKILL.md`) is an [open standard](https://agentskills.io), so these skills
work in Claude Code, claude.ai, and other agents that support it (OpenAI Codex, Cursor, Gemini CLI,
Windsurf, …) — see [Install](#install).

Maintained by Orbit. **Official and supported** — see [Support](#support).

## Available skills

| Skill | What it does |
| --- | --- |
| [`orbit-document-templates`](plugins/orbit-document-templates) | Author, render, attach, and version document templates — delivery notes (Lieferschein), loading lists (Rollkarte), shipment labels, CMR consignment notes, invoices — generated as PDFs from Tour, Shipment, Order, and Carrier data. HTML with Liquid syntax and barcode filters. |
| [`orbit-products`](plugins/orbit-products) | Set up, edit, or audit an Orbit Product (a versioned, code-driven logistics offering composed of ProductBricks) end-to-end — bricks, DataPools, Product Metrics, TransportShape gating, EN/DE marketing copy, and the product testing framework. |

More skills will be added over time. Each is self-contained.

## Install

Skills don't sync across surfaces — pick the path for your agent.

### Claude Code — plugin marketplace (recommended)

```
/plugin marketplace add orbit-logistics/orbit-skills
/plugin install orbit-document-templates
/plugin install orbit-products
```

Update later with `/plugin marketplace update orbit-skills`.

### Claude Code — manual

Copy a skill folder into your skills directory:

```bash
cp -R plugins/orbit-products/skills/orbit-products ~/.claude/skills/
```

### claude.ai

Zip a skill folder (the inner `skills/<name>/` directory) and upload it under
Settings → Capabilities → Skills.

### Other agents (OpenAI Codex, Cursor, Gemini CLI, Windsurf, …)

The `SKILL.md` format is an [open standard](https://agentskills.io) that many agents read, not just
Claude. To use a skill elsewhere, place the skill folder — the inner
`plugins/<name>/skills/<name>/` directory — wherever your agent looks for skills, and check your
agent's documentation for the exact location. The skills are written tool-agnostically, so any
capable agent can follow them.

```bash
# reuse a skill with another agent — copy its folder into that agent's skills directory
cp -R plugins/orbit-products/skills/orbit-products <your-agents-skills-directory>/
```

## Using a skill

Once installed, just describe your task in plain language — e.g. *"generate a delivery note for
tour T-… and attach it"* or *"set up a same-day Berlin courier product for 49€"*. The skill triggers
automatically and drives the Orbit REST API for you.

Every skill will confirm two things before doing anything that writes:

- **Environment** — `staging` (`https://api.staging.orbit.do/v5`) or `production`
  (`https://api.orbit.do/v5`). A key is bound to one environment; the skills never assume production.
- **API key** — supplied via the `X-API-KEY` header (a literal value, not a `Bearer` token).

## Security

- **Use a scoped, least-privilege API key**, and keep staging and production keys separate.
- **Never commit or paste keys into files.** The skills read keys from your environment (or your
  automation tool's credential store) and never print them back.
- The bundled scripts only call the documented Orbit API — nothing else. Audit them; that's
  encouraged.

## Compatibility

| Surface | Supported |
| --- | --- |
| Claude Code | ✅ (plugin marketplace or manual) |
| claude.ai | ✅ (zip upload) |
| Claude API | ✅ (Skills API upload) |
| Codex · Cursor · Gemini CLI · Windsurf · other Agent-Skills tools | ✅ (place the skill folder in the agent's skills directory) |

## Versioning

Skills are versioned independently (SemVer). A change to the Orbit API that affects a skill is
released as a new skill version with a `CHANGELOG.md` entry. The API contract itself is documented in
the [Orbit API reference](https://docs.orbit.do); this repo carries the *how and why*, not a copy of
the spec.

## Support

Questions, bugs, or requests: **support@orbit.do**.

This repository does not use GitHub Issues or Discussions — please email support instead.

## Licence

[Apache-2.0](LICENSE). Orbit is a product of John & John Industry Solutions GmbH.