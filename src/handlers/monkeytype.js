
const USERNAME = "DannnTzy";
const CACHE_TTL = 60 * 60; // 1 hour

const ALLOWED_ORIGINS = [
  "https://danne.my.id",
];

function isAllowedOrigin(origin) {
  if (ALLOWED_ORIGINS.includes(origin)) return true;

  try {
    const url = new URL(origin);

    return (
      (url.hostname === "localhost" ||
       url.hostname === "127.0.0.1") &&
      url.protocol === "http:"
    );
  } catch {
    return false;
  }
}

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}

function jsonResponse(data, status, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
  });
}

export async function handleMonkeytype(request, env, ctx) {
  const origin = request.headers.get("Origin");

  if (origin && !isAllowedOrigin(origin)) {
    return jsonResponse({ error: "Origin not allowed" }, 403);
  }

  const allowedOrigin = origin || ALLOWED_ORIGINS[0];
  const headers = corsHeaders(allowedOrigin);

  if (request.method === "OPTIONS") {
    return new Response(null, { headers });
  }

  if (request.method !== "GET") {
    return jsonResponse(
      { error: "Method not allowed" },
      405,
      { ...headers, Allow: "GET, OPTIONS" }
    );
  }

  if (!env.MONKEYTYPE_API_KEY) {
    return jsonResponse(
      { error: "Monkeytype API key is not configured" },
      500,
      headers
    );
  }

  const cache = caches.default;

  const cacheKey = new Request(
    "https://api.mdannefebrian.workers.dev/cache/monkeytype-profile-v1"
  );

  const staleCacheKey = new Request(
    "https://api.mdannefebrian.workers.dev/cache/monkeytype-profile-stale-v1"
  );

  const cachedResponse = await cache.match(cacheKey);

  if (cachedResponse) {
    const response = new Response(cachedResponse.body, cachedResponse);

    response.headers.set("Access-Control-Allow-Origin", allowedOrigin);
    response.headers.set("Vary", "Origin");
    response.headers.set("X-Cache", "HIT");

    return response;
  }

  try {
    const apiResponse = await fetch(
      `https://api.monkeytype.com/users/${encodeURIComponent(USERNAME)}/profile`,
      {
        headers: {
          Authorization: `ApeKey ${env.MONKEYTYPE_API_KEY}`,
        },
      }
    );

    if (!apiResponse.ok) {
      const staleResponse = await cache.match(staleCacheKey);

      if (staleResponse) {
        const response = new Response(staleResponse.body, staleResponse);

        response.headers.set("Access-Control-Allow-Origin", allowedOrigin);
        response.headers.set("Vary", "Origin");
        response.headers.set("X-Cache", "STALE");

        return response;
      }

      return jsonResponse(
        {
          error: "Monkeytype API request failed",
          status: apiResponse.status,
        },
        502,
        headers
      );
    }

    const data = await apiResponse.json();

    const response = jsonResponse(data, 200, {
      ...headers,
      "Cache-Control": `public, max-age=${CACHE_TTL}`,
      "X-Cache": "MISS",
    });

    ctx.waitUntil(
      Promise.all([
        cache.put(cacheKey, response.clone()),

        cache.put(
          staleCacheKey,
          new Response(JSON.stringify(data), {
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": "public, max-age=86400",
            },
          })
        ),
      ])
    );

    return response;

  } catch (error) {
    const staleResponse = await cache.match(staleCacheKey);

    if (staleResponse) {
      const response = new Response(staleResponse.body, staleResponse);

      response.headers.set("Access-Control-Allow-Origin", allowedOrigin);
      response.headers.set("Vary", "Origin");
      response.headers.set("X-Cache", "STALE");

      return response;
    }

    return jsonResponse(
      { error: "Unable to fetch Monkeytype profile" },
      502,
      headers
    );
  }
}
