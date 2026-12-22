import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFile } from "node:fs/promises";
import { importPdfModule } from "./pdf-module-urls.mjs";
let ts;
try {
  ts = (await import("typescript")).default;
} catch {
  ts = (await import("file:///opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript/lib/typescript.js")).default;
}

function transpile(source, fileName) {
  const result = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    fileName,
    reportDiagnostics: true,
  });
  const errors = (result.diagnostics ?? []).filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, `${fileName}: ${errors.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")).join("\n")}`);
  return result.outputText;
}

async function importSource(source, fileName) {
  const output = transpile(source, fileName);
  return import(`data:text/javascript;base64,${Buffer.from(output).toString("base64")}`);
}

const documentHashSource = (await readFile(new URL("../src/lib/contracts/document-hash.ts", import.meta.url), "utf8"))
  .replace('import { sha256, sha256Bytes } from "@/lib/crypto";', `
    import crypto from "node:crypto";
    const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
    const sha256Bytes = (value) => crypto.createHash("sha256").update(value).digest("hex");
  `);
const documentHash = await importSource(documentHashSource, "document-hash.ts");
assert.equal(documentHash.stableJson({ b: 2, a: 1 }), '{"a":1,"b":2}');
assert.equal(documentHash.stableJson({ nested: { z: true, a: null }, list: [2, 1] }), '{"list":[2,1],"nested":{"a":null,"z":true}}');
assert.equal(documentHash.hashContractSnapshot({ b: 2, a: 1 }), crypto.createHash("sha256").update('{"a":1,"b":2}').digest("hex"));
assert.equal(documentHash.hashPdfBytes(new Uint8Array([37, 80, 68, 70])), crypto.createHash("sha256").update(new Uint8Array([37, 80, 68, 70])).digest("hex"));

const documentHashUrl = `data:text/javascript;base64,${Buffer.from(transpile(documentHashSource, "document-hash.ts")).toString("base64")}`;
const snapshotSource = (await readFile(new URL("../src/lib/contracts/canonical-contract-snapshot.ts", import.meta.url), "utf8"))
  .replace('from "@/lib/contracts/document-hash"', `from "${documentHashUrl}"`);
const canonicalSnapshot = await importSource(snapshotSource, "canonical-contract-snapshot.ts");
const snapshotInput = {
  id: "contract-1", contract_number: "KX-1", title: "Avtal", audience: "B2B", sales_channel: "telephone",
  starts_on: null, ends_on: null, binding_months: null, notice_months: null, value: 100, currency: "SEK",
  created_at: "2026-07-27T10:00:00.000Z", seller_snapshot: { legal_name: "Test AB" }, counterparty_snapshot: { display_name: "Kund AB" },
};
const versionInput = { id: "version-1", version: 1, title: "Avtal", rendered_body: "Text", rendered_terms: "Villkor", commercial_terms: {}, template_version_id: null, price_version_id: null, created_at: "2026-07-27T10:05:00.000Z" };
const callInput = { id: "call-1", ended_at: "2026-07-27T09:59:00.000Z", disposition: "interested", user_id: "user-1" };
const firstSnapshot = canonicalSnapshot.createCanonicalContractSnapshot(snapshotInput, versionInput, callInput);
const secondSnapshot = canonicalSnapshot.createCanonicalContractSnapshot(snapshotInput, versionInput, callInput);
assert.equal(firstSnapshot.snapshot.generated_at, versionInput.created_at);
assert.equal(firstSnapshot.snapshotHash, secondSnapshot.snapshotHash, "Canonical snapshots must be deterministic across retries");

// Avtals-PDF:en ska klara kundens riktiga namn och avvisa det den inte kan skriva.
const { generateContractPdf } = await importPdfModule("src/lib/contracts/generate-contract-pdf.ts");
const contractFor = (name, extra = {}) => generateContractPdf({ ...firstSnapshot.snapshot, ...extra, counterparty: { display_name: name } }, firstSnapshot.snapshotHash);
assert.deepEqual(await contractFor("Łukasz Petrović"), await contractFor("Łukasz Petrović"), "The same contract must give the same bytes in every font");
await assert.rejects(contractFor("Kund 😀"), /Tecknet "😀" kan inte skrivas/);
await contractFor("Kund AB", { seller: { legal_name: "Test AB", branding: { slogan: "⚡😀" } } }); // Skrivs inte ut, så den får inte stoppa avtalet.

