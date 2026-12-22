// Alla flöden importerar `test` härifrån. `as("a", "sales")` öppnar en webbläsare
// inloggad som den personen; `anonymous()` en utloggad. Alla stängs efter testet.
import { test as base, type BrowserContext, type Page } from "@playwright/test";
import { signedInSeller } from "./sellers";
import { stateFor, type Person, type RoleKey } from "./world";

type Fixtures = {
  as: (company: "a" | "b" | "platform", role?: RoleKey) => Promise<Page>;
  anonymous: () => Promise<Page>;
  /** En nyanställd säljare i företag A:s team, inloggad och med egen telefon. */
  seller: { page: Page; person: Person };
};

export const test = base.extend<Fixtures>({
  as: async ({ browser }, use) => {
    const opened: BrowserContext[] = [];
    await use(async (company, role = "owner") => {
      const context = await browser.newContext({ storageState: stateFor(company, role) });
      opened.push(context);
      return context.newPage();
    });
    await Promise.all(opened.map((context) => context.close()));
  },
  seller: async ({ browser }, use) => {
    const seller = await signedInSeller(browser, "a");
    await use(seller);
    await seller.page.context().close();
  },
  anonymous: async ({ browser }, use) => {
    const opened: BrowserContext[] = [];
    await use(async () => {
      const context = await browser.newContext();
      opened.push(context);
      return context.newPage();
    });
    await Promise.all(opened.map((context) => context.close()));
  },
});

export { expect, type Page } from "@playwright/test";
