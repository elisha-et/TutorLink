# Course evidence pilot

A badge means TutorLink matched a self-uploaded record to a specific offered Howard course with a final B or higher. No official university validation, identity guarantee or transcript authentication. Public badges imply the minimum grade. Courses without badges can still be offered. No blanket, historical, transfer or equivalency inference.

## Review on staging

Use a demo account in tutor mode. Open Profile, then Course verification. Download one of the fictional samples and choose that same file. Confirm processing and select Check transcript. Staging accepts only the matching generated files. Document uploads always run locally on staging.

- Academic periods uses fictional paginated tables. Check the B cutoff, the in-progress exclusion and private results. A sample is tied to the demo tutor through the server-generated file allowlist. It cannot be used as real evidence.
- Mixed grades includes MATH 156 at B, PHYS 013 at A and CHEM 003 at B+. MATH 157 and CHEM 004 at B− do not qualify.
- Save badge choices for an offered course. Inspect the public listing in a signed-out window and try the search filter. Clear the selection to hide a badge.
- Different owner, Unreadable and Unmatched courses should explain why no update was made.
- Updated grades makes MATH 157 and CHEM 004 eligible and removes MATH 156. PHYS 013 is omitted and keeps its prior decision. Rerun Mixed grades to change back. New eligibility is private until selected.

## Optional review-only Luna diagnostic

Only the isolated review service registers this route. Add a dedicated restricted staging OPENAI_API_KEY with permission to create Responses and access gpt-6-luna. Keep ENABLE_LUNA_CHECK off. Wait for the review deployment to finish. Sign in as the original Avery tutor demo and open My profile, Course verification, GPT-6 Luna test. Explicitly send the fictional rows. No PDF is needed. The test rejects custom input and uses the normal structured call and B threshold. Success returns the model and token counts only. It cannot publish a badge. Three attempts total across the preview, one per minute, enforced by a staging-only database reservation. No automatic retries. Removing the key disables calls. Never copy the diagnostic grant or test key into production.

## Boundaries

Only text PDFs up to 3 MiB and 12 pages. The simple layout requires a Howard University line, transcript heading, a labelled full name and the confirmed account email on every page. The paginated academic-period layout recognizes identity fields on the cover page, ordered page numbers, complete course tables, credits, final letter grades, consistent quality points and an end marker. Only complete unambiguous rows are considered. Repeat flags, transfer sections, in-progress courses and conflicts never create badges. No student identifier or birth date is saved or sent to the provider. A name and ID printed on a file do not establish account ownership. Real records without a matching confirmed email remain ineligible pending independent binding. Only the isolated, byte-allowlisted fictional samples can exercise this no-email case. The current parser requires full catalog titles and one unambiguous final letter grade per course. Some genuine exports will be rejected, including image logos, scans and mixed transfer sections. Duplicate or unclear rows leave prior decisions unchanged. A matching name and mailbox cannot detect fabricated or edited records. Before any real rollout, validate against consented, redacted format examples and decide whether stronger proof is needed.

No storage upload, OCR, legacy file access or raw grade persistence. Restricted evidence holds identity binding, eligibility per code, method, policy, date, publication, revision and rate-window bookkeeping. The API accepts raw bytes without multipart spooling. A bounded, short-lived PDF reader runs with a cleared environment, time and memory limits. This is not OS sandboxing. Review PDF dependency licensing, isolation and host request logging before rollout. No document contents or decisions in application logs. Old file endpoints are retired. No historical storage or decision records are deleted.

Standard grade-first rows run locally. Optional credit-first rows require explicit consent, an enabled provider and exact agreement with deterministic extraction. Only bounded catalog codes, credits and grade tokens go to gpt-6-luna on the Responses API with store false. One request per check, at most 16 rows, 640 output tokens, no retries or alternative models. No automatic fallback to a more expensive model. OpenAI may retain abuse monitoring logs for up to 30 days or longer in exceptional legal or safety circumstances. See https://developers.openai.com/api/docs/guides/your-data. No live model credentials are needed for this pilot. Keep provider calls disabled until separately tested, budgeted and approved.

## Meeting links

Tutors can optionally paste a Google Meet or Zoom HTTPS meeting URL. It is stored in the existing scheduling_link field. There is no new database column. Existing supported links keep working. Older unsupported booking URLs stay saved until the tutor changes them and are hidden from meeting actions. Both participants access the link through View contact after acceptance. Booking times and calendar files remain independent of the URL. No meeting is generated automatically.

## Release only after separate approval

1. Rehearse tests/db.cjs with PGlite and the pytest suite against synthetic inputs. Test both roles on the preview. Verify existing review, photo, calendar, notification and catalog migrations.
2. Apply only 20270101000000_course_evidence.sql once. It adds the restricted table and API function and changes the catalog projection. Confirm RLS, no browser access and service-role RPC only. Never copy staging grants, accounts, review entrypoint or variables.
3. Deploy main API then frontend with ENABLE_COURSE_EVIDENCE and ENABLE_LUNA_CHECK absent. Transcript checks are disabled by default. Confirm signed-out denial and catalog health. Any real enablement requires the above privacy and format checks, explicit approval, and a separate provider review for AI.
4. Roll back by disabling checks, retaining the restricted schema and fixing forward. The earlier API can still read the catalog view. Keep all legacy processing switches off. If badge integrity is in doubt, suppress verified_codes in the projection until resolved. Never restore broad access or replay historical records.
