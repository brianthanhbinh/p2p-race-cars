# Random Rush TURN credential service

This is a tiny Vercel Function used only to issue short-lived Cloudflare Realtime TURN credentials. It does not host rooms, game state, or race traffic.

## Deploy

Create a separate Vercel project linked to this repository and set its Root Directory to `turn-service`.

Add these Environment Variables to the Vercel project:

- `CLOUDFLARE_TURN_KEY_ID`: the TURN key ID from Cloudflare Realtime
- `CLOUDFLARE_TURN_API_TOKEN`: the secret key/token for that TURN key
- `ALLOWED_ORIGINS`: `https://brianthanhbinh.github.io` (optional; this is the default)

Redeploy after setting the variables.

The endpoint is `/api/turn`. It returns 1-hour temporary TURN credentials. The long-lived Cloudflare key stays server-side and must never be placed in the game repository or browser code.

## Notes

- The endpoint only accepts requests from configured browser origins and applies a small best-effort in-memory per-IP rate limit.
- Origin checks and in-memory limits are abuse friction, not strong authentication. Monitor usage in Cloudflare and add stronger rate limiting if the endpoint becomes public at scale.
- Cloudflare Realtime TURN has usage-based billing after its current free allowance; review the provider's current pricing before enabling it.
