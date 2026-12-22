# TCMS3 farm backend integration (staged)

The preserved original FARM_SYSTEM frontend is not yet authorized for a production Pages build. An isolated multilingual entry and restricted read-only view are published from docs/; no legacy seed data or fake login is included. The new Supabase backend is separate from TCMS central authentication and from the retired Render database. No legacy farm/employee data has been imported.

## Deployment
- Apply the migrations in version order to the dedicated TCMS3 farm project.
- Deploy `tcms-farm` with platform JWT verification disabled **only because the function verifies every protected request through the central Portal context endpoint**. Never call the database RPC from browsers.
- The gateway now uses the public, documented central Portal origin, context endpoint and issuer as checked-in defaults. Optional `TCMS_PORTAL_ORIGIN`, `TCMS_PORTAL_CONTEXT_URL`, and `TCMS_PORTAL_ISSUER` Edge settings override them. Never commit credentials or tokens. Without the server-side farm service key, the gateway denies protected requests.
- The central context verifier validates the bearer token on every protected operation and returns the verified issuer, stable userId (UUID), active, passwordChangeRequired, and globalLocked. Contract verified against the central Portal's checked-in tcms3-context function and farm integration documentation; authenticated end-to-end acceptance remains pending.
- Bind the module owner's verified central issuer and UUID out of band through an authorized database administrator. Do not assume an email, browser flag or claimed user ID grants access. The owner can open the farm Pages URL directly and complete central sign-in; ordinary users launch from TCMS Portal. The direct-entry handoff still needs Portal integration.

## Implemented
Access status, access requests and scoped review/decision, production point lookup, plot read/create/update, crop data attached to plots, server-calculated geographic area, optimistic versioning, audit, and idempotent plot creation. Private tables have row-level security and no direct browser grants. The RPC is service-role-only; the Edge function is its trusted caller.

## Tests
Run `node --test supabase/tests/tcms_gateway.test.mjs`; run `supabase/tests/tcms_plot_operations.sql` as an authorized database test operator (synthetic transaction rolls back). Never run tests on a migrated farm database without review.

## Release gates
Implement and test exact-origin Portal launch/response broker and direct-owner sign-in, confirm owner binding and production points, migrate approved real records from an authorized backup, convert all remaining legacy/mock browser operations and AI to authorized server endpoints, audit static assets for data/secrets, build/test Pages with project-relative paths, mobile and language tests, and authenticated role/negative tests. Keep the original full application out of the public Pages artifact until these are met. The isolated entry page can be deployed safely. No paid service or Render dependency is required for the staged backend.

## Portal maintainer handoff
The central Portal repository is maintained separately and rejected the connector's branch creation request. The tested `portal-integration/tcms3-launcher.patch` changes the farm entry URL and gateway and adds narrowly scoped read operations. Apply it from the central Portal repository root against commit `9104fa276c63b63d4af867163e66773b515cb9ba` (`git apply --check ...` then `git apply ...`), review and run `node tests/farm.test.cjs` before merging and redeploying Portal. No modifications to the central Portal were made. Old farm data and its project were not touched. Owner binding requires a separately verified central identity; no default administrator exists. Write operations remain disabled at the Portal broker until further review.
