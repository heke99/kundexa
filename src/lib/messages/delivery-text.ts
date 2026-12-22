import { deliveryStatusLabel } from "@/lib/contracts/status-labels";

/** Varför kontaktpolicyn stoppade ett utskick. Koderna sätts i databasen. */
const blockedReasons: Record<string, string> = {
  customer_channel_block: "kunden är spärrad i den här kanalen",
  compliance_block: "kunden har sagt nej (STOPP eller spärr)",
  contact_permission_denied: "kunden har tackat nej",
  contact_permission_objected: "kunden har invänt mot utskick",
  contact_permission_expired: "kundens samtycke har gått ut",
  marketing_not_allowed: "kunden vill inte ha marknadsföring",
  legal_basis_required: "rättslig grund saknas på kundkortet",
  feature_disabled: "utskick i den här kanalen är avstängt för företaget",
  customer_not_found: "kunden är borttagen",
};

function undeliveredReason(error: string) {
  const blocked = /^contact_blocked:(\w+)/.exec(error)?.[1];
  if (blocked) return blockedReasons[blocked] ?? blocked.replaceAll("_", " ");
  const refused = /^permanent_(sms_provider|email)_(\d{3})/.exec(error);
  if (refused) {
    return ["401", "403"].includes(refused[2])
      ? `leverantören godkände inte kontots nycklar (${refused[2]})`
      : `leverantören avvisade meddelandet (${refused[2]}). Kontrollera ${refused[1] === "email" ? "adressen" : "numret"}`;
  }
  if (/^(sms_submission_|sms_reconciliation_|email_submission_requires)/.test(error)) {
    return "det är oklart om meddelandet kom fram. Kontrollera med kunden innan du skickar igen";
  }
  if (/feature_disabled/.test(error)) return blockedReasons.feature_disabled;
  if (/not_configured|provider_unknown/.test(error)) return "kontot hos leverantören är inte inställt";
  if (/tenant_inactive$/.test(error)) return "företagets konto är pausat";
  return error.slice(0, 200);
}

/** Utskickets läge i klartext, med orsaken när det inte kom fram. */
export function messageStatusText(status: string, error: string | null | undefined) {
  if (!error || !["cancelled", "dead_letter", "failed"].includes(status)) return deliveryStatusLabel(status);
  const prefix = status === "cancelled" ? "Stoppat" : status === "failed" ? "Misslyckades" : "Inte skickat";
  return `${prefix}: ${undeliveredReason(error)}`;
}
