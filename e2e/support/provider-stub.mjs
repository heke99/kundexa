// Låtsasleverantörer: Sinch (SMS, nummer, registrering, provsamtal), Resend och
// mottagarna av utgående webhookar. Svaren har samma form som leverantörernas
// dokumentation beskriver. Varje anrop sparas och kan läsas av testerna.
//
//   GET    /__requests?host=&path=&contains=   inspelade anrop
//   POST   /__rules   { host, method?, path?, status, body?, times? }  nästa svar
//   DELETE /__rules
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";

const requests = [];
let rules = [];
const resendWebhooks = new Map();
const resendByIdempotencyKey = new Map();
const smsBatches = [];

const json = (status, body) => ({ status, body });
const digits = (seed, length) => [...createHash("sha256").update(seed).digest("hex")].map((c) => parseInt(c, 16) % 10).join("").slice(0, length);

function resend(method, path, body, headers) {
  if (method === "POST" && path === "/emails") {
    const key = headers["idempotency-key"];
    if (key && resendByIdempotencyKey.has(key)) return json(200, { id: resendByIdempotencyKey.get(key) });
    const id = randomUUID();
    if (key) resendByIdempotencyKey.set(key, id);
    return json(200, { id });
  }
  if (method === "GET" && path === "/domains") {
    return json(200, { object: "list", has_more: false, data: [{ id: "d-e2e", name: "kundexa.test", status: "verified" }] });
  }
  if (path === "/webhooks" && method === "GET") return json(200, { object: "list", has_more: false, data: [...resendWebhooks.values()].map(({ signing_secret: _secret, ...row }) => row) });
  if (path === "/webhooks" && method === "POST") {
    const row = { object: "webhook", id: `wh_${randomUUID().slice(0, 8)}`, endpoint: body.endpoint, events: body.events, status: "enabled", signing_secret: `whsec_${Buffer.from(randomUUID()).toString("base64")}` };
    resendWebhooks.set(row.id, row);
    return json(201, { object: "webhook", id: row.id, signing_secret: row.signing_secret });
  }
  if (path.startsWith("/webhooks/") && method === "GET") {
    const row = resendWebhooks.get(path.slice("/webhooks/".length));
    return row ? json(200, row) : json(404, { message: "not found" });
  }
  return null;
}

function sinchSms(method, path, body, url) {
  if (!/^\/xms\/v1\/[^/]+\/batches$/.test(path)) return null;
  if (method === "POST") {
    const batch = { id: `sms${randomUUID().replaceAll("-", "").slice(0, 20)}`, canceled: false, created_at: new Date().toISOString(), type: "mt_text", ...body };
    smsBatches.push(batch);
    return json(201, batch);
  }
  const reference = url.searchParams.get("client_reference");
  return json(200, { count: 0, page: 0, batches: smsBatches.filter((batch) => batch.client_reference === reference) });
}

function sinchNumbers(method, path, url) {
  if (method === "GET" && path.endsWith("/availableNumbers")) {
    const type = url.searchParams.get("type") ?? "MOBILE";
    const region = url.searchParams.get("regionCode") ?? "SE";
    const run = url.searchParams.get("numberPattern.pattern") ?? randomUUID();
    return json(200, { availableNumbers: [0, 1, 2].map((index) => ({
      phoneNumber: `+4676${digits(`${run}:${index}`, 7)}`, regionCode: region, type, capability: ["SMS", "VOICE"],
      setupPrice: { currencyCode: "EUR", amount: "0.00" }, monthlyPrice: { currencyCode: "EUR", amount: "2.00" },
      paymentIntervalMonths: 1, supportingDocumentationRequired: false,
    })) });
  }
  const rent = /\/availableNumbers\/([^/]+):rent$/.exec(path);
  if (method === "POST" && rent) return json(200, { phoneNumber: decodeURIComponent(rent[1]), regionCode: "SE", type: "MOBILE", capability: ["SMS", "VOICE"] });
  if (method === "GET" && /\/activeNumbers\//.test(path)) return json(404, { error: { code: 404, status: "NOT_FOUND" } });
  return null;
}

function answer(host, method, path, body, headers, url) {
  if (host === "api.resend.com") return resend(method, path, body, headers);
  if (host.endsWith(".sms.api.sinch.com")) return sinchSms(method, path, body, url);
  if (host === "numbers.api.sinch.com") return sinchNumbers(method, path, url);
  if (host === "auth.sinch.com" && path === "/oauth2/token") return json(200, { access_token: "e2e", expires_in: 3600, token_type: "bearer" });
  if (host === "ocra.api.sinch.com" && path.endsWith("/instances")) return json(200, { instance: "e2e", signaling: ["rtc.sinch.com"] });
  if (host === "calling.api.sinch.com" && path === "/calling/v1/callouts") return json(200, { callId: randomUUID() });
  // Virusskannern som importen kräver. Alla riktiga skannrar känner igen EICAR.
  if (host === "virusskanner.test") return json(200, { status: JSON.stringify(body ?? "").includes("EICAR-STANDARD-ANTIVIRUS-TEST-FILE") ? "infected" : "clean", provider: "e2e" });
  // Mottagare av kundernas utgående webhookar.
  if (host.endsWith(".kund.test")) return json(200, { received: true });
  return null;
}

createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8");
  let body = null;
  try { body = raw ? JSON.parse(raw) : null; } catch { body = raw; }
  const url = new URL(request.url, "http://stub");
  const send = (status, payload) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(payload));
  };

  if (url.pathname === "/health") return send(200, { ok: true });
  if (url.pathname === "/__requests") {
    const { host, path, contains } = Object.fromEntries(url.searchParams);
    return send(200, requests.filter((entry) => (!host || entry.host === host || entry.host.endsWith(host))
      && (!path || entry.path.includes(path)) && (!contains || JSON.stringify(entry).includes(contains))));
  }
  if (url.pathname === "/__rules") {
    if (request.method === "DELETE") rules = [];
    else rules.push({ times: 1, ...body });
    return send(200, { rules: rules.length });
  }

  // Webhookar kommer med mottagarens riktiga Host, allt annat via omstyrt `fetch`.
  const match = /^\/__external\/([^/]+)(\/.*)?$/.exec(url.pathname)
    ?? (request.headers.host?.endsWith(".kund.test") ? [null, request.headers.host, url.pathname] : null);
  if (!match) return send(404, { error: "unknown_stub_path" });
  const [, host, path = "/"] = match;
  const rule = rules.find((entry) => entry.times > 0 && host.endsWith(entry.host)
    && (!entry.method || entry.method === request.method) && (!entry.path || path.includes(entry.path))
    && (!entry.contains || raw.includes(entry.contains)));
  if (rule) rule.times -= 1;
  const result = rule ? json(rule.status, rule.body ?? {}) : answer(host, request.method, path, body, request.headers, url);
  requests.push({
    at: new Date().toISOString(), host, method: request.method, path, query: Object.fromEntries(url.searchParams),
    headers: request.headers, body, raw, status: result?.status ?? 501, unexpected: !result,
  });
  if (!result) return send(501, { error: "e2e_no_stub_for_request", host, path });
  return send(result.status, result.body);
}).listen(Number(process.env.E2E_STUB_PORT), "127.0.0.1");
