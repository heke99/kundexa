// Kör Kundexas sju edge-funktioner i en Deno-process, bakom samma sökvägar som
// Supabase använder (/functions/v1/<namn>). Funktionernas kod är oförändrad; bara
// `Deno.serve` fångas upp så att de kan dela port.
import "./reroute-fetch.mjs";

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
