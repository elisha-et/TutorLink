# Session calendar and photo visibility

The dashboard uses the same participant-scoped request list as My requests. A marker represents a timed acceptance on its Eastern start date. A proposed change leaves the confirmed time intact. Expand the day’s entries for session actions. Arrow keys change days, Home and End jump to the month edges, and Page Up and Page Down change months. Past timed acceptances are included. Legacy untimed requests stay in My requests.

Student sharing applies only to tutors on active requests. Tutor visibility can be public, limited to the requesting student on active requests, or private. Each editor changes only its own audience. Replacing a shared image warns about existing sharing and retains the other role’s setting. Deleting removes both copies. Existing distinct images remain separate until replacement. Contact access and course verification are unchanged.

## Deployment and recovery

1. Rehearse the migrations with the disposable database test. Confirm the two earlier restricted photo views still filter on the exact original audience keys, the booking migration is present and the original sender and owner policies remain in force.
2. Apply the role photo visibility migration before deploying this API. It leaves existing rows unchanged. The service-only new views use the original photo table. The previous RPC loses execute access, so photo edits on older clients may briefly fail. Direct clients never need database photo grants.
3. Deploy the matching API, then the frontend. Verify directory reads, active requests, both calendar roles and revocation with synthetic accounts on the review service only. Reload older tabs before editing photos.
4. Keep the restricted views and new write path on rollback. Once restricted or hidden images exist, never reinstate the old writer or remap them to public photos. If necessary pause photo edits and fix forward. Existing copies already downloaded by viewers cannot be recalled.
