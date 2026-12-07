const origin = self.location.origin;
const LOCALE_RE = /^\/(?:zh|ja|es|fr|de|hi|pt|ru|te|ta|pl|nl|kn|vi|id|ur|bho|mai|ko|bn|ar)(?:\/|$)/;
const LOCALE_TAIL_RE = /^\/(?:zh|ja|es|fr|de|hi|pt|ru|te|ta|pl|nl|kn|vi|id|ur|bho|mai|ko|bn|ar)(\/.*)$/;
let indexPromise;

function getIndex() {
  if (!indexPromise) {
    indexPromise = fetch("/locale-routes.json")
      .then(response => response.json())
      .catch(error => {
        indexPromise = undefined;
        throw error;
      });
  }
  return indexPromise;
}

self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (url.origin !== origin || !["GET", "HEAD"].includes(event.request.method)) return;
  if (!LOCALE_RE.test(url.pathname)) return;
  event.respondWith(serve(url.pathname, event.request));
});

async function serve(path, request) {
  const data = await getIndex();
  const routes = data.routes;
  const fallbacks = data.fallbacks;
  const entry = routes[path] || routes[path + "/"];
  if (!entry) {
    const match = path.match(LOCALE_TAIL_RE);
    if (match && (request.mode === "navigate" || (!path.includes("__next.") && !/\.[a-z0-9]+$/i.test(path)))) {
      const base = match[1];
      const target = fallbacks[base] ? base : fallbacks[base + "/"] ? base + "/" : null;
      if (target) return Response.redirect(origin + target, 302);
    }
    return new Response("Resource unavailable in the local package.", { status: 404 });
  }
  const [shard, mime, start, length] = entry;
  const headers = new Headers({ "Content-Type": mime, "X-Content-Type-Options": "nosniff" });
  if (request.method === "HEAD") return new Response(null, { headers });
  const response = await fetch("/payload/" + shard, {
    headers: { Range: "bytes=" + start + "-" + (start + length - 1) }
  });
  if (!response.ok) return new Response("Package shard unavailable.", { status: 404 });
  let chunk = await response.blob();
  if (chunk.size !== length) chunk = chunk.slice(start, start + length);
  const body = chunk.stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(body, { headers });
}
