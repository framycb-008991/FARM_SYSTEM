# TCMS3 Portal integration — Farm release and Portal handover
The Farm authorization migration and the separately authorized owner identity binding were applied and verified on 29 December 2026. The canonical migration is `supabase/migrations/20261229083242_tcms3_portal_owner_alias_and_scoped_role_assignment.sql`; `authorization.sql` here is an archival copy of the tested candidate, not a second migration. The isolated acceptance workflow now applies only the canonical migration. Portal-side replacement files remain a reviewed-handover candidate, not a deployment to the central Portal.

## Farm side
- The authorization migration adds a second protected module-owner identity per verified issuer, never substitutes the local owner. No real owner IDs are included. The production binding is a separately authorized DB transaction.
- Binds both identities to the same person for record and task review safeguards. Preserve independent owner session verification and global-lock checks.
- Assigns actual dashboard roles alongside version-checked point grants. Legacy Reader remains entry-only; the 17 operational roles receive the original dashboard. Only protected owners may assign expanded managerial/sensitive roles; scoped administrators remain limited.
- Protected owners are excluded from access queues. Existing membership permission updates require a reason, correct version and active point IDs; actions are audited.
- The Pages build publishes both /FARM_SYSTEM/dashboard/ and /FARM_SYSTEM/owner-dashboard/ using the audited, locked application. A direct visit to either remains locked without its appropriate verified opener.
- No production data or private owner UUIDs are included in this release. Test SQL is fictional and rolled back.

## Portal side (Fernando)
After the Farm-side migration and identity binding are accepted and the dashboard address is published:
1. Review the provided candidate replacement js/farm.js and js/module-permissions.js against the current Portal main. Apply via a separate reviewed PR in the Portal repository. The access broker must retain the user's pinned central session, check exact child window and origin, and never send the token to Farm.
2. Keep unassigned and legacy Reader users on the Farm entry URL. Approved operational identities launch the protected dashboard route. Request/decision still use the existing verified gateway and approval panel; the child cannot originate access decisions.
3. Confirm request, reject, approve, change role/production points, revoke, stale version denial, global lock, ordinary-user scope, both owner logins, role switching, plot editing, operational record submission and distinct-person review, tasks, forecasts/satellite and executive reports with valid central accounts. Use fictional test records only in a designated environment, not real Farm records.
4. Do not retire the independent administrator login; the owner explicitly requested retaining it. No password or authentication credentials should be exchanged.

## Existing records
The current database is authoritative for newly entered records. Do not re-import old data blindly. Inventory the prior project, map farm/production-point codes to existing new IDs, verify identity issuer and person mapping, stage a dry-run with record counts, provenance and conflict report, review memberships and grants with the owner, then import only approved records once using stable source IDs. Do not copy login passwords, session tokens, unsupported role privileges, old protected-owner bindings or synthetic training data. Preserve old access/record audits as read-only historical evidence. No destructive cleanup.
