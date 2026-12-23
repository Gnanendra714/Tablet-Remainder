# Tablet Time Security Specification

## 1. Data Invariants
1. **Owner-Only PII Isolation**: User documents at `/users/{userId}` contain email, notification preferences, photoUrl, and FCM tokens and are strictly readable/writable only by `request.auth.uid == userId`.
2. **Granular Family Permissions (Parent vs Caregiver)**:
   - Parents own and manage their own `CareProfile` (`parentUid == uid`), medications, appointments, health records, invitations, and caregiver permissions.
   - Approved caregivers (`uid in caregiverIds`) operate strictly within the granular permissions granted by the Parent on `/careProfiles/{profileId}/connections/{uid}`:
     - `viewSchedules`: View medications and daily dose confirmations.
     - `editMedications`: Add/edit/delete medications and log stock refills.
     - `viewRecords`: View medical records, allergies, lab reports, and documents.
     - `editRecords`: Add/edit/delete medical records and upload/remove documents.
     - `manageAppointments`: Create, edit, and delete doctor appointments.
   - Non-family members cannot read or write any `careProfiles` or subcollections.
3. **Immutable Clinical & Audit History**: `doseLogs`, `refillLogs`, and `activityLogs` are append-only (`allow update, delete: if false`) so confirmation, refill, and activity history cannot be forged or erased.
4. **Notification vs Confirmation Isolation**: Updating or dismissing a `CareNotification` only modifies status/delivery metadata and never modifies or creates a `doseLog`.
5. **Invite Code Anti-Scraping**: `/invites/{inviteCode}` restricts `list` queries strictly to `createdByUid == uid || requesterUid == uid`, and caregiver approvals require atomic batch updates validated with `getAfter`.
6. **Strict Timestamp & Boundary Integrity**: All `createdAt`/`updatedAt` fields must equal `request.time`, all document IDs must match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every string/array field has an explicit maximum length.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-User PII Read**: Non-owner attempts `GET /users/{otherUid}`. Expected: `PERMISSION_DENIED`.
2. **Unauthenticated Write**: Unauthenticated user attempts `CREATE /careProfiles/p1`. Expected: `PERMISSION_DENIED`.
3. **Ghost Shadow Field Injection**: Caregiver sends `CREATE /careProfiles/p1` with extra `isAdmin: true` key. Expected: `PERMISSION_DENIED`.
4. **ID Poisoning**: Attacker sends `CREATE /careProfiles/../../evil` or 200-char ID. Expected: `PERMISSION_DENIED`.
5. **Unauthorized Caregiver Viewing Records**: Caregiver with `viewRecords: false` attempts `GET /careProfiles/p1/healthRecords/r1`. Expected: `PERMISSION_DENIED`.
6. **Unauthorized Caregiver Editing Medication**: Caregiver with `editMedications: false` attempts `UPDATE /careProfiles/p1/medications/m1`. Expected: `PERMISSION_DENIED`.
7. **Unauthorized Caregiver Deleting Appointment**: Caregiver with `manageAppointments: false` attempts `DELETE /careProfiles/p1/appointments/a1`. Expected: `PERMISSION_DENIED`.
8. **Role Impersonation in DoseLog**: Caregiver attempts `CREATE /careProfiles/p1/doseLogs/d1` with `confirmedByRole: 'parent'`. Expected: `PERMISSION_DENIED`.
9. **Audit History Erasure**: Any user attempts `DELETE /careProfiles/p1/doseLogs/d1`, `refillLogs/rf1`, or `activityLogs/act1`. Expected: `PERMISSION_DENIED`.
10. **Blanket Collection Listing**: Non-member attempts `LIST /careProfiles` or `LIST /invites`. Expected: `PERMISSION_DENIED`.
11. **Notification Tampering**: User attempts `UPDATE /careProfiles/p1/notifications/n1` changing `type` or `relatedId`. Expected: `PERMISSION_DENIED`.
12. **Client Timestamp Spoofing**: User sends `CREATE /careProfiles/p1/doseLogs/d1` with backdated `takenAt` != `request.time`. Expected: `PERMISSION_DENIED`.
