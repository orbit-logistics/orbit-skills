---
name: orbit-<domain>
description: >-
  <One or two sentences: what this skill does — and when Claude should trigger it. Third person,
  ≤ 1024 chars. Name the tasks and phrasings a customer would use. End with: "Always confirm whether
  the customer is on the staging or the production environment before any mutating call.">
---

# <Title>

> <One-line framing callout: the outcome this skill produces.>

<Short intro: what the skill covers, and that it runs entirely against the Orbit public v5 REST API
with an X-API-KEY.>

## Step 0 — establish the environment first

Confirm `staging` (`https://api.staging.orbit.do/v5`) or `production` (`https://api.orbit.do/v5`)
and use the matching `X-API-KEY`. Never assume production; a key is bound to one environment. Treat
the key as a secret — read it from the environment, never write it to a file or print it.

## The mental model

<The 2–4 core concepts, kept distinct. Reuse the domain glossary one-liners from CONTRIBUTING.md.>

## The workflow

<Numbered, end-to-end steps with the exact REST calls. Point to references/*.md for depth.>

## Gotchas — don't assume

- **Don't assume X — actually Y.** <one-line real example>

## Reference files

- **`references/<name>.md`** — <when to read it>.

<!-- Conventions (copy verbatim, keep consistent across skills):
     base URL https://api.{stage}.orbit.do/v5 · X-API-KEY (not Bearer) ·
     epoch seconds / eurocent / cm / kg / ISO alpha-3 · no vendor leaks (see CONTRIBUTING.md). -->
