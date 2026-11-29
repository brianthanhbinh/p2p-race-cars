// Cloudflare Realtime TURN credential vending endpoint.
// Deploy this folder as its own Vercel project (Root Directory: turn-service).
const WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS = 12;
const requests = new Map();

function send(res, status, body, origin) {
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  return res.status(status).json(body);
}

export default async function handler(req, res) {
  const origin = req.headers.origin || "";
  const allowed = (process.env.ALLOWED_ORIGINS || "https://brianthanhbinh.github.io")
    .split(",").map(value => value.trim()).filter(Boolean);

  if (req.method === "OPTIONS") {
    if (!allowed.includes(origin)) return res.status(403).end();
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "86400");
    return res.status(204).end();
  }

  if (req.method !== "GET") return send(res, 405, { error: "Method not allowed" }, origin);
  if (!allowed.includes(origin)) return send(res, 403, { error: "Origin not allowed" }, origin);

  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  const now = Date.now();
  const recent = (requests.get(ip) || []).filter(time => now - time < WINDOW_MS);
  if (recent.length >= MAX_REQUESTS) {
    requests.set(ip, recent);
    return send(res, 429, { error: "Too many TURN credential requests. Try again shortly." }, origin);
  }
  recent.push(now);
  requests.set(ip, recent);

  const keyId = process.env.CLOUDFLARE_TURN_KEY_ID;
  const apiToken = process.env.CLOUDFLARE_TURN_API_TOKEN;
  if (!keyId || !apiToken) {
    return send(res, 503, { error: "TURN provider is not configured yet." }, origin);
  }

  try {
    const response = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ ttl: 3600 })
      }
    );

    const data = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(data.iceServers)) {
      console.error("[TURN API] Provider rejected credential request:", response.status);
      return send(res, 502, { error: "TURN provider could not issue credentials." }, origin);
    }

    // Trystero accepts TURN server entries through turnConfig. Keep browser-safe
    // URLs only; port 53 can stall browser ICE gathering.
    const turnConfig = data.iceServers
      .filter(server => server && server.username && server.credential)
      .map(server => ({
        urls: (Array.isArray(server.urls) ? server.urls : [server.urls])
          .filter(url => typeof url === "string" && /^turns?:/i.test(url) && !/:53(?:\?|$)/.test(url)),
        username: server.username,
        credential: server.credential
      }))
      .filter(server => server.urls.length > 0);

    if (!turnConfig.length) {
      return send(res, 502, { error: "TURN provider returned no usable TURN servers." }, origin);
    }

    return send(res, 200, { turnConfig, expiresIn: 3600 }, origin);
  } catch (error) {
    console.error("[TURN API] Credential request failed:", error);
    return send(res, 502, { error: "Could not contact the TURN provider." }, origin);
  }
}
