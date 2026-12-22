# Original dashboard migration — staged, not public
The main site remains the protected Pages entry. This folder builds the actual original HTML, CSS, language bundle and role navigation from antigravity-programming-ai without copying legacy data.js, local-auth API, Express server, demo selector, or AI provider code. It does not replace the original design. The artifact is intentionally not included in the public docs/ deployment.

`node dashboard-migration/build.mjs` generates the isolated layout in dashboard-migration/.build (not committed). `node --test dashboard-migration/read-api.test.mjs supabase/tests/tcms_gateway.test.mjs` tests the broker and gateway. The browser smoke uses synthetic responses intercepted locally and is wired into the dedicated validation-only workflow. It requires Playwright Chromium, does not sign into production or publish the artifact.

## Implemented backend
- 38 private original record collections in dashboard_records, explicit local dashboard_role_assignments for 12 legacy roles, verified imports only, default quarantine. No data imported; authentic records need an authorized source and reconciliation before marking verified.
- dashboard.snapshot through existing trusted TCMS gateway: point, identity, role, unit and private collection scoping; missing assignment/lock/revocation fail closed; role switching only for protected verified owners. No raw direct table grants, no browser-side credentials.
- dashboard.record.submit/review: field reports and 11 operations forms with typed validation, server-assigned author/unit/status/scope, idempotency, version checks, self-review denial and audit. Database tests are rolled-back transactions. These operations are deployed on the backend; the original client write buttons remain deliberately disabled until the Portal broker and interactive tests are updated.
- Existing plot/crop persistence remains unchanged. Original role switch and data adapter derive permissions from the server response; no local staff login.

## Release gates
1. Confirm verified record-level field mappings and migrate an authorized real data export. No demonstration records are treated as operational facts.
2. Complete interactive browser QA on the preserved six shells and all 12 roles, responsive layout, three languages, public asset sanitization, context-specific escaping and accessibility. The staged adapter uses legacy HTML rendering, so do not publish without a further XSS and data-export review.
3. Integrate field/ops submit/review and plot editing into original UI, owner administration and explicit role assignment; connect remaining finance, warehouse, HR, production, weather/climate, offline synchronization, private file storage and AI operations. The staged view currently defaults to read-only rather than simulating those features.
4. Portal maintainer must update the cross-window broker to allow scoped dashboard.snapshot (only optional role), and later the narrow write operations. All requests must remain bound to central session, source window, expected origins and request IDs. No change is made to central Portal in this phase. 
5. Bind verified module owner identity, run end-to-end authenticated tests before publishing the original dashboard artifact. Existing live Pages URL, Git history and backup remain unchanged.
