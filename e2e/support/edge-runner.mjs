// Kör Kundexas sju edge-funktioner i en Deno-process, bakom samma sökvägar som
// Supabase använder (/functions/v1/<namn>). Funktionernas kod är oförändrad; bara
// `Deno.serve` fångas upp så att de kan dela port.
import "./reroute-fetch.mjs";
import { PUBLIC_TEST_ADDRESS } from "./edge-dns.mjs";

// Utgående webhookar går inte genom `fetch` utan genom en egen uppkoppling till
// den adress som kontrollerats. Den hamnar hos `provider-stub.mjs`, utan TLS:
// certifikatkontrollen prövas i scripts/audit-native-http-regressions.cjs.
const connect = Deno.connect.bind(Deno);
const startTls = Deno.startTls.bind(Deno);
const stub = new URL(Deno.env.get("E2E_STUB_URL"));
Deno.connect = (options) => options.hostname === PUBLIC_TEST_ADDRESS ? connect({ hostname: stub.hostname, port: Number(stub.port) }) : connect(options);
Deno.startTls = async (connection, options) => options?.hostname?.endsWith(".kund.test")
  ? { read: (buffer) => connection.read(buffer), write: (bytes) => connection.write(bytes), close: () => connection.close(), handshake: async () => undefined }
  : await startTls(connection, options);

const workers = [
  "automation-runner", "data-worker", "ingestion-worker", "compliance-worker",
  "parsehub-worker", "maintenance-worker", "process-outbox",
];
const handlers = new Map();
const serve = Deno.serve.bind(Deno);
for (const worker of workers) {
  Deno.serve = (...args) => { handlers.set(worker, args.find((value) => typeof value === "function")); return {}; };
  await import(new URL(`../../supabase/functions/${worker}/index.ts`, import.meta.url).href);
}
Deno.serve = serve;

serve({ hostname: "127.0.0.1", port: Number(Deno.env.get("E2E_EDGE_PORT")) }, (request) => {
  const { pathname } = new URL(request.url);
  if (pathname === "/health") return Response.json({ workers: [...handlers.keys()] });
  const handler = handlers.get(pathname.replace("/functions/v1/", ""));
  return handler ? handler(request) : new Response("function_not_found", { status: 404 });
});
