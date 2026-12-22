// Laddas före appen (NODE_OPTIONS=--import) och före bakgrundsjobben (Deno).
//
// Inget anrop får lämna maskinen: Sinch, Resend och kundernas webhookadresser
// hamnar hos `provider-stub.mjs`, som spelar in dem så att testerna kan läsa vad
// som faktiskt skickades. Appens anrop till edge-funktionerna går till
// `edge-runner.mjs`.
const read = (name) => (typeof Deno === "undefined" ? process.env[name] : Deno.env.get(name));
const stubUrl = read("E2E_STUB_URL");
const edgeUrl = read("E2E_EDGE_URL");
const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

if (stubUrl && !globalThis.__kundexaE2eReroute) {
  globalThis.__kundexaE2eReroute = true;
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (input, init) => {
    const source = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    let url;
    try { url = new URL(source); } catch { return original(input, init); }
    if (!/^https?:$/.test(url.protocol)) return original(input, init);
    let target = null;
    if (LOCAL.has(url.hostname)) {
      if (edgeUrl && url.pathname.startsWith("/functions/v1/")) target = `${edgeUrl}${url.pathname}${url.search}`;
    } else {
      target = `${stubUrl}/__external/${url.host}${url.pathname}${url.search}`;
    }
    if (!target) return original(input, init);
    return typeof input === "object" && !(input instanceof URL)
      ? original(new Request(target, input), init)
      : original(target, init);
  };
}
