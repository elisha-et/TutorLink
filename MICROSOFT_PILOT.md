# Howard Microsoft sign-in pilot

**Off by default. No production rollout.** This experiment signs invited owners into an existing confirmed TutorLink account. It does not create an account, select roles or certify enrollment. The login button stays hidden unless the preview, API, provider and database checks agree. A successful settings check alone cannot verify credentials, tenant consent or claims.

## What exists today

- Email signup records a name and the student's or tutor's own role choices. The email callback supports a token hash and the existing Supabase session flow. On first confirmed sign-in the app creates a missing owner profile without replacing an existing one. Role changes stay in the existing profile flow. Password recovery uses a separate callback. Review builds disable signup, password changes and resets.
- FastAPI validates the bearer session through Supabase Auth and requires a confirmed Bison address. Profile policies combine authenticated ownership and campus membership. Database email checks and these policies do not independently prove Microsoft identity or enrollment. The review database also restricts Auth account creation and changes. Keep this restriction even when the public Auth settings permit signup.
- Supabase can automatically link identities with matching emails. A frontend check after login is too late. The separate SQL guard must be in place **before** enabling Azure. It checks the Auth provider identity inside the linking transaction, not user-editable metadata. It requires an existing confirmed account and profile, a preapproved unique owner and tenant object ID, matching address, verified domain, member status, issuer, tenant and stable provider subject. Only administrators can enroll pairs. The RPC returns a boolean to the service role. Supabase Auth handles ID token signature, expiry and client audience verification.
- The browser uses a per-tab PKCE verifier, a ten-minute return window and the existing restricted destination helper. Supabase manages OAuth state. FastAPI exchanges the single-use code, verifies the account and binding, and returns only a normal Supabase session. Do not log callback queries, request bodies, credentials or tokens. No Graph access is requested. Missing or unexpected claims fail closed.

## Required configuration, only after approval

1. Confirm with Howard IT who can register a **single-tenant Web** app and whether student pilot users need administrator consent or assignment. An existing approved registration dedicated to staging is sufficient. App registration and consent are different decisions. Basic delegated OpenID scopes usually allow user consent, but tenant policy, application assignment and publisher restrictions can require an administrator. Public metadata does not disclose those policies. Do not request tenant-wide consent or change tenant policy as a workaround.
2. Both [howard.edu](https://login.microsoftonline.com/howard.edu/v2.0/.well-known/openid-configuration) and [bison.howard.edu](https://login.microsoftonline.com/bison.howard.edu/v2.0/.well-known/openid-configuration) returned tenant `02ac0c07-b75f-46bf-9b13-3630ba94bb69`. Confirm the ID with IT. Use organizational accounts in this directory only. Set the sole Entra **Web redirect URI** to `https://cvxwhrsmvsyowyyhpppf.supabase.co/auth/v1/callback`. Keep implicit grants and public-client flows off.
3. Use only `openid profile email`. Supabase adds openid. Remove unnecessary defaults including User.Read. No offline_access, directory, mail, files, calendar or application permissions. In Token configuration request optional **ID token** claims `email`, `acct` and `xms_edov`. Keep unverified email domains disallowed. Confirm that the actual token supplies a Howard member (`acct=0`), positive domain verification, email, tenant ID and object ID. Never derive the object ID from a username.
4. Provide a dedicated IT-approved synthetic member identity with a verified Bison mailbox and matching synthetic TutorLink account. No real student records. With Azure **off**, test `supabase/pilot_microsoft.sql` in the isolated review database only after separate approval for the Auth-schema trigger. This is intentionally outside automatic migrations. Confirm Auth trigger compatibility and backup/recovery procedures first. Preserve fixed review account rules. Enroll only an independently verified owner UUID, Microsoft object UUID and lowercased confirmed address in the private table with the account owner's permission. Do not put mappings into Git or chat. If no authorized test pair exists, stop.
5. In review Supabase Auth add this exact return URL to the redirect allowlist, preserving password callbacks. Avoid wildcard return URLs. Confirm the stable Git branch alias is still active and the tester has preview access.

   `https://tutorlink-git-pilot-howard-microsoft-elishas-projects-de781e8d.vercel.app/auth/microsoft/return`

6. In **review** Supabase Auth's Azure provider enter the application client ID and the secret **value** directly using the secure dashboard. Keep the secret out of Git, chat, Vercel and Render. Record its expiry for rotation. Pin Azure Tenant URL to `https://login.microsoftonline.com/02ac0c07-b75f-46bf-9b13-3630ba94bb69`. Check the actual hosted Auth release retains the signed ID token fields in identity data. Do not relax guards to fix a missing field.
7. Deploy the reviewed API to the isolated Render service. Keep `REVIEW_MODE=true`, set `SUPABASE_PUBLISHABLE_KEY` to the review public key and opt in with `MICROSOFT_PILOT=true`. Use the existing staging URLs and branch-specific preview variables. Set `VITE_MICROSOFT_PILOT=true` on this branch's preview only, keeping `VITE_REVIEW_MODE=true`. Enable Azure only after all guards are installed. Production stays unchanged.
8. Start at the pinned branch alias. Try a protected request URL, cancel and retry, then verify the same owner, roles, courses and request destination. Test an unapproved identity and an account mismatch in isolation. Check no new account or unauthorized link was created. Confirm email/password still works. Require a separate design and approval for any expansion, including new-user onboarding.

## Stop and recovery

Disable the Azure provider first, then both flags. Hiding the button alone does not disable Supabase's authorize endpoint. Revoke affected pilot sessions using approved Auth controls and account for already issued JWT lifetimes. Remove the exact return URL and rotate or revoke the application credential. Keep the identity guard until any links are reviewed. Do not delete users, profiles or password identities. Do not assume removing an enrollment revokes an active session.

## Synthetic checks

From the repository root with the existing test dependencies, run `node tests/microsoft.cjs` with PGlite available, and run `tests/test_microsoft.py` alongside the API tests using the synthetic environment from the Phase 1 workflow. Run the normal browser suite with pilot flags absent. To exercise the intercepted OAuth path, use the following separate disposable build. All requests are intercepted by Playwright, including the authorize endpoint. Never deploy this build.

```sh
(cd web && VITE_MICROSOFT_PILOT=true VITE_REVIEW_MODE=true \
 VITE_SUPABASE_URL=https://cvxwhrsmvsyowyyhpppf.supabase.co VITE_SUPABASE_ANON_KEY=synthetic \
 VITE_API_URL=https://tutorlink-review-yyhpppf.onrender.com npm run build)
CHROMIUM=/path/to/chromium python3 tests/microsoft_browser.py
```

## References

[Supabase Azure provider](https://supabase.com/docs/guides/auth/social-sign-in/auth-azure) · [Identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking) · [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow) · [Provider claim mapping](https://github.com/supabase/auth/blob/master/internal/api/provider/oidc.go) · [Microsoft app registration](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app) · [Redirect URIs](https://learn.microsoft.com/en-us/entra/identity-platform/reply-url) · [Consent](https://learn.microsoft.com/en-us/entra/identity-platform/permissions-consent-overview) · [ID token claims](https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference) · [Optional claims](https://learn.microsoft.com/en-us/entra/identity-platform/optional-claims-reference)
