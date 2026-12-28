# Phase 2 review

TutorLink opens in light mode and remembers the visitor's choice on the current browser. The landing page opens the directory with the selected course. Dashboards order requests by the next action for each role. The catalog, course verification rules and paused transcript workflow stay in place.

## Optional photos

Choosing a file shows a local preview. Publishing a tutor photo or sharing a student photo takes a separate action for each role. The student audience covers all pending and accepted requests, including those already open. Removing the photo revokes future reads. Previously viewed copies cannot be recalled.

The API re-encodes a still JPG or PNG as a square 320px JPEG without the original metadata. It stores just the thumbnail in a restricted Supabase table. This keeps replacement atomic and avoids issuing reusable storage links. The database limits each thumbnail to 128 KiB encoded. Monitor database usage before scaling. Clients use the API for all photo access.

## Review checks

- Run the API tests in tests/test_api.py and the disposable Postgres rehearsal in tests/db.cjs with the Phase 1 test dependencies.
- Build web with synthetic local settings and run tests/browser.py with Chromium. Check theme persistence, catalog scrolling, login return, recovery and touch selection.
- On isolated staging only, try both profiles with generated images. Check cancel, publish, replace and remove. Check pending, accepted and closed requests from separate sessions, including contact and photo visibility.

## Release after separate approval

1. Review the exact diff and confirm the target and existing Phase 1 schema. Apply only 20261227200000_profile_photos.sql, once. Keep staging-specific roles and fixtures out of production.
2. Check table and view permissions before rolling out the API and web builds. Keep review settings isolated. Check the public directory, initials fallback, course search and both themes.
3. If needed, revert the web and API builds to Phase 1. Leave the restricted table and permissions in place. Never publish stored images to recover a failed rollout.