const reminderTimeSource = await readFile(new URL("../supabase/functions/_shared/reminder-time.ts", import.meta.url), "utf8");
const reminderTime = await importSource(reminderTimeSource, "reminder-time.ts");
assert.equal(reminderTime.inQuietHours(new Date("2026-07-27T20:30:00.000Z"), "UTC", "20:00", "08:00"), true);
assert.equal(reminderTime.inQuietHours(new Date("2026-07-27T07:30:00.000Z"), "UTC", "20:00", "08:00"), true);
assert.equal(reminderTime.inQuietHours(new Date("2026-07-27T12:00:00.000Z"), "UTC", "20:00", "08:00"), false);
assert.equal(reminderTime.inQuietHours(new Date("2026-07-27T10:00:00.000Z"), "UTC", "09:00", "17:00"), true);
assert.equal(reminderTime.inQuietHours(new Date("2026-07-27T10:00:00.000Z"), "UTC", "08:00", "08:00"), false, "The same start and end is no quiet time, not a whole day of it");
// Nästa försök ska ske när den tysta tiden är slut, på företagets klocka och över midnatt.
for (const [at, timezone, end, expected] of [
  ["2026-07-27T20:30:15.900Z", "UTC", "08:00:00", "2026-07-28T08:00:00.900Z"],
  ["2026-07-27T18:30:00.000Z", "Europe/Stockholm", "08:00:00", "2026-07-28T06:00:00.000Z"],
  ["2026-12-22T22:59:59.000Z", "Europe/Stockholm", "08:00:00", "2026-12-23T07:00:00.000Z"],
  ["2026-12-23T06:59:30.000Z", "Europe/Stockholm", "08:00:00", "2026-12-23T07:00:00.000Z"],
]) {
  const seconds = reminderTime.secondsUntilQuietHoursEnd(new Date(at), timezone, end);
  const next = new Date(Date.parse(at) + seconds * 1_000);
  assert.equal(next.toISOString(), expected);
  assert.equal(reminderTime.inQuietHours(next, timezone, "20:00", end), false, "The next attempt must fall outside quiet hours");
}

const resendStatusSource = await readFile(new URL("../src/lib/contracts/resend-status.ts", import.meta.url), "utf8");
const resendStatus = await importSource(resendStatusSource, "resend-status.ts");
assert.equal(resendStatus.resendStatusForEvent("email.sent"), "sent");
assert.equal(resendStatus.resendStatusForEvent("email.delivery_delayed"), "delayed");
assert.equal(resendStatus.resendStatusForEvent("email.unknown"), null);
assert.equal(resendStatus.isPermanentResendFailure("bounced"), true);
assert.equal(resendStatus.isPermanentResendFailure("failed"), false);

const layoutSource = await readFile(new URL("../src/lib/email/render-email-layout.ts", import.meta.url), "utf8");
const layoutOutput = transpile(layoutSource, "render-email-layout.ts");
const layoutUrl = `data:text/javascript;base64,${Buffer.from(layoutOutput).toString("base64")}`;
const deliverySource = (await readFile(new URL("../src/lib/email/templates/contract-delivery.ts", import.meta.url), "utf8"))
  .replace('from "@/lib/email/render-email-layout"', `from "${layoutUrl}"`);
const delivery = await importSource(deliverySource, "contract-delivery.ts");
const rendered = delivery.renderContractDeliveryEmail({
  legalName: "Test & Co AB", customerName: "A <B>", contractNumber: "KX-1",
  contractTitle: "Avtal", acceptUrl: "https://example.test/accept/token", expiresAt: "1 augusti 2026",
});
assert.equal(rendered.subject, "Avtal KX-1 från Test & Co AB");
assert.match(rendered.html, /A &lt;B&gt;/);
assert.match(rendered.html, /Granska och acceptera avtalet/);
assert.match(rendered.text, /https:\/\/example\.test\/accept\/token/);

console.log("Contract delivery unit tests passed: stable snapshot/PDF hashes, reminder quiet hours, Resend mapping and escaped email templates.");

// --- Leveranskanalens funktionsflaggor -------------------------------------
// Flaggorna kontrollerades tidigare bara i utskicksarbetaren, som dödbrevar
// jobbet. Säljaren fick "utskicket har köats", kunden fick aldrig någon länk.
// Kontrollen ligger nu före köandet, och de här fallen är vad den måste svara.
const readinessSource = (await readFile(new URL("../src/lib/contracts/delivery-readiness.ts", import.meta.url), "utf8"))
  .replace('import type { SupabaseClient } from "@supabase/supabase-js";', "");
const readiness = await importSource(readinessSource, "delivery-readiness.ts");

function featureClient(rows, error = null) {
  const calls = [];
  return {
    calls,
    from() {
      const builder = {
        select() { return builder; },
        eq() { return builder; },
        in(_column, keys) {
          calls.push(keys);
          return Promise.resolve({ data: error ? null : rows.filter((row) => keys.includes(row.feature_key)), error });
        },
      };
      return builder;
    },
  };
}

