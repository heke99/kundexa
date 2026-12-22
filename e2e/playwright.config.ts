import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { appEnv, edgeEnv, ports, repoRoot, urls, workDir } from "./support/settings.mjs";

const support = path.join(repoRoot, "e2e/support");
const reroute = { E2E_STUB_URL: urls.stub, E2E_EDGE_URL: urls.edge };

export default defineConfig({
  testDir: "./flows",
  outputDir: path.join(workDir, "results"),
  // Varje körning skapar egna företag och användare, så körningar stör inte
  // varandra och databasen behöver inte nollställas emellan.
  fullyParallel: false,
  workers: process.env.CI ? 2 : 3,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["./support/summary-reporter.ts"], ["json", { outputFile: path.join(workDir, "results.json") }]],
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
    baseURL: urls.app,
    locale: "sv-SE",
    timezoneId: "Europe/Stockholm",
    screenshot: "only-on-failure",
    trace: "off",
    // Ett klick som inte går att göra ska säga det direkt, inte vänta ut testet.
    actionTimeout: 10_000,
    navigationTimeout: 20_000,
    launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] },
  },
  projects: [
    // Registreringen och inställningarna körs först och på riktigt. Resten av
    // flödena återanvänder inloggningarna, numren och anslutningarna de skapar.
    { name: "registrering", testMatch: /01-.*\.spec\.ts/ },
    { name: "inställningar", testMatch: /02-installningar\.spec\.ts/, dependencies: ["registrering"] },
    // Avtalsmallen knyts till det bolag som är inlagt när den skapas.
    { name: "produkter", testMatch: /02-produkter\.spec\.ts/, dependencies: ["inställningar"] },
    { name: "flöden", testIgnore: /0[12]-.*\.spec\.ts/, dependencies: ["produkter"] },
  ],
  webServer: [
    {
      name: "leverantörer", command: `node ${path.join(support, "provider-stub.mjs")}`,
      env: { E2E_STUB_PORT: String(ports.stub) }, url: `${urls.stub}/health`, reuseExistingServer: Boolean(process.env.E2E_REUSE),
    },
    {
      name: "bakgrundsjobb", command: `npx deno run --allow-all --no-check --import-map=${path.join(support, "edge-imports.json")} ${path.join(support, "edge-runner.mjs")}`, cwd: repoRoot,
      env: { ...edgeEnv(), ...reroute, E2E_EDGE_PORT: String(ports.edge) }, url: `${urls.edge}/health`, reuseExistingServer: Boolean(process.env.E2E_REUSE), timeout: 120_000,
    },
    {
      name: "webbapp", command: `npx next start -p ${ports.app}`, cwd: repoRoot,
      env: { ...appEnv(), ...reroute, NODE_ENV: "production", NODE_OPTIONS: `--import=${path.join(support, "reroute-fetch.mjs")}` },
      url: `${urls.app}/api/health`, reuseExistingServer: Boolean(process.env.E2E_REUSE), timeout: 120_000, stdout: "pipe",
    },
  ],
});
