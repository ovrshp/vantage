// Vantage flight relay — a free Cloudflare Worker.
// Free flight feeds block direct requests from web pages; this relays them for ovrshp.github.io only.
// Deploy: Cloudflare dashboard > Workers & Pages > Create > Hello World > paste this file > Deploy.
const ALLOW = ["https://ovrshp.github.io"];
const UPSTREAM = "https://api.adsb.lol";            // free, no key
export default {
  async fetch(req) {
    const origin = req.headers.get("Origin") || "";
    const cors = { "Access-Control-Allow-Origin": ALLOW.includes(origin) ? origin : ALLOW[0], "Vary": "Origin" };
    if (req.method === "OPTIONS") return new Response(null, { headers: { ...cors, "Access-Control-Allow-Methods": "GET" } });
    const url = new URL(req.url);
    // only the two read-only endpoints the app uses
    if (!/^\/v2\/(mil|lat\/-?[\d.]+\/lon\/-?[\d.]+\/dist\/\d{1,3})$/.test(url.pathname)) return new Response("Not found", { status: 404, headers: cors });
    const r = await fetch(UPSTREAM + url.pathname, { headers: { "User-Agent": "Vantage relay" }, cf: { cacheTtl: 8, cacheEverything: true } });
    return new Response(r.body, { status: r.status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "public, max-age=8" } });
  },
};
