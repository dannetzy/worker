const ENKA_API = "https://enka.network/api/uid";

const PFPS_URL =
  "https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/gi/pfps.json";

const NAMECARDS_URL =
  "https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/gi/namecards.json";

const ALLOWED_ORIGINS = new Set([
  "https://danne.my.id",
]);

function isAllowedOrigin(origin) {
  if (!origin) return false;

  try {
    const url = new URL(origin);

    // Allow localhost and 127.0.0.1 on any port.
    if (
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname)
    ) {
      return true;
    }

    return ALLOWED_ORIGINS.has(origin);
  } catch {
    return false;
  }
}

function corsHeaders(origin) {
  const headers = new Headers({
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  });

  if (isAllowedOrigin(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }

  return headers;
}

function jsonResponse(data, status, origin, extraHeaders = {}) {
  const headers = corsHeaders(origin);

  headers.set("Content-Type", "application/json; charset=utf-8");

  for (const [key, value] of Object.entries(extraHeaders)) {
    headers.set(key, value);
  }

  return new Response(JSON.stringify(data), {
    status,
    headers,
  });
}

function errorResponse(message, status, origin) {
  return jsonResponse({ error: message }, status, origin);
}

async function getCachedJson(url, cacheKeyUrl, ttl = 86400) {
  const cache = caches.default;
  const cacheKey = new Request(cacheKeyUrl);

  const cached = await cache.match(cacheKey);

  if (cached) {
    return cached.json();
  }

  const response = await fetch(url, {
    headers: {
      "User-Agent": "DannePersonalWebsite/1.0",
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch static data: ${response.status}`);
  }

  const data = await response.json();

  const cacheResponse = new Response(JSON.stringify(data), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": `public, max-age=${ttl}`,
    },
  });

  await cache.put(cacheKey, cacheResponse);

  return data;
}

async function resolveAssets(playerInfo, origin) {
  const [pfps, namecards] = await Promise.all([
    getCachedJson(
      PFPS_URL,
      `${origin}/__cache/static/pfps`
    ),
    getCachedJson(
      NAMECARDS_URL,
      `${origin}/__cache/static/namecards`
    ),
  ]);

  // Support both the fields in your response and the documented variants.
  const profilePictureId =
    playerInfo.profilePicture?.id ??
    playerInfo.profilePicture?.avatarId;

  const namecardId =
    playerInfo.nameCardId ??
    playerInfo.namecardId;

  const profilePicture = pfps[String(profilePictureId)];
  const namecard = namecards[String(namecardId)];

  return {
    avatarUrl: profilePicture?.IconPath
      ? `https://enka.network${profilePicture.IconPath}`
      : null,

    namecardUrl: namecard?.Icon
      ? `https://enka.network${namecard.Icon}`
      : null,
  };
}

function normalizeStats(player) {
  return {
    achievements: player.finishAchievementNum ?? null,

    abyss: {
      floor: player.towerFloorIndex ?? null,
      chamber: player.towerLevelIndex ?? null,
      stars: player.towerStarIndex ?? null,
    },

    theater: {
      act: player.theaterActIndex ?? null,
      stars: player.theaterStarIndex ?? null,
      difficulty: player.theaterModeIndex ?? null,
    },

    stygian: {
      seconds: player.stygianSeconds ?? null,
      difficulty: player.stygianIndex ?? null,
      id: player.stygianId ?? null,
    },
  };
}

export async function handleGenshin(request, env) {
  const origin = request.headers.get("Origin") ?? "";

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: corsHeaders(origin),
    });
  }

  if (request.method !== "GET") {
    return errorResponse("Method not allowed", 405, origin);
  }

    if (origin && !isAllowedOrigin(origin)) {
    return errorResponse("Origin not allowed", 403, origin);
    }

  const uid = String(env.GENSHIN_UID ?? "").trim();

  if (!/^\d{9}$/.test(uid)) {
    return errorResponse("Invalid or missing GENSHIN_UID", 500, origin);
  }

  const cache = caches.default;
  const cacheKey = new Request(
    `${new URL(request.url).origin}/__cache/genshin/${uid}`
  );

  try {
    // Cache the profile using Enka's own TTL when available.
    const cached = await cache.match(cacheKey);

    if (cached) {
      const headers = corsHeaders(origin);
      headers.set("Content-Type", "application/json; charset=utf-8");
      headers.set("Cache-Control", "public, max-age=60");

      return new Response(cached.body, {
        status: cached.status,
        headers,
      });
    }

    const enkaResponse = await fetch(
      `${ENKA_API}/${uid}/?info`,
      {
        headers: {
          "User-Agent": "DannePersonalWebsite/1.0",
        },
      }
    );

    if (!enkaResponse.ok) {
      return errorResponse(
        `Enka returned HTTP ${enkaResponse.status}`,
        enkaResponse.status,
        origin
      );
    }

    const enkaData = await enkaResponse.json();
    const playerInfo = enkaData.playerInfo;

    if (!playerInfo) {
      return errorResponse("Player information not found", 404, origin);
    }

    const assets = await resolveAssets(
      playerInfo,
      new URL(request.url).origin
    );

    const responseData = {
      uid,
      ttl: enkaData.ttl ?? null,
      playerInfo,
      stats: normalizeStats(playerInfo),
      ...assets,
    };

    // Enka's ttl is the time until its next showcase refresh.
    // Use a short fallback if the API doesn't provide a usable value.
    const enkaTtl = Number(enkaData.ttl);
    const cacheTtl =
      Number.isFinite(enkaTtl) && enkaTtl > 0
        ? Math.min(enkaTtl, 3600)
        : 60;

    const cacheResponse = new Response(
      JSON.stringify(responseData),
      {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": `public, max-age=${cacheTtl}`,
        },
      }
    );

    await cache.put(cacheKey, cacheResponse.clone());

    const headers = corsHeaders(origin);
    headers.set("Content-Type", "application/json; charset=utf-8");
    headers.set("Cache-Control", `public, max-age=${cacheTtl}`);

    return new Response(cacheResponse.body, {
      status: 200,
      headers,
    });
  } catch (error) {
    console.error("Genshin handler error:", error);

    return errorResponse(
      "Failed to retrieve Genshin profile",
      500,
      origin
    );
  }
}