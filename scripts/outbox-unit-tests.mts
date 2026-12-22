import { PDFDocument } from "npm:pdf-lib@1.17.1";
import { createEvidencePdf } from "../supabase/functions/_shared/evidence-pdf.ts";
import { permanentResendFailure } from "../supabase/functions/_shared/outbox-policy.ts";

Deno.test("Resend concurrent request retries, conflicting payload stops", () => {
  if (permanentResendFailure(409, "concurrent_idempotent_requests")) throw new Error("Concurrent request must retry unchanged");
  if (!permanentResendFailure(409, "invalid_idempotent_request")) throw new Error("A conflicting payload must stop");
  if (!permanentResendFailure(409, "unknown_conflict")) throw new Error("Unknown conflicts need investigation");
  for (const status of [429, 500, 502, 503]) {
    if (permanentResendFailure(status, "provider_error")) throw new Error(`Transient ${status} must retry`);
  }
  for (const status of [400, 401, 403, 404, 422]) {
    if (!permanentResendFailure(status, "validation_error")) throw new Error(`Permanent ${status} must stop`);
  }
});

Deno.test("Evidence keeps every line, every name and the same bytes on a retry", async () => {
  const sections = [
    { heading: "Avtalsparter", text: "Säljbolaget AB och Łukasz Öberg 😀" },
    { heading: "Källsamtal", text: JSON.stringify(Object.fromEntries(Array.from({ length: 150 }, (_, index) => [`fält_${index}`, "x".repeat(40)]))) },
  ];
  const at = new Date("2026-12-22T10:00:00.000Z");
  const [first, retry] = [await createEvidencePdf("Bevispaket", sections, at), await createEvidencePdf("Bevispaket", sections, at)];
  if (first.length !== retry.length || first.some((byte, index) => byte !== retry[index])) throw new Error("A retried job must produce the same document");
  if ((await PDFDocument.load(first)).getPageCount() < 2) throw new Error("Long evidence must continue on a new page, not be cut off");
});
