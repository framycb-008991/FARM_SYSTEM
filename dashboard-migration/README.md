# Original dashboard migration — staged, not public
The current Pages site remains the protected entry. This folder builds the original HTML, CSS, language bundle and role navigation without legacy data.js, local-auth API, Express server, demo selector or AI provider code. It does not replace the original design. The artifact is not included in the public docs deployment.

Install pinned `leaflet@1.9.4` beneath dashboard-migration before running `node dashboard-migration/build.mjs` and `node --test dashboard-migration/read-api.test.mjs supabase/tests/tcms_gateway.test.mjs`. Browser checks use synthetic intercepted responses; they do not sign into production or publish anything.

## Backend and forms
- 38 private record collections; 12 role assignments; access scoped by trusted TCMS identity, point and unit. No direct browser database grants.
- Field reports and eleven operations forms now have a real server-backed original UI adapter for submission and review: validated role, server-assigned author/unit/status, UUID retry within the active page, version checks, audit and no local data storage. Unconfirmed requests do not mark records saved; after reload reconcile against the verified list before resubmitting.
- No historical data imported: the owner confirmed no original database backup exists. Start with empty records and configure legitimate production points, users and field assignments. Synthetic records are only used in tests.
- GIS restored with locally bundled baseline Leaflet 1.9.4, integrity verification, private coordinate grid, scoped point selection, point capture/GPS, edit version, server-confirmed save, no persistent offline queue or satellite tiles.
- 21 unit record intake schemas, finance/operations/HR role authorization, procurement/requisition approval, audit and server-calculated variance/stock flags. Bookkeeping only: no payment execution, automatic inventory posting, document upload or employee provisioning. Sensitive wellbeing intake is deliberately excluded. Consolidated reports count complete authorized records within explicit dates and export counts only as CSV; PDF/raw exports disabled. AI remains disabled at owner request.
- `portal-integration/tcms3-dashboard-launcher.patch` is a proposed replacement for the earlier entry-only patch. It validates the named snapshot and submit/review operations and forwards exact payloads without exposing tokens. Apply only after the dashboard route is actually deployed and authorized by the Portal maintainer.

## Remaining release gates
1. Browser QA across all original role shells, mobile, languages, XSS and asset/privacy review. Browser fixtures cannot substitute for authenticated production tests.
2. Complete remaining workflows, including inventory-ledger reconciliation, employee provisioning, sensitive HR handling, production/field assignment, weather/climate, offline sync and secure files. AI remains disabled until an authorized provider is configured. Disabled features must not be represented as working.
3. Bind the verified central module-owner identity, establish owner direct-entry authentication using central identity, and configure legitimate role and point assignments.
4. Portal maintainer must approve and apply the dashboard broker patch to the central Portal. Then verify actual authenticated production behavior before replacing the current protected site.
