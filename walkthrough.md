# Security Summary

**Reviewed Areas**: Firestore rules, Storage rules, Cloud Functions (documents & invites), client permissions, care-circle hooks, and permission-gated UI
**Issues Fixed in Current Pass**: 8
**Deployment Status**: **Not deployed** (awaiting explicit user authorization; do not treat live Firebase rules/functions as updated yet)

### Issues Resolved
| Area | File(s) | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|
| Legacy Caregiver Authorization Fallbacks | `firestore.rules`, `functions/src/documents.ts`, `src/lib/permissions.ts`, `src/hooks/useCareCircle.ts`, `src/components/SettingsView.tsx`, `src/components/ProfileConnectionsModal.tsx` | Missing connection docs, missing `permissions` maps, or missing `editorCaregiverIds` could fall back to granting access. | Critical | Fixed in code & unit/structural tests | Enforced strict zero-fallback authorization requiring auth UID, profile membership, existing connection doc with `status == 'approved'`, complete 6-flag `permissions` map, and explicit `editorCaregiverIds` for writes. |
| Missing `viewAppointments` Permission | `src/types/care.ts`, `firebase-blueprint.json`, `firestore.rules`, `functions/src/documents.ts`, `src/lib/permissions.ts`, `src/hooks/useCareCircle.ts`, `src/components/SettingsView.tsx`, `src/components/AppointmentManager.tsx`, `src/components/CaregiverDashboard.tsx`, `src/App.tsx` | Any profile member could read appointments and appointment reminders without an explicit read flag. | High | Fixed in code & unit/structural tests | Added `viewAppointments` across schema, rules, backend, client permissions, listeners, and UI, kept separate from `manageAppointments`. |
| Unrestricted Invite Lookups & Brute-Force Risk | `firestore.rules`, `functions/src/invites.ts`, `functions/src/index.ts`, `src/lib/firebase.ts`, `src/hooks/useCareCircle.ts` | Clients could `get` arbitrary invite codes, claim invites directly, and generate weak `Math.random` codes without expiry or rate limiting. | High | Fixed in code & unit/structural tests | Restricted `invites` `allow get` to creator/requester/parent, removed client claim transitions, locked `/inviteAttempts/{userId}`, added `redeemCareInvite` Cloud Function with sliding-window rate limit (5 attempts / 15 min), mandatory expiry (`<= 7d`), single-use enforcement, generic non-enumerating errors, and `crypto.getRandomValues` code generation. |
| Client-Created Notifications & Delivery Spoofing | `firestore.rules`, `src/hooks/useCareCircle.ts`, `src/components/NotificationsCenter.tsx` | Clients could forge automated notifications and update `deliveryStatus`/`deliveryNote`, or spoof `dismissedByUid`/`dismissedAt`. | High | Fixed in code & unit/structural tests | Changed `notifications` to `allow create: if false;`, removed client alert generator, gated reads by `type` (`viewSchedules`/`viewAppointments`), and restricted updates to `read`/`dismissed` with `dismissedByUid == request.auth.uid` and `dismissedAt == request.time`. |
| Public/Cross-User Avatar Reads | `storage.rules` | User avatars under `/users/{userId}/avatar/{fileName}` needed private owner-only scoping while keeping care folders denied to direct clients. | Medium | Fixed in code & structural tests | Restricted avatar reads/writes strictly to `request.auth.uid == userId` (`<= 8 MB`, JPG/PNG/WebP only, `allow list: if false;`) and kept `/careProfiles/{profileId}/{allPaths=**}` completely denied (`allow read, write: if false;`). |
| Medication Time/Date & Refill Arithmetic Validation | `firestore.rules`, `src/hooks/useCareCircle.ts` | Schedule validation did not verify every element of `times[0..5]`, and `refillLogs` did not enforce exact arithmetic against medication `stockCount`. | Medium | Fixed in code & structural tests | Added `isValidAllTimes` (`0..5`), strict `isValidDateStr`/`isValidTimeStr` regexes, `endDate >= startDate`, and `refillLogs` checks enforcing `newStock == previousStock + addedQuantity`, `medBefore.stockCount == previousStock`, and `medAfter.stockCount == newStock`. Updated client refill flow to read fresh stock first and clamp safely. |
| Activity Log Forgery & Role Escalation | `firestore.rules`, `src/hooks/useCareCircle.ts` | Clients could write `dose_missed` or impersonate `cloud_scheduler`/arbitrary `actorRole`, and read `record_uploaded` entries without `viewRecords`. | High | Fixed in code & structural tests | Blocked client `dose_missed` and `cloud_scheduler`, bound `actorRole` to `isParentOfProfile` / `isApprovedCaregiver`, and gated `record_uploaded` reads on `canViewRecords` with matching client queries. |
| Mutable Account Role | `firestore.rules` | Profile update rules should guarantee users cannot change account `role` after initial registration. | High | Fixed in code & structural tests | Excluded `'role'` from `affectedKeys().hasOnly(...)` and enforced `incoming().role == existing().role` on `users/{userId}` updates. |

