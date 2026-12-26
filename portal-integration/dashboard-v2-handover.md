# TCMS3 — Farm Management / dashboard V2
Release scope: role-based operational intelligence and compact navigation, using the existing authorized snapshot and transaction APIs. The dashboard uses the existing TCMS3 identity and farm photography; no third-party product interface or proprietary visual assets were copied.

## Workspaces
All 17 existing roles receive Overview, Activities, Analytics, Performance and Settings; the existing role-specific forms and records remain available. Production roles have a Field Operations workspace with field selection, approved observations, crop cycle targets and interactive private plot geometry where the GIS API authorizes it. Finance and operations specialists have focused departmental record tabs. Existing reviewer roles have an approval queue; the server remains authoritative and self-approval is not permitted. Lead-managed KPI definitions continue through the existing role-profile editor.

## Data and security
- KPI cards and charts derive only from the authenticated, scoped snapshot. Partial snapshots do not imply complete totals. Unknown quantities and empty records are indicated explicitly. No external map tiles, weather provider, artificial live indicators, or new transaction permissions.
- The training snapshot includes synthetic weather histories and fictional geometric plots, separate from verified data. Training operations are rejected by the broker.
- Profile name is display-only; the authenticated independent owner may see their own verified account label. Portal profile and employee avatar need central directory integration.
- Settings are session display preferences, not security/role changes. Existing sign-in, owner handover control, and separation of duties remain.

## Remaining dependencies
Employee-specific performance scoring, generic task assignment/calendar and deadlines beyond the existing records, central identity/HR attendance and approved cross-module aggregation require separate backend/integration work. Historical recorded climate observations are not forecasts; approved satellite imagery or weather feed needs a privacy review and user/provider authorization. The frontend is not a substitute for pending central employee OTP/email authentication integration.