const allOn = [
  { feature_key: "outbound_sms", enabled: true },
  { feature_key: "contract_delivery_sms", enabled: true },
  { feature_key: "outbound_email", enabled: true },
  { feature_key: "contract_delivery_email", enabled: true },
];

assert.deepEqual(readiness.contractDeliveryFeatureKeys("sms"), ["outbound_sms", "contract_delivery_sms"]);
assert.deepEqual(readiness.contractDeliveryFeatureKeys("both"),
  ["outbound_sms", "contract_delivery_sms", "outbound_email", "contract_delivery_email"]);

assert.equal(await readiness.contractDeliveryBlocker(featureClient(allOn), "t1", "sms"), null);
assert.equal(await readiness.contractDeliveryBlocker(featureClient(allOn), "t1", "both"), null);

// Precis Gridex läge i produktion: kanalen av, avtalsleveransen på.
const channelOff = allOn.map((row) => row.feature_key === "outbound_sms" ? { ...row, enabled: false } : row);
const smsBlocked = await readiness.contractDeliveryBlocker(featureClient(channelOff), "t1", "sms");
assert.equal(smsBlocked?.featureKey, "outbound_sms");
assert.match(smsBlocked.message, /Utgående SMS är avstängt/);
// "both" får inte slinka igenom på att e-posten råkar vara påslagen.
assert.equal((await readiness.contractDeliveryBlocker(featureClient(channelOff), "t1", "both"))?.featureKey, "outbound_sms");
// ... men e-post ensamt är fortfarande öppet, så säljaren kan skicka den vägen.
assert.equal(await readiness.contractDeliveryBlocker(featureClient(channelOff), "t1", "email"), null);

const deliveryOff = allOn.map((row) => row.feature_key === "contract_delivery_email" ? { ...row, enabled: false } : row);
assert.equal((await readiness.contractDeliveryBlocker(featureClient(deliveryOff), "t1", "email"))?.featureKey, "contract_delivery_email");

// En flagga vars rad aldrig skapades är inte ett ja.
assert.equal((await readiness.contractDeliveryBlocker(featureClient([]), "t1", "sms"))?.featureKey, "outbound_sms");

// Ett läsfel är inte "avstängt". Annars skickas säljaren till en administratör
// för att slå på något som redan är påslaget, medan databasen är nere.
await assert.rejects(
  () => readiness.contractDeliveryBlocker(featureClient([], { code: "57014" }), "t1", "sms"),
  /contract_delivery_feature_read_failed:57014/,
);

console.log("Contract delivery channel gate passed: disabled channels are refused before queueing, and a read failure is not a refusal.");

// Ett STOPP-svar ska spärra numret; ett ord i en mening ska inte det.
{
  const { isSmsOptOut } = await importSource(await readFile(new URL("../src/lib/domain/sms-opt-out.ts", import.meta.url), "utf8"), "sms-opt-out.ts");
  for (const reply of ["STOPP", "stop", " Stopp. ", "AVSLUTA", "avregistrera!"]) {
    assert.equal(isSmsOptOut(reply), true, `"${reply}" must opt out`);
  }
  for (const reply of ["JA", "stoppa inte avtalet", "nej", "stop the contract", ""]) {
    assert.equal(isSmsOptOut(reply), false, `"${reply}" must not opt out`);
  }
  console.log("SMS opt-out tests passed: a bare STOPP-style reply opts out, a word inside a sentence does not.");
}

// Customer edits must reach storage before after-work or the next customer.
const workspaceSave = await importSource(await readFile(new URL("../src/lib/call-workspace/save-before-transition.ts", import.meta.url), "utf8"), "save-before-transition.ts");
{
  const sequence = [];
  let release;
  const saved = new Promise((resolve) => { release = resolve; });
  const operation = workspaceSave.saveBeforeTransition({ save: async () => { sequence.push("saving"); await saved; sequence.push("saved"); } }, async () => { sequence.push("after-work"); return "next"; });
  await Promise.resolve();
  assert.deepEqual(sequence, ["saving"], "After-work must wait for durable customer save");
  release();
  assert.equal(await operation, "next");
  assert.deepEqual(sequence, ["saving", "saved", "after-work"]);
  await assert.rejects(workspaceSave.saveBeforeTransition({ save: async () => { throw new Error("invalid email"); } }, async () => { assert.fail("Must keep current customer on save failure"); }), /invalid email/);
  await assert.rejects(workspaceSave.saveBeforeTransition(null, async () => { assert.fail("Must wait for customer card"); }), /färdigläst/);
}

