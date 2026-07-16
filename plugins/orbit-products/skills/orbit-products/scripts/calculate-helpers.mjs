#!/usr/bin/env node
// calculate-helpers.mjs — first-class library for building TransportForProducts
// payloads against the Orbit /v5 calculate, soft-save, and test-case endpoints.
//
// WHY THIS EXISTS
// ---------------
// `TransportForProducts` has many required fields that aren't in the four
// "documented traps" (multiStopData.stops[].geocoded, loads with id/count/
// isStackable/isDangerousGoods/dangerousGood, discoveredFields, confirmedSections,
// features, productsMode, smartInsights, properties, sharedShipment, tour, order).
// Hand-rolling it from the Zod schema is a 200-line, error-prone dance that
// every iteration of every product-setup task has to redo. This file encodes
// every required field correctly so callers focus on the bits that vary
// (addresses, weights, time windows) and let the helpers handle the boilerplate.
//
// The same `buildTransport()` output works as:
//   - `transport` body for `POST /v5/products/calculate`
//   - `draftSnapshot.transport` body for `POST /v5/products/{id}/test-cases`
//   - the `transport` body inside soft-save dry runs.
//
// USAGE — AS A LIBRARY (preferred)
// --------------------------------
//   import {
//     stop,
//     load,
//     buildTransport,
//     post,
//     summarize,
//   } from "./scripts/calculate-helpers.mjs"; // path relative to this skill directory
//
//   const transport = buildTransport({
//     pickup: stop({ companyName: "Example Pickup", street: "Pariser Platz",
//                    houseNumber: "1", zipCode: "10117", city: "Berlin",
//                    lat: 52.5163, lng: 13.3777, day: "2026-05-11" }),
//     dropoff: stop({ companyName: "Example Dropoff", street: "Alexanderplatz",
//                     houseNumber: "1", zipCode: "10178", city: "Berlin",
//                     lat: 52.5213, lng: 13.4133, day: "2026-05-11",
//                     fromTime: "14:00", toTime: "16:00" }),
//     loads: [load({ id: "load-1", weightKg: 5 })],
//   });
//
//   const resp = await post(`https://api.${stage}.orbit.do/v5/products/calculate`, {
//     transportShapeId, productIds: [productId], transport, allowUnavailable: true,
//   }, { apiKey });
//   console.log(summarize(resp));
//
// USAGE — AS A CLI (sanity check)
// -------------------------------
//   ORBIT_API_KEY=… ORBIT_STAGE=staging \
//   ORBIT_SHAPE_ID=… ORBIT_PRODUCT_ID=… \
//   node scripts/calculate-helpers.mjs
//
// The CLI runs a 2-case battery (happy + over-weight Berlin courier) and
// prints summarised offers. Override credentials via env vars or CLI flags
// (--stage, --api-key, --shape-id, --product-id). Output JSON is written to
// `./calculate-output/` next to the cwd.

import fs from "node:fs/promises";
import path from "node:path";

const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

// ----- TransportForProducts builders --------------------------------------

/**
 * Build a single stop. Returns the shape `multiStopData.stops[]` expects.
 * Required: companyName, street, houseNumber, zipCode, city, lat, lng, day.
 * Defaults: country = "Deutschland", fromTime = "10:00", toTime = "12:00".
 * `geocoded` is computed from the address fields — overrides only when the
 * caller already has a HERE response handy.
 */
export const stop = ({
  companyName,
  street,
  houseNumber,
  zipCode,
  city,
  country = "Deutschland",
  countryCode = "DEU",
  countryName = "Germany",
  lat,
  lng,
  day,
  fromTime = "10:00",
  toTime = "12:00",
  geocoded,
}) => {
  assert(companyName, "stop(): companyName is required");
  assert(street, "stop(): street is required");
  assert(houseNumber, "stop(): houseNumber is required");
  assert(zipCode, "stop(): zipCode is required");
  assert(city, "stop(): city is required");
  assert(
    typeof lat === "number" && typeof lng === "number",
    "stop(): lat and lng are required numbers"
  );
  assert(day, "stop(): day is required (YYYY-MM-DD)");
  return {
    address: {
      companyName,
      street,
      houseNumber,
      zipCode,
      city,
      country,
      latitude: lat,
      longitude: lng,
      shipperAddressId: null,
      shipperAddressContactId: null,
      shipperAddressProperties: {},
    },
    saveAsShipperAddress: false,
    geocoded: geocoded ?? {
      title: `${street} ${houseNumber}, ${zipCode} ${city}`,
      resultType: "houseNumber",
      address: {
        label: `${street} ${houseNumber}, ${zipCode} ${city}, ${countryName}`,
        countryCode,
        countryName,
        city,
        street,
        houseNumber,
        postalCode: zipCode,
      },
      position: { lat, lng },
    },
    timeFromDay: day,
    timeFromTime: fromTime,
    timeToDay: day,
    timeToTime: toTime,
    expectedWaitingTime: undefined,
    documents: [],
    proofRequirements: {},
    note: undefined,
  };
};

