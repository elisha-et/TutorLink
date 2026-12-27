# Phase 1 course catalog

The [Office of Undergraduate Studies](https://ous.howard.edu/general-education/catalogs) lists [2025–26](https://ous.howard.edu/media/2301) as its latest public undergraduate edition at import. This snapshot covers 2,549 codes and 158 department prefixes. It includes 49 MATH, 34 CHEM, 41 PHYS, 63 BIOL, 49 CSCI, 45 ECON and 6 ENGW entries. Prefixes identify catalog groupings. Courses can include labs, exchanges, independent study and special topics. Availability by semester and full registration eligibility are outside the catalog.

## Refresh and review

Run `python3 tests/import_catalog.py` at the repo root with Poppler's pdftotext installed. A local copy of the same PDF can be passed as the first argument. The importer checks its SHA-256 and extracts only three-digit code headings and titles. It prefers unambiguous course-section headings over degree-plan listings and validates explicit gateway choices against the original text. Conflicting titles without a reliable choice, suffix codes and wrapped headings can be omitted. Original abbreviations and some source typos remain. The generated API file is the shared autocomplete and matching seed. Update the edition, digest, reviewed titles and count assertions together on refresh. Review removed codes before updating existing listings.

Check gateway sequences against [Math](https://mathematics.howard.edu/academics/mathematics-courses), [Chemistry](https://chemistry.howard.edu/academics/courses), [Physics](https://physics.howard.edu/index.php/undergraduate/undergraduate-courses) and [Computer Science](https://cea.howard.edu/cs-course-descriptions). The PDF's numbered Gen Chemistry I and II distinguish CHEM 003 and 004 even where the department uses a shared title. Search aliases are editorial shortcuts. They never establish equivalence or verification.

## Review checks

- Run `PYTHONPATH=api python -m pytest tests/test_api.py` with API dependencies and pytest. Run `node tests/db.cjs` with @electric-sql/pglite available. Use a disposable test environment.
- In web, install locked dependencies and run `VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=synthetic VITE_API_URL=http://127.0.0.1:8000 npm run build`. Run `python tests/browser.py` at the root with Playwright Chromium. The browser fixtures intercept all requests.
- Try calc, calc 2, orgo and PHYS-013. Select a suggestion for a single exact course. Check the course filter, tutor profile and request after login. A tutor can add and remove catalog entries. Earlier listings remain separate until replaced. Old requests retain their original labels.

## Deployment dependency

A separate release review is required. Apply only the additive course migration on top of the existing Phase 0 schema before upgrading the API, then the client. Existing requests, legacy listings and historical evidence stay in place. A missing selection differs from an explicit empty list. Decisions belong to a tutor and code and stay independent of profile edits. Only selected catalog codes with a current server decision can display a badge. Revoke a decision to withdraw it. There is no automatic transcript import or public approval endpoint. Leave analysis paused. For a rollback, preserve the additive schema and use the compatible Phase 0 clients pending a forward fix.
