/**
 * Optional 20-line Cloudflare Worker CORS proxy for TETR.IO Tetra Channel API (ch.tetr.io/api).
 * Free tier: 100,000 requests/day.
 *
 * Deploy:
 *   1. Cloudflare Dashboard -> Workers & Pages -> Create Worker -> Paste this file -> Deploy.
 *   2. Copy the worker URL (e.g. https://ttr-ch-proxy.<you>.workers.dev) into TTR Replay Settings -> API Proxy URL.
 */
export default {
  async fetch(request) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    }

    const url = new URL(request.url);
    const apiPath = url.pathname + url.search;
    if (!apiPath.startsWith("/api/")) {
      return new Response("TETR.IO Tetra Channel CORS Proxy — use /api/...", { status: 200 });
    }

    const upstream = await fetch("https://ch.tetr.io" + apiPath, {
      headers: {
        "User-Agent": "TTR-Replay-Viewer/1.0",
        "X-Session-ID": "ttr-replay-cf-proxy"
      }
    });

    const headers = new Headers(upstream.headers);
    headers.set("Access-Control-Allow-Origin", "*");
    headers.set("Cache-Control", "public, max-age=120");
    return new Response(upstream.body, { status: upstream.status, headers });
  }
};