/**
 * Build a single load row. Returns the shape `multiStopData.loads[]` expects.
 * Required: id, weightKg.
 * Defaults: count=1, 40×30×30cm parcel, stackable, non-dangerous,
 * pickupStopIndex=0, dropoffStopIndex=1.
 */
export const load = ({
  id,
  type = "Paket",
  weightKg,
  count = 1,
  length = 40,
  width = 30,
  height = 30,
  isStackable = true,
  isDangerousGoods = false,
  dangerousGood = { un: "-", class: "-", packagingGroup: "-" },
  pickupStopIndex = 0,
  dropoffStopIndex = 1,
  loadReference,
  description,
}) => {
  assert(id, "load(): id is required");
  assert(
    typeof weightKg === "number" && weightKg >= 0,
    "load(): weightKg must be a non-negative number"
  );
  assert(
    typeof count === "number" && count > 0,
    "load(): count must be a positive number"
  );
  return {
    id,
    type,
    length,
    width,
    height,
    totalWeight: weightKg,
    count,
    isStackable,
    loadReference,
    description,
    isDangerousGoods,
    dangerousGood,
    pickupStopIndex,
    dropoffStopIndex,
  };
};

/**
 * Build a single shipment row that satisfies `TransportForProductsShipmentSchema`.
 * Required keys per schema: `pickup`, `dropoff`, `loads`, `extras`. The other four
 * (`region`, `displayName`, `comment`, `internalComment`, `netGoodsValue`) accept
 * `undefined` but the keys must be present.
 *
 * **Why this exists.** When the gating TransportShape is `mode: "single-stop"`,
 * the platform reads the canonical pickup/dropoff/loads from `shipments[0]` —
 * `multiStopData.stops[]` is ignored. Hand-rolling a `shipments[0]` while
 * forgetting `extras: []` is the most common 412 trap on `POST /v5/drafts`
 * (the schema requires `extras` to be a present array). Use this helper
 * whenever you'd otherwise do `transport.shipments = [{ pickup, dropoff, loads }]`.
 */
export const singleStopShipment = ({
  pickup,
  dropoff,
  loads,
  extras = [],
  region,
  displayName,
  comment,
  internalComment,
  netGoodsValue,
} = {}) => {
  assert(pickup, "singleStopShipment(): pickup is required");
  assert(dropoff, "singleStopShipment(): dropoff is required");
  assert(Array.isArray(loads), "singleStopShipment(): loads must be an array");
  return {
    pickup,
    dropoff,
    loads,
    extras,
    region,
    displayName,
    comment,
    internalComment,
    netGoodsValue,
  };
};

/**
 * Build a complete `TransportForProducts` from a pickup stop, dropoff stop,
 * and load array. Encodes every required field — the `order`, `shipments`,
 * `sharedShipment`, `tour`, `discoveredFields`, `confirmedSections`,
 * `features`, `productsMode`, `smartInsights`, `properties` boilerplate.
 *
 * Caller-overridable fields go through `overrides` (e.g. extras on tour or
 * sharedShipment, netGoodsValue, vehicleClass for purchasing flows).
 *
 * **Single-stop mode.** Pass `mode: "single-stop"` and `buildTransport()`
 * auto-constructs `shipments[0]` from the same pickup/dropoff/loads, with
 * `extras: []` filled in. The platform reads `shipments[0]` when the gating
 * TransportShape's `configuration.mode` is `single-stop`, ignoring the
 * `multiStopData.stops[]` you'd otherwise rely on. Forgetting this wrapping
 * is the #1 cause of HTTP 412 from `POST /v5/drafts` — `TransportForProductsSchema
 * parse failed: shipments[0].extras Required`. Use this opt-in instead of
 * hand-wrapping a shipments[0] entry.
 */
