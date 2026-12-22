# TCMS3 farm backend integration (staged)

The preserved FARM_SYSTEM frontend is not yet authorized for a production Pages build. The new Supabase backend is separate from TCMS central authentication and from the retired Render database. No legacy farm/employee data has been imported.

## Deployment
- Apply the migrations in version order to the dedicated TCMS3 farm project.
- Deploy `tcms-farm` with platform JWT verification disabled **only because the function verifies every protected request through the central Portal context endpoint**. Never call the database RPC from browsers.
- Set `TCMS_PORTAL_ORIGIN`, `TCMS_PORTAL_CONTEXT_URL`, and `TCMS_PORTAL_ISSUER` in Edge secrets after the central Portal contract is finalized. No example or real tokens belong in Git. Without configuration the gateway denies protected requests.
- The central context verifier must validate the bearer token on every operation and return the verified issuer, stable userId (UUID), active, passwordChangeRequired, and globalLocked. Its denial contract and exact origin must be confirmed with TCMS before activation.
- Bind the module owner's verified central issuer and UUID out of band through an authorized database administrator. Do not assume an email, browser flag or claimed user ID grants access. The owner can open the farm Pages URL directly and complete central sign-in; ordinary users launch from TCMS Portal. The direct-entry handoff still needs Portal integration.

## Implemented
Access status, access requests and scoped review/decision, production point lookup, plot read/create/update, crop data attached to plots, server-calculated geographic area, optimistic versioning, audit, and idempotent plot creation. Private tables have row-level security and no direct browser grants. The RPC is service-role-only; the Edge function is its trusted caller.

## Tests
Run `node --test supabase/tests/tcms_gateway.test.mjs`; run `supabase/tests/tcms_plot_operations.sql` as an authorized database test operator (synthetic transaction rolls back). Never run tests on a migrated farm database without review.

## Release gates
Implement and test exact-origin Portal launch/response broker and direct-owner sign-in, confirm owner binding and production points, migrate approved real records from an authorized backup, convert all remaining legacy/mock browser operations and AI to authorized server endpoints, audit static assets for data/secrets, build/test Pages with project-relative paths, mobile and language tests, and authenticated role/negative tests. Keep public Pages on hold until these are met. No paid service or Render dependency is required for the staged backend.
