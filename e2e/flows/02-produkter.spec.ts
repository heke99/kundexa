// Produkt med pris och godkänt avtal: utan det kan ingen säljare skicka ett avtal.
import { db, must, unique } from "../support/services";
import { expect, test } from "../support/test";
import { card, expectMessage } from "../support/ui";
import { readWorld, saveWorld } from "../support/world";

test.describe.configure({ mode: "serial" });

for (const company of ["a", "b"] as const) {
  const name = unique("Bredband");

  test(`företag ${company.toUpperCase()}: administratören lägger upp en produkt med pris`, async ({ as }) => {
    const page = await as(company);
    await page.goto("/app/products");
    const form = card(page, "Ny produkt");
    await form.getByLabel("Namn", { exact: true }).fill(name);
    await form.getByLabel("Startavgift").fill("99");
    await form.getByLabel("Månadsavgift").fill("399");
    await form.getByLabel("Bindningstid (mån)").fill("12");
    await form.getByLabel("Uppsägningstid (mån)").fill("1");
    await form.getByRole("button", { name: "Skapa produkt och prisversion" }).click();
    // Appen går direkt vidare till avtalet som hör till produkten.
    await expectMessage(page, `${name} är skapad`);
    await page.goto("/app/products");
    const row = page.getByRole("row", { name });
    await expect(row).toContainText("399");
    await expect(row).toContainText("12 mån");
    await expect(row.getByRole("link", { name: "Lägg till avtal" })).toBeVisible();
  });

  test(`företag ${company.toUpperCase()}: avtalet skrivs, granskas och godkänns`, async ({ as }) => {
    const page = await as(company);
    await page.goto("/app/products");
    await page.getByRole("row", { name }).getByRole("link", { name: "Lägg till avtal" }).click();
    const form = card(page, "Nytt avtal för en produkt");
    await expect(form.getByLabel("Avtalets namn")).toHaveValue(name);
    await form.getByLabel("Avtalstyp").fill("abonnemang");
    await form.getByLabel("Målgrupp").selectOption("BOTH");
    await form.getByLabel("Fullständiga villkor").fill("Bindningstid: {{price.binding_months?ingen}} månader. Uppsägningstid: {{price.notice_months?ingen}} månad.\n\nAvtalet upprättades {{today}}.");
    await form.getByRole("button", { name: "Spara som utkast" }).click();
    await expectMessage(page, "Sparat som utkast");
    await page.goto("/app/products");
    await page.getByRole("row", { name }).getByRole("link", { name: "Avtal väntar på godkännande" }).click();
    await page.getByRole("button", { name: "Godkänn version 1" }).click();
    await expectMessage(page, "Versionen är godkänd");

    const product = await must(db.from("products").select("id").eq("tenant_id", readWorld()[company].id).eq("name", name).single());
    const world = readWorld();
    world[company].product = { id: product.id, name };
    saveWorld(world);
  });
}
