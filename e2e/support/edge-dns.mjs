// Ersätter namnuppslagningen i bakgrundsjobben (se edge-imports.json). Namnen
// finns bara i testerna. `intern-…` pekar på ett internt nät, som en webhook
// aldrig får nå fast adressen ser publik ut.
import { lookup as realLookup } from "node:dns";

export const PUBLIC_TEST_ADDRESS = "93.184.216.34";

export async function lookup(host, options) {
  if (host.endsWith(".kund.test")) return [{ address: host.startsWith("intern-") ? "10.0.0.5" : PUBLIC_TEST_ADDRESS, family: 4 }];
  return await new Promise((resolve, reject) => realLookup(host, options, (error, result) => error ? reject(error) : resolve(result)));
}
