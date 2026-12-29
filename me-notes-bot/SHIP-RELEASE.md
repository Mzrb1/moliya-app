# Financial ship — ME Notes
The ship is an additive read-only visualization of the existing ledger, not a bank statement or a forecast. It never posts transactions. The original navigation and quick entry are unchanged.

Current personal/family workspace, current month only: at least a 7-day span and two recorded dates, a confirmed opening when required, and today's reconciled actual balance are prerequisites. A negative recorded operating cashflow or recorded overdue obligation gives storm. Higher stages additionally require a current essential-expense/reserve plan, explicit actual savings confirmation, known debt dates and conservative coverage. Borrowed funds do not count as earnings. Reserve and goals are user-reported. Insufficient evidence is neutral, not a financial grade.

The five-stage demonstration is separate from real accounts. It never modifies the ledger. The signed user can explicitly request one sample GIF per stage per day. Real notifications are opt-in, per workspace; the first confirmed stage establishes a baseline, monthly rollover resets it, and subsequent confirmed changes are claimed atomically before Telegram delivery, without retry when delivery is uncertain. Archived accounts are excluded; deletion removes both new tables' records.

QA: run `node --test tests/*.test.cjs me-notes-bot/*.test.cjs me-notes-bot/tests/*.test.cjs` from repository root. Use a test account and synthetic ledger; open financial ship, tap/drag water, tap objects, preview five stages, send one sample explicitly, verify returning from demo preserves actual state. Verify opt-in and opt-out. Do not simulate real money or send user messages without permission. Actual Telegram delivery and Android interaction need a live owner test.

Rollback: revert this release through the normal deployment workflow; the two additive tables may remain inert, preserving preferences and never affecting transactions.
