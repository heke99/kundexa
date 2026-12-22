// Varje sida för varje roll: den som ska in kommer in utan fel, den andra nekas.
import { canAccessRoute, routeAccessMap } from "../../src/lib/permissions";
import { expect, test } from "../support/test";
import { roles } from "../support/world";

test.describe.configure({ mode: "parallel" });

const routes = Object.keys(routeAccessMap);

for (const role of roles.filter((name) => name !== "sales2")) {
  test(`${role}: sidorna som hör till rollen öppnas utan fel`, async ({ as }) => {
    const page = await as("a", role);
    const problems: string[] = [];
    let current = "";
    page.on("pageerror", (error) => problems.push(`${current}: ${error.message}`));
    page.on("response", (response) => { if (response.status() >= 500) problems.push(`${current}: ${response.status()} ${new URL(response.url()).pathname}`); });
    for (const route of routes.filter((path) => canAccessRoute(role, path))) {
      current = route;
      await page.goto(route, { waitUntil: "domcontentloaded" });
      // Säljarens startsida är ringvyn.
      const landing = route === "/app" && role === "sales" ? "/app/dialer" : route;
      if (new URL(page.url()).pathname !== landing) problems.push(`${route}: skickades till ${page.url()}`);
      await expect(page.locator("main h1").first(), route).toBeVisible();
      if (await page.getByText(/Något gick fel|Application error/i).count()) problems.push(`${route}: felsida`);
    }
    expect(problems).toEqual([]);
  });

  test(`${role}: övriga sidor nekas`, async ({ as }) => {
    const page = await as("a", role);
    const open: string[] = [];
    for (const route of routes.filter((path) => !canAccessRoute(role, path))) {
      // Själva nekandet är omdirigeringen; startsidan bakom den behöver inte laddas.
      const response = await page.request.get(route, { maxRedirects: 0 });
      if (response.status() !== 307 || !response.headers().location?.startsWith("/app?error=")) open.push(`${route}: ${response.status()} ${response.headers().location ?? ""}`);
    }
    expect(open).toEqual([]);
  });
}

test("den som nekas en sida får veta varför", async ({ as }) => {
  // Säljarens startsida är Ringa, de andras är översikten.
  for (const role of ["viewer", "sales"] as const) {
    const page = await as("a", role);
    await page.goto("/app/webhooks");
    await expect(page).toHaveURL(/\?error=/);
    await expect(page.getByText("Din roll har inte tillgång till den sidan")).toBeVisible();
  }
});
