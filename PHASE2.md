# Phase 2 review

TutorLink opens in light mode and remembers the visitor's choice on the current browser. The landing page opens the directory with the selected course. Dashboards order requests by the next action for each role. The catalog, course verification rules and paused transcript workflow stay in place.

## Optional photos

Choosing a file opens a local crop editor. The square preview stays on this device until save. Both profiles show the same image to its owner. Each new crop starts private and lists who will see it before save. Sharing on a public tutor listing and sharing with tutors on active requests are independent choices. The student audience covers all pending and accepted requests, including those already open. Removing the photo revokes future reads. Previously viewed copies cannot be recalled.

The browser prepares a square JPEG up to 1024px. The API independently validates its input and re-encodes a still JPG or PNG as a square 320px JPEG without the original metadata. Only thumbnails are stored. Private saves use a restricted table. Sharing places the same thumbnail in each selected audience row atomically. The server checks the revision when saving, so stale tabs must reload. Existing distinct photos remain visible to their original audiences until the owner makes an explicit choice. This keeps replacement atomic and avoids issuing reusable storage links. The database limits each thumbnail to 128 KiB encoded. Monitor database usage before scaling. Clients use the API for all photo access.

## Review checks

- Run the API tests in tests/test_api.py and the disposable Postgres rehearsal in tests/db.cjs with the Phase 1 test dependencies.
- Build web with synthetic local settings and run tests/browser.py with Chromium. Check theme persistence, catalog scrolling, login return, recovery and touch selection.
- On isolated staging only, try both profiles with generated images. Check cancel, publish, replace and remove. Check pending, accepted and closed requests from separate sessions, including contact and photo visibility.

## Release after separate approval

1. Review the exact diff and confirm the target and existing Phase 1 schema. The baseline photo migration is 20261227200000_profile_photos.sql. For the shared photo update, apply only 20261228060000_shared_profile_photo.sql once on that baseline. Keep staging-specific roles and fixtures out of production.
2. Confirm the private table, owner view and update function are inaccessible to browser roles. Deploy the API before the web build. Older tabs must reload before editing. Keep review settings isolated. Check the public directory, initials fallback, course search and both themes.
3. If needed, pause editing, keep restricted storage and grants intact and roll forward. Do not enable legacy photo writes alongside the shared editor. Never publish stored images to recover a failed rollout.
