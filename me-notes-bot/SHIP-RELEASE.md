# Financial ship — ME Notes
The ship is an additive read-only visualization of the existing ledger, not a bank statement or a forecast. It never posts transactions. The original navigation and quick entry are unchanged.

Current personal/family workspace, current month only: at least a 7-day span and two recorded dates, a confirmed opening when required, and today's reconciled actual balance are prerequisites. A negative recorded operating cashflow or recorded overdue obligation gives storm. Higher stages additionally require a current essential-expense/reserve plan, explicit actual savings confirmation, known debt dates and conservative coverage. Borrowed funds do not count as earnings. Reserve and goals are user-reported. Insufficient evidence is neutral, not a financial grade.

The five-stage demonstration is separate from real accounts. It never modifies the ledger. The signed user can explicitly request one sample GIF per stage per day. Real notifications are opt-in, per workspace; the first confirmed stage establishes a baseline, monthly rollover resets it, and subsequent confirmed changes are claimed atomically before Telegram delivery, without retry when delivery is uncertain. Archived accounts are excluded; deletion removes both new tables' records.

QA: run `node --test tests/*.test.cjs me-notes-bot/*.test.cjs me-notes-bot/tests/*.test.cjs` from repository root. Use a test account and synthetic ledger; open financial ship, tap/drag water, tap objects, preview five stages, send one sample explicitly, verify returning from demo preserves actual state. Verify opt-in and opt-out. Do not simulate real money or send user messages without permission. Actual Telegram delivery and Android interaction need a live owner test.

Rollback: revert this release through the normal deployment workflow; the two additive tables may remain inert, preserving preferences and never affecting transactions.

## Cartoon and relaxation update
The layered animated SVG is responsive. Touch the sea, crew, clouds, fish, birds and lighthouse. The calm-mode switch stops decorative motion, and system reduced-motion preferences are respected. The untimed sea-star game is an isolated local widget: six stars, tap or drag, replay or exit. It has no API requests, account data, persistence, rewards, money or financial effects. Returning to the financial display preserves the real stage. The previously shipped GIF notification system is unchanged.

Replacement GIF assets may be supplied as silent landscape GIF or MP4 footage (recommended 16:9, 4–6 seconds, 15–24 fps). Validate and export the five in a consistent size, order 0 storm, 1 waves, 2 calm sea, 3 stable sailing, 4 new horizon; preserve the original shipping paths, update cache version and confirm the actual Telegram preview on a test account. No automatic change to financial assessment or captions.

### Seasonal scenery (2026-12-29)
Four device-local seasons and 06:00–18:59 day / 19:00–05:59 night; refreshes per minute. Scene and sail settings are visual only, ship paint uses actual confirmed assessment for the five island milestones, and locked islands remain locked in samples or games. Sail color is session-only and resets on workspace changes. Fish follow water touch and return when released. No ledger, API, notification, or navigation changes.

### Dedicated ship window (2026-12-29)
Home keeps an actual-stage summary only. The ship opens via a button in a native dialog with a larger game area, back button, Escape/cancel and Telegram BackButton integration. Closing exits the game/sample but does not send requests, and changing account/month closes the window. Home status remains real even when previewing stages. The four main navigation buttons and ledger remain unchanged.