### Open / Pending Manual Actions
- **Not deployed yet**: Updated `firestore.rules`, `storage.rules`, and Cloud Functions (`redeemCareInvite`, `uploadCareDocument`, `getCareDocument`, `deleteCareDocument`, `evaluateMedicationAlerts`, `onNotificationCreated`) have not been deployed.
- **No live Firestore Emulator run in this container**: `firestore.rules.test.ts` performs structural verification against `firestore.rules` and `storage.rules`; `functions/node_modules` is not installed locally in the applet container, so `functions` `tsc` build was not executed here. Run live Emulator rules tests and `functions` build before production rollout.
- **Legacy Firestore data migration required** before deploying strict rules:
  - Backfill `permissions.viewAppointments` (boolean) on every existing `careProfiles/{id}/connections/{uid}` document.
  - Ensure every active caregiver listed in `careProfiles/{id}.caregiverIds` has a corresponding `connections/{uid}` doc with `status: 'approved'` and all 6 boolean permission flags, and remove revoked/stale UIDs from `caregiverIds`/`editorCaregiverIds`.
  - Ensure every existing `careProfiles/{id}` has an explicit `editorCaregiverIds` array.
  - Backfill `expiresAt` (Firestore Timestamp) and `attemptCount: 0` on any existing `status == 'open'` documents in `/invites/{code}` (or revoke old open invites).

## PoC Verification

### 1. Missing Connection, Incomplete Permissions, or Revoked Caregiver With Stale `caregiverIds`
- **Before**: Legacy fallbacks could treat missing connection docs, missing `permissions` maps, or missing `editorCaregiverIds` as authorized.
- **Fix**: `hasApprovedConnection(profileId)` in `firestore.rules`, `authorizeCareDocumentAccess` in `functions/src/documents.ts`, and `deriveProfilePermissions` in `src/lib/permissions.ts` all require `caregiverIds` membership, existing connection doc, `status == 'approved'`, and a complete 6-flag boolean permissions map.
- **Trace**: A revoked caregiver whose UID remains in `caregiverIds` hits `hasApprovedConnection(profileId)` -> `getConnectionDoc(profileId).status == 'approved'` evaluates to `false` -> rejected on profile, subcollections, and document endpoints.
- **Test Status**: **Verified by unit tests & rules structural tests** (`src/lib/permissions.test.ts`, `functions/src/production-blockers.test.ts`, `firestore.rules.test.ts`); pending live Firestore Emulator run.

### 2. Caregiver Without `viewAppointments` Reading Appointments or Reminders
- **Before**: Appointments and appointment reminder notifications were readable without an explicit appointment-read permission.
- **Fix**: `canViewAppointments(profileId)` gates `appointments` `get`/`list` and `appointment_reminder` notifications; `useCareCircle.ts` gates the `appointments` listener and filters `notifications` by allowed `type` values; `AppointmentManager.tsx` and `CaregiverDashboard.tsx` hide appointment data when `!canViewAppointments`.
- **Test Status**: **Verified by unit tests & rules structural tests**; pending live Firestore Emulator run.

### 3. Invite Enumeration & Brute-Force Guessing
- **Before**: Clients could directly `get` `/invites/{code}` to probe codes and write claims without rate limiting or expiry.
- **Fix**: `/invites/{code}` `allow get` is restricted to creator, requester, or profile parent; client claim transitions are removed; `/inviteAttempts/{userId}` is locked (`allow read, write: if false;`); `redeemCareInvite` enforces Bearer auth, 5 attempts / 15 min per-user rate limiting, mandatory `expiresAt`, `attemptCount < 10`, single-use `status == 'open'`, role checks, and generic error messages (`Invalid or expired invitation code.`).
- **Test Status**: **Verified by unit tests & rules structural tests**; pending live Cloud Functions deployment & integration test.

### 4. Forged Notifications, Spoofed Dismissal Identity, & Tampered Audit Data
- **Before**: Clients could write notifications, modify delivery metadata, set arbitrary `dismissedAt`/`dismissedByUid`, write `dose_missed`, or misstate refill quantities.
- **Fix**: `notifications` enforces `allow create: if false;`, allows only `status`/`dismissedByUid`/`dismissedAt`/`updatedAt` with `dismissedByUid == request.auth.uid && dismissedAt == request.time`; `activityLogs` forbids `dose_missed` and `cloud_scheduler` and binds `actorRole`; `refillLogs` checks `newStock == previousStock + addedQuantity` against `medBefore`/`medAfter`; `isValidAllTimes` checks all indices `0..5`.
- **Test Status**: **Verified by rules structural tests**; pending live Firestore Emulator run.
