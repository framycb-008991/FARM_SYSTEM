# Verified owner access during TCMS3 Portal handover

The existing Farm owner identity may use the local owner entry until the central Portal integration is accepted. Ordinary users remain Portal-only. The owner gateway verifies Auth, email confirmation, an active bound owner session and the pre-approved owner hash for every operation, and checks a server-only control. Tokens are not extended by this feature. Submission and independent review remain separate; self-approval is denied on the server.

On successful central Portal integration and acceptance:
1. Confirm central issued identities, global-lock handling, role scope, GIS, submission and distinct-reviewer approval in the live Portal.
2. In the Farm project, an authorized database operator sets `farm_private.owner_independent_control.enabled` to false for the singleton row. Do not modify the protected owner binding or grant user-side access to this control. The local dispatcher denies independent operations immediately; the owner dashboard heartbeat closes the session view. Verify central Portal remains functioning and owner access through it is appropriate.
3. Retire the temporary local entry once the owner confirms the central Portal can fulfill the workflows.

The independent entry does not implement central account provisioning, employee PIN management, secure attachments, climate/AI integrations or offline sync. Operational records require real input; do not seed fabricated plots or employee activity. Field reports can refer to verified existing field records or real GIS plots in active production points. The owner is the recorded submitter and cannot approve their own work. The Portal repository still requires Fernando's deployment; this is not a declaration that the central integration is complete.