export const buildTransport = ({
  pickup,
  dropoff,
  loads,
  mode,
  overrides = {},
}) => {
  assert(pickup, "buildTransport(): pickup is required");
  assert(dropoff, "buildTransport(): dropoff is required");
  assert(Array.isArray(loads), "buildTransport(): loads must be an array");
  const autoSingleStopShipments =
    mode === "single-stop"
      ? [singleStopShipment({ pickup, dropoff, loads })]
      : undefined;
  return {
    template: undefined,
    shipperId: undefined,
    shipperTeamId: undefined,
    shipperUserId: undefined,
    order: {
      invoiceRecipient: undefined,
      customer: undefined,
      displayName: undefined,
      internalComment: undefined,
      customerComment: undefined,
      customerReference: undefined,
      ...overrides.order,
    },
    shipments: overrides.shipments ?? autoSingleStopShipments ?? [],
    sharedShipment: {
      region: undefined,
      extras: [],
      comment: undefined,
      internalComment: undefined,
      displayName: undefined,
      netGoodsValue: undefined,
      ...overrides.sharedShipment,
    },
    tour: {
      region: undefined,
      vehicleClass: undefined,
      extras: [],
      carrierId: undefined,
      carrierTeamId: undefined,
      carrierUserId: undefined,
      vehicleId: undefined,
      comment: undefined,
      internalComment: undefined,
      displayName: undefined,
      ...overrides.tour,
    },
    multiStopData: {
      stops: overrides.stops ?? [pickup, dropoff],
      loads,
    },
    discoveredFields: overrides.discoveredFields ?? {},
    confirmedSections: overrides.confirmedSections ?? {},
    features: overrides.features ?? {},
    productsMode: overrides.productsMode ?? "booking",
    smartInsights: overrides.smartInsights ?? [],
    properties: overrides.properties ?? {
      shipmentsCreator: {},
      tourBar: {},
    },
  };
};

// ----- HTTP --------------------------------------------------------------

/**
 * POST helper for /v5 endpoints. Returns `{ status, body }` (parsed JSON or
 * raw text). Supply `apiKey` via opts; the caller decides which stage's URL
 * to hit. Defaults to a 30s timeout — `/products/calculate` is the slowest
 * realistic call and we'd rather surface a clear AbortError than wedge the
 * agent. Override via `opts.timeoutMs`.
 */
export const post = async (
  url,
  body,
  { apiKey, headers = {}, timeoutMs = 30000 } = {}
) => {
  if (!apiKey) throw new Error("post(): apiKey is required");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "X-API-KEY": apiKey,
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error(
        `post(): request to ${url} timed out after ${timeoutMs}ms`
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { _raw: text };
  }
  return { status: res.status, body: parsed };
};

/**
 * Summarise a `/products/calculate` response into a compact diff-friendly
 * shape — productId, feasibility, line items (type/name/amount), brick
 * messages. Strip the noisy `route`, `schedule`, and shipper/carrier blocks.
 * Use this when pasting calculate output into a chat thread or report.
 */
export const summarize = (resp) => {
  if (!resp?.body || !Array.isArray(resp.body.offers)) {
    return { status: resp?.status, error: resp?.body };
  }
  return {
    status: resp.status,
    calculatedAt: resp.body.calculatedAt,
    offers: resp.body.offers.map((o) => ({
      productId: o.productId,
      productName: o.productName?.en ?? o.productName,
      isFeasible: o.feasibility?.isFeasible,
      isRequestable: o.feasibility?.isRequestable,
      errors: o.feasibility?.errors ?? null,
      lineItems: (o.lineItems ?? []).map((li) => ({
        type: li.type,
        name: li.name,
        amount: li.amount,
        count: li.count,
        vatPercentage: li.vatPercentage,
      })),
      brickMessages: o.brickMessages ?? [],
      hasSchedule: !!o.schedule,
    })),
  };
};

// ----- CLI entry point ---------------------------------------------------

