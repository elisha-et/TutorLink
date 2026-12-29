# In-app notifications

The signed-in bell shows the newest 100 active alerts from the last 90 days across the account's current roles. Each role label describes the recipient's part in that request. Opening a notification marks it read and switches the active profile if needed. Clear all dismisses only the displayed IDs. Older alerts may then appear. Neither operation changes a request.

The app checks when opened, on focus and roughly once a minute while visible. The database schedules future 24-hour and 1-hour thresholds for both participants in the confirmation transaction. A threshold already passed when booking is skipped. The first reminder expires at the second threshold and the last one at session start. Reading later can miss expired reminders. A proposal preserves the confirmed time until approval. Cancellation or approval removes obsolete reminders. There is no background device delivery, email, SMS or external service.

## Deployment order

1. Rehearse migrations in order with `node tests/db.cjs` and PGlite available. Run the FastAPI suite and the intercepted browser suite against a synthetic build.
2. Apply the inbox migration once before shipping code. The transaction aborts on an incompatible booking function. It schedules upcoming reminders for existing bookings without rewriting them or replaying historical events. Verify row security, revoked client grants and the API role's RPC access. Restricted review environments separately grant only RPC execution to their backend role.
3. Deploy API before web. Verify signed-out denial, both role paths, dismissal and a competing new alert using isolated accounts. The migration is compatible with the prior app. Roll back web then API if necessary and retain restricted tables and grants. If a trigger causes booking failures, disable only queue_request_alert in a controlled maintenance window and reconcile missed alerts before resuming.
4. Expired rows stay hidden. Inbox reads prune that account's rows older than 90 days. Dormant accounts are pruned on next use. No periodic worker is required.
