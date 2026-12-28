# Phase 3 · tutor-approved sessions

## Booking rules

Tutors edit recurring Eastern hours in Availability. Each day supports multiple ranges on a half-hour grid. Adjacent ranges merge. An exception replaces that day's hours entirely. An empty exception blocks the date. Tutors may enter up to 90 exceptions in the next year. The API drops past exceptions from the editable schedule. It uses an expected revision to prevent stale tabs overwriting other edits.

Students can filter by course, date, start time and length. Only open starts are returned. A requested session lasts 30 or 60 minutes and must fit a single open period from today through 60 days ahead. The calendar uses America/New_York. Weekly hours follow local wall time. Absolute timestamps and calendar files use UTC instants. The generator omits missing and repeated starts and sessions that would jump across a clock change.

A new request needs a valid time. Pending requests never reserve capacity. The tutor can confirm or decline. Either participant can propose an alternative or cancel. Approval by the other participant confirms the proposed slot. A tutor's proposal is their approval of that specific alternative. A proposal can be withdrawn by its author or declined by the other side. Only one proposal may be open. A previous confirmation stays reserved until approval or cancellation. Changes to weekly hours never move a confirmed session. If a time becomes unavailable, a pending request must be declined, changed or cancelled. Pending requests expire at the original start, including outstanding proposals. Ended and expired entries are grouped as history without rewriting historical statuses.

The API derives the participant from the authenticated session. A single database transaction serializes session changes, locks participants in a stable order, checks availability again and reserves each half hour for both people. The uniqueness constraint also covers people who switch roles. Revisions reject stale actions. Legacy requests keep their original contact and status workflow, including free-text preferences. New scheduled entries only accept the session actions. Timed student photos stop being available on cancellation, decline, expiry or session end.

Calendar downloads are for confirmed sessions only. An updated download retains the event UID and advances the sequence. Imported calendars may require manual replacement or deletion. No calendar sync, meeting links, email or SMS are generated. Refresh My requests to see the other person's latest response.

## Review and verification

Use synthetic accounts on an isolated deployment. Set split weekly hours, block one date and give another different hours. Filter MATH 156 by an available day, select a time, then switch to the tutor account. Verify that a pending session has no calendar download. Confirm, import the downloaded file, propose another time, reject and repeat in the opposite direction. Confirm the original time stays reserved until approval. Cancel and check that the slot reopens. Try accepting overlapping requests in two tabs. Only one can succeed. Check an existing untimed request separately.

Run the API tests, PGlite rehearsal and local Chromium checks as described in PHASE1.md. The database test includes preexisting records, competing requests, stale revisions, exceptions, atomic rescheduling, cancellation and both clock changes. Use the existing test dependencies. Do not run fixtures against live data.

## Release after separate approval

1. Compare the reviewed tree to main. Confirm the shared photo migration is present. Check that booking objects have not already been installed. Keep the isolated review server, credentials, demo accounts and review-only grants out of production.
2. Apply supabase/migrations/20261228162810_scheduling.sql once with migration tracking. Existing rows retain null booking data. No free-text availability, preferred times or prior acceptances are converted. Check row security, browser role denials, service permissions, request photo scope and API schema reload. Do not copy any review grants.
3. Release the corresponding API before allowing the new frontend to submit requests. Coordinate host auto-deploys. Previous tabs may need to reload, since the API now requires a slot for new requests. Until tutors publish hours, students will see no openings. Existing conversations remain usable.
4. Verify matching builds, isolated configuration, public catalog and anonymous access denials. Use synthetic staging for any write tests.

## Recovery

Before any timed writes, reverting the application while leaving the additive migration installed preserves legacy behavior. Once timed requests exist, keep the scheduling API and migration in place. Pause new submissions and changes if needed, preserve read access where safe and fix forward. An old interface cannot display reservations or proposals correctly. Never clear reservations, drop booking fields, remove the status guard or widen grants as a rollback. Recheck both participant calendars before reopening writes.
