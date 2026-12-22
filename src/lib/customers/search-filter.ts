import { buildIlikeOrFilter } from "../postgrest-filter";

/**
 * Sökningen på kundsidan och i API:t: namn, organisationsnummer, telefon och e-post.
 *
 * Nummer sparas som +46701234567 och organisationsnummer utan bindestreck, men
 * skrivs sällan så. Består sökordet av siffror jämförs därför siffrorna.
 */
export function customerSearchFilter(term: string): string | null {
  const text = buildIlikeOrFilter(["display_name", "organization_number", "phone_e164", "email"], term);
  if (!text || !/^[\d\s()+./-]+$/.test(term)) return text;
  const digits = term.replace(/\D/g, "");
  if (digits.length < 4) return text;
  const phone = digits.startsWith("00") ? digits.slice(2) : digits.replace(/^0/, "46");
  return `${text},phone_e164.ilike.%${phone}%,organization_number.ilike.%${digits}%`;
}