const isCliEntry = (() => {
  try {
    return import.meta.url === `file://${process.argv[1]}`;
  } catch {
    return false;
  }
})();

const parseArgs = (argv) => {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const raw = a.slice(2);
    const eq = raw.indexOf("=");
    let k;
    let v;
    if (eq >= 0) {
      k = raw.slice(0, eq);
      v = raw.slice(eq + 1); // keep everything after the first '=' so tokens with '=' padding survive
    } else {
      k = raw;
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        v = next;
        i++;
      } else {
        v = undefined; // flag missing its value — don't swallow the next option
      }
    }
    out[k] = v;
  }
  return out;
};

const main = async () => {
  const args = parseArgs(process.argv.slice(2));
  const stage = args.stage ?? process.env.ORBIT_STAGE ?? "staging";
  const apiKey = args["api-key"] ?? process.env.ORBIT_API_KEY;
  const shapeId = args["shape-id"] ?? process.env.ORBIT_SHAPE_ID;
  const productId = args["product-id"] ?? process.env.ORBIT_PRODUCT_ID;

  if (!apiKey || !shapeId || !productId) {
    console.error(
      "calculate-helpers CLI: missing credentials.\n" +
        "Required: ORBIT_API_KEY (or --api-key), ORBIT_SHAPE_ID, ORBIT_PRODUCT_ID.\n" +
        "Optional: ORBIT_STAGE (default: staging).\n" +
        "Optional: --day=YYYY-MM-DD or ORBIT_PICKUP_DAY (default: today + 7 days).\n" +
        "Tip: import the helpers from this file instead of running the CLI when " +
        "you need anything beyond the default 2-case battery."
    );
    process.exit(2);
  }

  const base = `https://api.${stage}.orbit.do/v5`;
  const outDir = path.resolve(process.cwd(), "calculate-output");
  await fs.mkdir(outDir, { recursive: true });

  const pickupDay =
    args.day ??
    process.env.ORBIT_PICKUP_DAY ??
    (() => {
      const d = new Date();
      d.setDate(d.getDate() + 7);
      return d.toISOString().slice(0, 10);
    })();

  const cases = [
    [
      "1-happy-5kg-courier",
      buildTransport({
        pickup: stop({
          companyName: "Sample Pickup GmbH",
          street: "Pariser Platz",
          houseNumber: "1",
          zipCode: "10117",
          city: "Berlin",
          lat: 52.5163,
          lng: 13.3777,
          day: pickupDay,
        }),
        dropoff: stop({
          companyName: "Sample Dropoff GmbH",
          street: "Alexanderplatz",
          houseNumber: "1",
          zipCode: "10178",
          city: "Berlin",
          lat: 52.5213,
          lng: 13.4133,
          day: pickupDay,
          fromTime: "14:00",
          toTime: "16:00",
        }),
        loads: [load({ id: "load-1-happy", weightKg: 5 })],
      }),
    ],
    [
      "2-overweight-50kg",
      buildTransport({
        pickup: stop({
          companyName: "Spandau Test",
          street: "Carl-Schurz-Straße",
          houseNumber: "10",
          zipCode: "13585",
          city: "Berlin",
          lat: 52.5403,
          lng: 13.2058,
          day: pickupDay,
        }),
        dropoff: stop({
          companyName: "Köpenick Test",
          street: "Bahnhofstraße",
          houseNumber: "5",
          zipCode: "12555",
          city: "Berlin",
          lat: 52.4554,
          lng: 13.5752,
          day: pickupDay,
          fromTime: "14:00",
          toTime: "16:00",
        }),
        loads: [load({ id: "load-2-heavy", weightKg: 50 })],
      }),
    ],
  ];

  for (const [name, transport] of cases) {
    const body = {
      transportShapeId: shapeId,
      productIds: [productId],
      transport,
      allowUnavailable: true,
    };
    process.stdout.write(`\n=== calculate ${name} ===\n`);
    const resp = await post(`${base}/products/calculate`, body, { apiKey });
    await fs.writeFile(
      path.join(outDir, `calculate-${name}.json`),
      JSON.stringify(resp.body, null, 2)
    );
    console.log(JSON.stringify(summarize(resp), null, 2));
  }
};

if (isCliEntry) {
  main().catch((e) => {
    console.error("FATAL", e);
    process.exit(1);
  });
}
