# Me Mentor MVP (disabled by default)

Separate Telegram bot hosted by the existing ME Notes Node HTTP listener. No new Render service. No AI API. No changes to existing Notes tables, webhook, or startup configuration.

## Test
`node --test me-notes-bot/me-mentor.test.cjs`
`node --check me-notes-bot/server.cjs`
`node --check me-notes-bot/me-mentor.cjs`

## Activation (only after testing and approval)
1. Create a separate Telegram bot via BotFather and a separate Turso database with database-scoped credentials. Never reuse Notes credentials.
2. Set the following environment variables on the existing Render service (never in GitHub source):
   - ME_MENTOR_BOT_TOKEN
   - ME_MENTOR_WEBHOOK_SECRET (random 32–256 URL-safe characters)
   - ME_MENTOR_TURSO_URL
   - ME_MENTOR_TURSO_TOKEN
   - ME_MENTOR_ENABLED=true
3. Register only the new bot's webhook: https://me-notes-chat-test.onrender.com/mentor/telegram/webhook with its own secret_token and allowed_updates=["message"]. Do not modify the Notes webhook or use the Notes token.
4. Verify both bots separately, including missing data and two different Telegram user IDs. Disable with ME_MENTOR_ENABLED=false if necessary.

No automatic Mentor webhook registration. Database initialization is lazy. A disabled or misconfigured Mentor does not access its database and returns 404. The existing Notes route remains unchanged. Shared process means outages, memory and CPU are still shared. Do not claim complete failure isolation.

## Scope
Private-chat MVP, monthly manual snapshots via /sozla, /qiymatlar, /hisobot, /xavfsizlik, /maqsad, /formula, /dars. Unknown fields are not treated as zero. User-specific database keys and monotonic update_id protect each field from stale writes. No linking with Notes, no automatic import, no Mini App, no full 100-formula curriculum yet. No personalized investment recommendation. Delivery retry may duplicate replies but saved amounts are absolute, not additive.
