# Phase 4 • Attendance and course ratings

## Rules

- Bookings keep their existing status, single course and times. A confirmed session remains on the calendar. Attendance becomes available after the scheduled end, based on database time. Historical timed bookings can be confirmed. Earlier untimed conversations keep the existing workflow.
- Each participant submits one answer per round. A first disagreement offers each person one final independent answer. Missing answers wait indefinitely. A second disagreement closes privately as Unresolved. Neither person can submit again or rate the session. Only the participant's own last answer is shown. There is no automatic resolution, timeout, blame assignment or admin intervention.
- Both yes answers count one completed session. Both no answers close as missed. Missing or disputed answers contribute nothing.
- A student can submit one optional integer rating from one to five for a mutually completed, course-coded session. Legacy listings without a canonical code never gain a course rating. No comments or individual reviewer identity appear publicly. A single review can be inferred from a small aggregate.
- Overall ratings average individual reviews, including previously offered courses. Course summaries appear on offered courses only. The optional sort compares rated tutors on the same course, or overall in the directory, keeping unrated tutors in their original positions. No reviews is distinct from a rating of zero.
- The in-app bell schedules one attendance prompt per participant at the end, one reminder on first disagreement and one optional student review prompt. Timed prompts for future bookings are scheduled during migration. There is no retrospective alert burst. A second disagreement clears the remaining prompts and keeps the booking in private history. No email, SMS or push.

## Verification and release

1. Run `node tests/db.cjs` with PGlite available, the pytest API suite and `tests/browser.py` against a synthetic Vite build. Check the two participant roles in isolated staging.
2. The original staging preview allowed additional rounds. Its staging-only upgrade preserves old answers and already agreed results. Still-open sessions beyond the retry limit are permanently unresolved. Production has no earlier Phase 4 tables and uses the single reviewed migration only.
3. After approval, verify the reviewed SHA and previous notification migration. Apply the session outcomes migration once in a transaction. It extends the existing allowed notification kinds, adds the restricted table, RPCs and scheduling trigger, and leaves bookings untouched. Ensure client roles have no table or RPC access, RLS is enabled, and only the backend can call the three API functions. Never copy demo fixtures or staging grants.
4. Deploy the API then web from the reviewed tree. The old API can still process bookings. Check signed-out denial, the catalog and rating summaries. Keep transcript uploads, external notification delivery and SSO disabled.
5. If necessary, hold the frontend and roll back web then API. Keep outcomes and permissions intact. A legacy web client may show an unknown notification title until refreshed. If the new scheduling trigger itself blocks writes, pause only that trigger under maintenance and reconcile missed prompts before restoring it. Never delete answers or widen grants to recover.
