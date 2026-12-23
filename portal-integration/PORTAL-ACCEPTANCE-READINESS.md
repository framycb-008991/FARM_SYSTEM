# TCMS3 central Portal integration — review package

Prepared on 23 December 2026 for the Farm and TCMS Portal maintainers.
This is a staged review package, not a release approval.

## Repository compatibility

- Farm: https://github.com/framycb-008991/FARM_SYSTEM
- Portal: https://github.com/FernandoCossa-bot/tcms-portal
- Portal main inspected: `d06092d3ef7e9e95eb08bc0a7638d2642f07a17e`
- Farm baseline: `b0e9280ecbe4ab14878f0b6d7e2b6e701f881a73`
- The current Portal Farm broker still launches the retired Farm URL. The staged
  `tcms3-dashboard-launcher.patch` applies cleanly to its current
  `js/farm.js` and `tests/farm.test.cjs`. The patched test passes locally.
- The prospective central dashboard URL is
  `https://framycb-008991.github.io/FARM_SYSTEM/dashboard/`. This is a staged
  launch target, **not** the currently approved independent owner route. Do not
  activate the Portal launcher until that dashboard is deployed and approved
  for controlled authenticated acceptance.

## Contract correction before acceptance

The checked-in Portal context function returns `globalLocked: false` rather
than the verified platform access state. `core_get_my_context()` already
provides the Boolean `access_enabled`. Review
`tcms3-global-lock-context.sql` as a **new follow-up central Portal migration**.
It preserves the verified session, eligibility and password checks, fails
closed on missing/malformed lock state, and returns the inverse of the trusted
access state. Do not edit an already-applied migration or apply this proposal
to the Farm database.

1. In a controlled Portal development environment, create a new migration with
   `supabase migration new tcms3_global_lock_context` and place the reviewed SQL
   in that new migration.
2. Confirm the central context endpoint rejects unauthenticated, expired,
   disabled, password-change-required and ineligible users. Under a locked
   system, ordinary accounts remain denied; a permitted platform system owner
   returns `globalLocked: true`, subject to the Farm's protected binding.
3. Verify the authenticated source of the central owner UUID privately. Do not
   copy a token, credentials, UUID, or live account data into this repository.
4. From a Portal checkout, run `git apply --check <path-to-patch>` followed by
   `git apply <path-to-patch>`, then
   `node tests/farm.test.cjs`. Run the supplementary non-network test with
   `node <path-to-tcms3-portal-contract.test.mjs> js/farm.js`.
5. Review the Portal deployment with its maintainer. Keep the ordinary-user
   launcher disabled until the controlled acceptance route and all safety gates
   are approved.

## Controlled acceptance (separate authenticated identities)

| Check | Expected result |
|---|---|
| No session / account unassigned | Protected reads and writes denied |
| Eligible authorised technician, assigned point | Scoped plots and field reports only |
| Technician submission on an actual verified plot | New pending-review record with server-assigned author and version |
| Different authorised production manager | Approve or flag the pending report; cannot approve one's own submission |
| Finance intake and distinct authorised reviewer | Verified procurement record follows pending/approved or rejected workflow |
| Cross-point, wrong role, stale version, forged identity | Denied with no unauthorised write |
| Global lock, revocation, logout and replaced session | Protected operations rejected; child session closed or locked |
| AI and unsupported operations | Remain disabled |

The independent owner mode is a temporary exception, not a technician identity.
Do not remove its submission restriction or self-approval guards to complete a
test. Live plots and financial records require genuine operational evidence.
Use synthetic fixtures only in isolated tests, never as persistent business
records. No historical or estimated records are part of this package.

## Release ownership

Fernando / central Portal maintainer must review and deploy the central
changes and confirm actual test identities/scopes. The Farm maintainer must
verify the approved central identity binding and controlled route before
general-user launch. Do not extend the temporary independent owner exception
or change permission grants without explicit approval.

No live Supabase migration, permission, Portal deployment, or Farm main
release is authorised by this review package.
