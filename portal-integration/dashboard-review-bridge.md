# Farm dashboard: Portal review bridge (coordinated change required)

The Farm overview and access workspace use one verified pending queue; employee registrations are a distinct metric. Centrally authenticated protected owners receive the matching name/email from the trusted central assigned directory. Other requests show an unmatched identity. The independent owner inbox is read-only. The existing central panel remains the working approval/rejection route.

Fernando: the Portal `js/farm.js` currently deliberately denies child `access.decide`. Do not expose tokens to the child or change the independent gateway. For direct Farm dashboard decisions, review these changes in the Portal repository:

1. Allow `access.decide` in the pinned child bridge only for a currently authenticated protected Farm owner. Keep strict source/origin/UUID validation and the existing bounded decision payload validation. Restrict the dashboard case to approved/rejected states. Do not change the central panel's existing rules.
2. For the pinned child `access.status`, add `dashboardDecisionBridge: 1` only if the current trusted Farm access.status says approved, protected module/system owner and both `farm.access.review` and `farm.access.decide` permissions. This is a capability handshake, not authority by itself.
3. On every child decision, use the same pinned active central session, revalidate the protected owner and permissions; verify the target is a current eligible Portal assignment and a currently pending Farm request with the exact version, exclude protected owner identities and the actor, then call the existing Farm gateway's `access.decide` with the strict payload. The Farm RPC separately enforces permissions, version, role/point scope, and audit. Preserve failure responses; do not allow arbitrary actor IDs, alternate origins or token sharing.
4. Test rejected messages, non-owner, stale/replayed requests, wrong origin/source, revoked session, unassigned target, version conflicts, and approved/rejected requests. Publish the Portal only after acceptance. The Farm UI will then automatically unlock native Approve/Reject after verified handshake; otherwise it opens the existing secure Portal panel.

No existing memberships are changed by this release. No automatic approval. No background sync or unidentified person identity guess.
