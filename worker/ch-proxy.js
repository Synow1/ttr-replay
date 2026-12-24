/**
 * Optional Cloudflare Worker that lets the site look up any TETR.IO player on the spot.
 * TETR.IO's API only answers browsers on tetr.io itself, so this passes requests on. Free plan: 100,000 a day.
 *
 * Deploy:
 *   1. Cloudflare dashboard -> Workers & Pages -> Create Worker -> paste this file -> Deploy.
 *   2. Put its address (https://<name>.<you>.workers.dev) into the site: 검색 -> 모든 유저 실시간 조회.
 */
const SITES = ["https://synow1.github.io"]; // pages that may use this worker; add yours if you host a copy
const ALLOWED = /^\/api\/(general|users|records|news|labs|achievements)\/[\w./:-]*$/;
const KEEP = 120; // seconds an answer is reused, so repeated visits do not reach TETR.IO again

export default {
  async fetch(request) {
    const origin = request.headers.get("Origin");
    const headers = { Vary: "Origin" };
    if (origin && SITES.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
    else return new Response("Not for this site", { status: 403, headers });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...headers, "Access-Control-Allow-Methods": "GET" } });

    const url = new URL(request.url);
    if (request.method !== "GET" || !ALLOWED.test(url.pathname)) return new Response("Not found", { status: 404, headers });
    const upstream = await fetch(`https://ch.tetr.io${url.pathname}${url.search}`, {
      headers: { "User-Agent": "TTR-Replay-Viewer/1.0" },
      cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": KEEP, "400-599": 0 } }
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { ...headers, "Content-Type": "application/json", "Cache-Control": `public, max-age=${KEEP}` }
    });
  }
};
