# Course evidence pilot

A badge means TutorLink matched a self-uploaded record to a specific offered Howard course with a final B or higher. No official university validation, identity guarantee or transcript authentication. Public badges imply the minimum grade. Courses without badges can still be offered. No blanket, historical, transfer or equivalency inference.

## Review on staging

Use a demo account in tutor mode. Open Profile, then Course verification. Download one of the fictional samples and choose that same file. Confirm processing and select Check transcript. Staging accepts only the matching generated files. Only the Luna sample can send two fictional rows to the provider. All other uploads run locally.

- Academic periods uses fictional paginated tables. Check the B cutoff, the in-progress exclusion and private results. A sample is tied to the demo tutor through the server-generated file allowlist. It cannot be used as real evidence.
- Mixed grades includes MATH 156 at B, PHYS 013 at A and CHEM 003 at B+. MATH 157 and CHEM 004 at B− do not qualify.
- Save badge choices for an offered course. Inspect the public listing in a signed-out window and try the search filter. Clear the selection to hide a badge.
- Different owner, Unreadable and Unmatched courses should explain why no update was made.
- Updated grades makes MATH 157 and CHEM 004 eligible and removes MATH 156. PHYS 013 is omitted and keeps its prior decision. Rerun Mixed grades to change back. New eligibility is private until selected.

## Staging-only Luna upload test

In the original tutor demo account, expand Preview only and pick the Luna sample. Save its PDF and select it in the ordinary upload control. Give separate processing and AI consent. Check transcript runs the same local parser and course rules, with one constrained Responses API call for the two credit-first rows. Check the token counts in the sample panel. A mismatched answer or provider failure stops the entire update. Badges require separate publication. This is a consistency check on locally extracted rows, not independent authentication.

The review server compares the bytes to its generated sample and checks the exact permitted course and grade pairs before requesting a reservation. No file, name, address, identifiers, free text or other coursework goes to the provider. The isolated review database permits three total upload calls with a minute between attempts, independently of the old standalone diagnostic. Neither the staging reservation nor the staging API key belongs in production.

## Boundaries

Only text PDFs up to 3 MiB and 12 pages. The simple layout needs Howard University and a transcript heading. The academic-period layout needs the first-page identity block, ordered page numbers, course tables, credits, consistent quality points and an end marker. Ambiguous, in-progress, repeated, transfer and unsupported rows cannot earn a badge. Scans, images, abbreviations and unfamiliar layouts may fail.

The API and database require a confirmed campus email on the account. No printed email is required. If present it must match. Compare full name components in order with normalized Unicode, apostrophes, case and spacing. Reject initials-only, incomplete, conflicting or unclear names. The profile name is editable. A name change invalidates checks, unpublishes badges and requires rechecking even if changed back. Email or identity mismatches hide badges. This is self-attestation. Matching names can belong to different people and edited documents or names can mislead the system. No university endorsement or official ownership check is implied. Before release evaluate this residual risk and test additional representative, authorized layouts.

No storage upload, OCR, legacy file access or raw grade persistence. Restricted evidence holds identity binding, eligibility per code, method, policy, date, publication, revision and rate-window bookkeeping. The API accepts raw bytes without multipart spooling. A bounded, short-lived PDF reader runs with a cleared environment, time and memory limits. This is not OS sandboxing. Review PDF dependency licensing, isolation and host request logging before rollout. No document contents or decisions in application logs. Old file endpoints are retired. No historical storage or decision records are deleted.

Standard grade-first rows run locally. Optional credit-first rows require explicit consent, an enabled provider and exact agreement with deterministic extraction. Only bounded catalog codes and grade tokens go to gpt-6-luna on the Responses API with store false. One request per check, at most 16 rows, 640 output tokens, no retries or alternative models. No automatic fallback to a more expensive model. OpenAI may retain abuse monitoring logs for up to 30 days or longer in exceptional legal or safety circumstances. See https://developers.openai.com/api/docs/guides/your-data. No live model credentials are needed for this pilot. Keep provider calls disabled in production until separately tested, budgeted and approved.

## Meeting links

Tutors provide a Google Meet or Zoom HTTPS meeting URL. It is stored in the existing scheduling_link field. There is no new database column. Existing supported links keep working. Older unsupported booking URLs stay saved until the tutor changes them and are hidden from meeting actions. Both participants access the link through View contact after acceptance. Booking times and calendar files remain independent of the URL. No meeting is generated automatically.

## Release only after separate approval

1. Rehearse tests/db.cjs with PGlite and the pytest suite against synthetic inputs. Test both roles on the preview. Verify existing review, photo, calendar, notification and catalog migrations.
2. Apply 20270101000000_course_evidence.sql then 20270101000001_invalidate_changed_name.sql once each. The second migration invalidates badges on profile renames. The first adds the restricted table and API function and changes the catalog projection. Confirm RLS, no browser access and service-role RPC only. Never copy staging grants, accounts, review entrypoint or variables.
3. Deploy main API then frontend with ENABLE_COURSE_EVIDENCE and ENABLE_LUNA_CHECK absent. Transcript checks are disabled by default. Confirm signed-out denial and catalog health. Any real enablement requires the above privacy and format checks, explicit approval, and a separate provider review for AI.
4. Roll back by disabling checks, retaining the restricted schema and fixing forward. The earlier API can still read the catalog view. Keep all legacy processing switches off. If badge integrity is in doubt, suppress verified_codes in the projection until resolved. Never restore broad access or replay historical records.

### Meeting link requirement

A valid Meet or Zoom HTTPS join URL is required for a listing to appear and for all new requests. Profile creation and unrelated edits can still be saved without one. Existing courses and bookings are preserved. Add a link to restore visibility. The server checks readiness by filtering on the private column and returning only matching IDs. It checks again on confirmation or acceptance of a pending time proposal for requests created from December 31, 2026 at 08:00 UTC. Earlier pending requests, including those during the rollout window, keep the previous acceptance path. Already confirmed sessions can still be rescheduled, and older untimed requests retain their own workflow. Tutors supply the URL. The service validates its format and cannot guarantee that a meeting exists.
