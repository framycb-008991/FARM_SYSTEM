# TCMS3 phase 3 — Farm task planner, environment and executive reporting

## Scope and deployment
The Farm database and owner/central gateways provide a new private, versioned schedule and server-derived executive aggregate RPC. This does not grant an employee access, modify role permissions, change central authentication, or create real test records. The central Portal team owns the integration below.

### Task planning
- Each authorized lead can schedule a work item for a descendant role and, where applicable, an authorized production point; choose an already activated account or a role queue. Pending employee-directory registrations cannot be assigned as verified users. An independent owner may select eligible accounts across issuers.
- Eligible workers claim/start and submit a result. Supervisors can reschedule scheduled tasks, return submitted work, complete after review, and cancel scheduled/in-progress work. A submitter cannot close their own task, even if an owner switches role. Every successful write is versioned and audited; a stale version returns CONFLICT.
- Tasks are visible only to the assigned account, authorized role queue, or permitted supervisor. No sensitive HR or finance content should be put into shared role-queue task descriptions. The task system does not replace existing approval workflows for harvest, inventory, or finance.
- The UI shows up to 100 tasks per page with pagination, a 7-day due-date calendar and status counts for the loaded page. Training mode is fictional and read-only. A verified Portal identity is necessary for actual worker assignment/claiming; account names await linkage to the central directory (opaque account labels are displayed meanwhile).

### External environment data (owner approved)
- MET Norway Locationforecast 2.0 compact: fixed approximate Ponto C weather reference, rounded to two decimal places from the owner-supplied marker. The imagery rectangle is separately rounded outward to encompass the farm perimeter, not its exact survey corners. The gateway identifies the project with its public repository URL, sends no identity, token or private geometry, and caches requests respecting the provider expiry within each Edge instance. Forecast UTC days and incomplete precipitation periods are labelled. This is model guidance, not an official local warning or on-farm measurement.
- EOxCloudless historical Sentinel-2 2016 region: fixed WMS rectangle; 1024 x 1024 JPEG served through the verified gateway and overlaid beneath private plots without external browser requests. 2016 CC BY 4.0 chosen to avoid a paid/non-commercial-only license. This is not recent high-resolution imagery; exact plot borders must come from our GIS. Attribution shown beside the map. Neither imagery nor forecasts are retrieved in training mode.
- Provider documentation: https://docs.api.met.no/doc/TermsOfService.html and https://cloudless.eox.at/documentation/license and https://cloudless.eox.at/documentation/usage .

### Executive integration contract
The new existing Farm gateway operations are:
- tasks.read: {role, offset?}
- tasks.create: {role, id, title, detail, targetRole, pointId, startDate, dueDate, priority, assigneeId}
- tasks.transition: {role, id, expectedVersion, action, note?, startDate?, dueDate?}
- executive.summary: {role, from, to}, ISO dates, maximum 366 days, verified Top Management or Farm Coordinator.
- environment.forecast / environment.imagery: {role}; no coordinates accepted.

All use the existing authenticated message bridge then POST to the TCMS3 gateway. The service revalidates the Portal context, approved local membership, role and current global lock. A new service-only RPC tcms3_workspaces dispatches authorized operations. Public anon/authenticated database roles have no table/function permission.

The executive.summary response includes module=TCMS3, from/to, generatedAt, source, and production/finance/operations/services/tasks aggregates. Currency is MZN, harvest is kg, sums are null when no numeric records exist. Budget includes whole intersecting months, inventory is a current snapshot, paid sums represent only payment records marked paid, and employment/health identities are excluded. No external ERP data is included.

Portal developers: apply phase3-workspaces-launcher.patch against the current reviewed launcher and run your broker tests. The local patch was made against the last accessible Portal source; reconcile it with the current branch. To create a real ERP-level report, other module owners must provide authorized aggregate endpoints with matching period, currency/unit and data provenance. The Portal must request each using the logged-in user's validated authority and keep missing sources explicitly unavailable. Do not grant direct database access or share service-role credentials across ERP modules. No cross-module source was connected from this Farm-only deployment.

### Private farm perimeter
The 771 ha declared boundary is separately stored on the private farm record; the repository contains no survey vertices. `plots.read` may include `farmBoundaries` for an already approved protected owner or a farm-wide plot-read grant. Scoped point users keep their existing plot visibility. Perimeter polygons are display-only and excluded from plot/production totals. Staff data and precise survey geometry are never sent to external imagery or weather services.
