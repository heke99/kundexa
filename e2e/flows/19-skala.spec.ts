// En ringande säljorganisation har snabbt tusentals kunder, och många företag
// delar samma databas.
import { knownIssue } from "../support/known-issues";
import { newCompany } from "../support/platform";
import { db, randomPhone, unique } from "../support/services";
import { expect, test } from "../support/test";

test("startsidan och kundlistan svarar snabbt med 10 000 kunder", async ({ as, anonymous }) => {
  knownIssue("KF-19");
  test.setTimeout(180_000);
  const owner = await anonymous();
  const company = await newCompany(await as("platform"), owner);
  const name = unique("Volym");
  for (let batch = 0; batch < 5; batch += 1) {
    await db.from("customers").insert(Array.from({ length: 2_000 }, () => ({ tenant_id: company.id, customer_type: "company", display_name: name, company_name: name, phone_e164: randomPhone() }))).throwOnError();
  }
  const slow: string[] = [];
  const neighbour = await as("b");
  // Säljaren prövas för sig: regeln räknar fram säljarens egna kunder, medan
  // ägaren får se alla. En rättning som bara hjälper ägaren räcker inte.
  const seller = await as("a", "sales");
  const visits = [["ägaren", owner, "/app"], ["ägaren", owner, "/app/customers"], ["ägaren i ett annat företag", neighbour, "/app/customers"], ["en säljare i ett annat företag", seller, "/app/customers"]] as const;
  for (const [who, page, path] of visits) {
    const started = Date.now();
    const response = await page.request.get(path, { timeout: 40_000 });
    const seconds = (Date.now() - started) / 1000;
    // Med rätt behörighetsregel tar frågorna 0,2 sekunder. Gränsen är satt högt
    // för att en långsam testdator inte ska ge falskt larm.
    if (seconds > 4 || !response.ok()) slow.push(`${who} ${path}: ${response.status()} efter ${seconds.toFixed(1)} s${(await response.text()).includes("Inga kunder ännu") ? " och sidan påstår att kunder saknas" : ""}`);
  }
  await db.from("customers").delete().eq("tenant_id", company.id).throwOnError();
  expect(slow).toEqual([]);
});