const deliveryPlanSource = await readFile(new URL("../src/lib/contracts/delivery-plan.ts", import.meta.url), "utf8");
const deliveryPlan = await importSource(deliveryPlanSource, "delivery-plan.ts");
for (const method of ["simple_click", "sms_otp", "email_otp"]) {
  for (const channel of ["email", "sms", "both"]) {
    for (const web of [false, true]) for (const sms of [false, true]) {
      const impossible = (method === "sms_otp" && channel === "email") || (method === "email_otp" && channel === "sms") || (!web && !(sms && channel !== "email" && method !== "email_otp"));
      const build = () => deliveryPlan.planContractDelivery({ method, channel, modes: { web, sms } });
      if (impossible) assert.throws(build);
      else {
        const plan = build();
        assert.equal(plan.codeRequired, channel !== "email" || method !== "simple_click");
        const body = deliveryPlan.renderContractDeliverySms({ contractNumber: "KX-1", legalName: "AB", acceptUrl: "https://example.test", expiresAt: "imorgon", code: "123456", plan });
        assert.equal(body.includes("Svara JA"), plan.sms);
        if (plan.codeRequired) assert.ok(body.includes("123456"));
      }
    }
  }
}
assert.equal(deliveryPlan.acceptanceMethod("sms_otp", "web"), "sms_otp");
assert.equal(deliveryPlan.acceptanceMethod("email_otp", "web"), "email_otp");
assert.throws(() => deliveryPlan.acceptanceMethod("email_otp", "sms"));
assert.throws(() => deliveryPlan.signatureMethod({ method: "bankid" }));
assert.throws(() => deliveryPlan.signatureMethod({ method: "simple_click", requireFinalProviderDocument: true }));
console.log("Delivery policy matrix passed");

const framePolicy = await importSource(await readFile(new URL("../src/lib/call-workspace/frame-policy.ts", import.meta.url), "utf8"), "frame-policy.ts");
for (const path of ["/app/contracts", "/app/contracts/new", "/app/contracts/123"]) {
  assert.equal(framePolicy.contractFrameAncestors(path), "frame-ancestors 'self'");
}
for (const path of ["/app", "/app/contracts-evil", "/app/admin", "/accept/token", "/api/public/contracts"]) {
  assert.equal(framePolicy.contractFrameAncestors(path), "frame-ancestors 'none'");
}
const nextConfigSource = await importSource(await readFile(new URL("../next.config.ts", import.meta.url), "utf8"), "next.config.ts");
const responseHeaders = await nextConfigSource.default.headers();
assert.equal(responseHeaders.find((entry) => entry.source === "/(.*)").headers.find((header) => header.key === "X-Frame-Options").value, "DENY");
assert.deepEqual(responseHeaders.find((entry) => entry.source === "/app/contracts/:path*").headers, [{ key: "X-Frame-Options", value: "SAMEORIGIN" }]);
console.log("Call workspace save ordering and same-origin contract frame policy passed");

const signatureViewport = await importSource(await readFile(new URL("../src/lib/signing/signature-viewport.ts", import.meta.url), "utf8"), "signature-viewport.ts");
const originalStrokes = [{ penColor: "black", points: [{ x: 100, y: 40, pressure: 0.5 }, { x: 600, y: 100, pressure: 0.7 }] }];
const resizedStrokes = signatureViewport.rescaleSignatureGroups(originalStrokes, 0.5, 1);
assert.deepEqual(resizedStrokes[0].points, [{ x: 50, y: 40, pressure: 0.5 }, { x: 300, y: 100, pressure: 0.7 }]);
assert.equal(originalStrokes[0].points[0].x, 100, "Resize must preserve the original frozen intent");
const placementEdit = await importSource(await readFile(new URL("../src/lib/contracts/pdf-placement-edit.ts", import.meta.url), "utf8"), "pdf-placement-edit.ts");
const placements = [{ id: "name", placements: [{ page: 0, x: .1, y: .1, width: .2, height: .1 }, { page: 0, x: .5, y: .5, width: .2, height: .1 }, { page: 1, x: .7, y: .7, width: .2, height: .1 }] }];
const editedPlacements = placementEdit.editPdfPlacement(placements, "name", 1, { x: .6, y: .55 });
assert.deepEqual(editedPlacements[0].placements[0], placements[0].placements[0]);
assert.deepEqual(editedPlacements[0].placements[2], placements[0].placements[2]);
assert.equal(editedPlacements[0].placements[1].x, .6);
assert.equal(placements[0].placements[1].x, .5, "Editing an occurrence must not mutate other positions or prior state");
console.log("Responsive signature strokes and individual PDF occurrence edits passed");

await import('./canonical-origin-unit-tests.mjs');
