// Det plattformsägaren gör med företag.
import { expect, type Page } from "@playwright/test";
import { db, must, unique } from "./services";
import { acceptInvitation, card, expectMessage } from "./ui";

/** Ett nytt företag vars ägare har aktiverat sitt konto. */
export async function newCompany(platform: Page, visitor: Page) {
  const name = unique("Gamma");
  const email = `agare.${name.split(" ")[1]}@e2e.test`;
  await platform.goto("/app/platform");
  const form = card(platform, "Ny tenant och ägare");
  await form.getByLabel("Visningsnamn").fill(name);
  await form.getByLabel("Juridiskt namn").fill(`${name} AB`);
  await form.getByLabel("Ägarens förnamn").fill("Gun");
  await form.getByLabel("Ägarens efternamn").fill("Gamma");
  await form.getByLabel("Tenantägarens e-post").fill(email);
  await form.getByRole("button", { name: "Skapa tenant och ägare" }).click();
  await expectMessage(platform, "Tenant och ägare skapades");
  await acceptInvitation(visitor, email);
  await expect(visitor).toHaveURL(/\/app/);
  const { id } = await must(db.from("tenants").select("id").eq("name", name).single());
  return { id, name, email };
}

/** Pausar eller aktiverar ett företag. */
export async function setStatus(platform: Page, company: string, status: string) {
  await platform.goto("/app/platform");
  const form = platform.locator("form").filter({ has: platform.getByLabel(`Status för ${company}`) });
  await form.getByLabel(`Status för ${company}`).selectOption(status);
  await form.getByPlaceholder("Anledning till ändringen").fill("Obetald faktura");
  await form.getByRole("button", { name: "Spara status" }).click();
  await expectMessage(platform, "Tenantstatus uppdaterad");
}
