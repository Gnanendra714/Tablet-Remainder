import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeUpdatedMemberLists,
  DEFAULT_MANAGE_PERMISSIONS,
  DEFAULT_VIEW_PERMISSIONS,
  deriveConnectionFlags,
  deriveProfilePermissions,
  resolveConnectionGranularPermissions,
} from './permissions.ts';
import type { CareConnection, CareProfile, GranularPermissions } from '../types/care.ts';

const multiFamilyProfile: CareProfile = {
  id: 'cp_parent_1',
  parentName: 'Parent One',
  age: 76,
  relationLabel: 'Self',
  parentUid: 'uid_parent_1',
  ownerUid: 'uid_parent_1',
  caregiverIds: ['uid_cg_editor', 'uid_cg_viewer', 'uid_cg_stale_revoked'],
  editorCaregiverIds: ['uid_cg_editor'],
  bloodGroup: 'O+',
  gracePeriodMinutes: 30,
  lastInviteCode: 'TT-123456',
};

function makeConnection(
  uid: string,
  overrides: Partial<CareConnection> = {}
): CareConnection {
  return {
    uid,
    profileId: 'cp_parent_1',
    name: 'Family Caregiver',
    relationship: 'Daughter',
    permission: 'view',
    permissions: { ...DEFAULT_VIEW_PERMISSIONS },
    status: 'approved',
    inviteCode: 'TT-123456',
    updatedByUid: 'uid_parent_1',
    ...overrides,
  };
}

describe('Family Role & Strict Zero-Fallback Granular Permissions', () => {
  it('grants full access including viewAppointments to the parent on their own profile', () => {
    const perms = deriveProfilePermissions(multiFamilyProfile, 'uid_parent_1', 'parent');
    assert.equal(perms.accountProfileRole, 'parent');
    assert.equal(perms.isParentOnProfile, true);
    assert.equal(perms.canManageCare, true);
    assert.equal(perms.canViewSchedules, true);
    assert.equal(perms.canEditMedications, true);
    assert.equal(perms.canViewRecords, true);
    assert.equal(perms.canEditRecords, true);
    assert.equal(perms.canViewAppointments, true);
    assert.equal(perms.canManageAppointments, true);
    assert.equal(perms.isReadOnlyCaregiver, false);
    assert.equal(perms.permissionSummary, 'owner_parent');
  });

  it('distinguishes approved editor caregivers from approved view-only caregivers', () => {
    const editorConn = makeConnection('uid_cg_editor', {
      permission: 'manage',
      permissions: { ...DEFAULT_MANAGE_PERMISSIONS },
    });
    const editorPerms = deriveProfilePermissions(
      multiFamilyProfile,
      'uid_cg_editor',
      'caregiver',
      editorConn
    );
    assert.equal(editorPerms.accountProfileRole, 'caregiver');
    assert.equal(editorPerms.isEditorCaregiverOnProfile, true);
    assert.equal(editorPerms.canManageCare, true);
    assert.equal(editorPerms.canEditMedications, true);
    assert.equal(editorPerms.canViewAppointments, true);
    assert.equal(editorPerms.canManageAppointments, true);
    assert.equal(editorPerms.isReadOnlyCaregiver, false);
    assert.equal(editorPerms.permissionSummary, 'manage');

    const viewerConn = makeConnection('uid_cg_viewer', {
      permission: 'view',
      permissions: { ...DEFAULT_VIEW_PERMISSIONS },
    });
    const viewerPerms = deriveProfilePermissions(
      multiFamilyProfile,
      'uid_cg_viewer',
      'caregiver',
      viewerConn
    );
    assert.equal(viewerPerms.accountProfileRole, 'caregiver');
    assert.equal(viewerPerms.isCaregiverOnProfile, true);
    assert.equal(viewerPerms.isEditorCaregiverOnProfile, false);
    assert.equal(viewerPerms.canManageCare, false);
    assert.equal(viewerPerms.canViewSchedules, true);
    assert.equal(viewerPerms.canEditMedications, false);
    assert.equal(viewerPerms.canViewAppointments, true);
    assert.equal(viewerPerms.canManageAppointments, false);
    assert.equal(viewerPerms.isReadOnlyCaregiver, true);
    assert.equal(viewerPerms.permissionSummary, 'view');
  });

  it('denies access when caregiver connection doc is missing even if UID is in caregiverIds', () => {
    const missingEditor = deriveProfilePermissions(
      multiFamilyProfile,
      'uid_cg_editor',
      'caregiver',
      null
    );
    assert.equal(missingEditor.isCaregiverOnProfile, false);
    assert.equal(missingEditor.canManageCare, false);
    assert.equal(missingEditor.canViewSchedules, false);
    assert.equal(missingEditor.canViewAppointments, false);
    assert.equal(missingEditor.permissionSummary, 'none');
  });

  it('denies access when permissions map is missing or missing viewAppointments', () => {
    const noPermsConn = makeConnection('uid_cg_editor', {
      permission: 'manage',
      permissions: undefined,
    });
    const res1 = deriveProfilePermissions(
      multiFamilyProfile,
      'uid_cg_editor',
      'caregiver',
      noPermsConn
    );
    assert.equal(res1.permissionSummary, 'none');
    assert.equal(res1.canViewSchedules, false);
    assert.equal(res1.canEditMedications, false);

    // Incomplete legacy 5-flag map missing viewAppointments
    const incompleteConn = {
      ...makeConnection('uid_cg_editor', { permission: 'manage' }),
      permissions: {
        viewSchedules: true,
        editMedications: true,
        viewRecords: true,
        editRecords: true,
        manageAppointments: true,
      } as unknown as GranularPermissions,
    };
    const res2 = deriveProfilePermissions(
      multiFamilyProfile,
      'uid_cg_editor',
      'caregiver',
      incompleteConn
    );
    assert.equal(res2.permissionSummary, 'none');
    assert.equal(res2.canViewAppointments, false);
    assert.equal(res2.canManageAppointments, false);
    assert.equal(resolveConnectionGranularPermissions(incompleteConn).viewSchedules, false);
  });

  it('denies revoked caregivers immediately even when stale UID remains in caregiverIds', () => {
    const revokedConn = makeConnection('uid_cg_stale_revoked', {
      status: 'revoked',
      permissions: { ...DEFAULT_MANAGE_PERMISSIONS },
    });
    const revokedDerived = deriveProfilePermissions(
      multiFamilyProfile,
      'uid_cg_stale_revoked',
      'caregiver',
      revokedConn
    );
    assert.equal(revokedDerived.isCaregiverOnProfile, false);
    assert.equal(revokedDerived.canViewSchedules, false);
    assert.equal(revokedDerived.canEditMedications, false);
    assert.equal(revokedDerived.canViewRecords, false);
    assert.equal(revokedDerived.canViewAppointments, false);
    assert.equal(revokedDerived.permissionSummary, 'none');
  });

  it('enforces explicit 6-flag permissions including separate viewAppointments vs manageAppointments', () => {
    const customPerms: GranularPermissions = {
      viewSchedules: true,
      editMedications: true,
      viewRecords: false,
      editRecords: false,
      viewAppointments: false,
      manageAppointments: false,
    };
    const conn = makeConnection('uid_cg_editor', {
      permission: 'manage',
      permissions: customPerms,
    });
    const derived = deriveProfilePermissions(
      multiFamilyProfile,
      'uid_cg_editor',
      'caregiver',
      conn
    );
    assert.equal(derived.canViewSchedules, true);
    assert.equal(derived.canEditMedications, true);
    assert.equal(derived.canViewRecords, false);
    assert.equal(derived.canEditRecords, false);
    assert.equal(derived.canViewAppointments, false);
    assert.equal(derived.canManageAppointments, false);
  });

  it('denies write escalation when editorCaregiverIds is missing on a legacy profile', () => {
    const legacyProfile: CareProfile = {
      id: 'cp_legacy',
      parentName: 'Legacy Parent',
      age: 72,
      relationLabel: 'Father',
      parentUid: '',
      ownerUid: 'uid_legacy_cg',
      caregiverIds: ['uid_legacy_cg'],
      bloodGroup: '',
      gracePeriodMinutes: 30,
      lastInviteCode: '',
    };
    const conn = makeConnection('uid_legacy_cg', {
      profileId: 'cp_legacy',
      permission: 'manage',
      permissions: { ...DEFAULT_MANAGE_PERMISSIONS },
    });
    const perms = deriveProfilePermissions(legacyProfile, 'uid_legacy_cg', 'caregiver', conn);
    // Read allowed only via approved complete 6-flag connection; write denied without explicit editorCaregiverIds
    assert.equal(perms.canViewSchedules, true);
    assert.equal(perms.canEditMedications, false);
    assert.equal(perms.canEditRecords, false);
    assert.equal(perms.canManageAppointments, false);
    assert.equal(perms.canManageCare, false);
    assert.equal(perms.permissionSummary, 'view');
  });

  it('denies access to unrelated authenticated users outside the family care circle', () => {
    const outsiderPerms = deriveProfilePermissions(
      multiFamilyProfile,
      'uid_stranger',
      'caregiver',
      makeConnection('uid_stranger', { permissions: { ...DEFAULT_MANAGE_PERMISSIONS } })
    );
    assert.equal(outsiderPerms.isParentOnProfile, false);
    assert.equal(outsiderPerms.isCaregiverOnProfile, false);
    assert.equal(outsiderPerms.canManageCare, false);
    assert.equal(outsiderPerms.canViewAppointments, false);
    assert.equal(outsiderPerms.permissionSummary, 'none');
  });

  it('supports granular member list updates, permission flags, and clean revocation', () => {
    const flags = deriveConnectionFlags({
      viewSchedules: true,
      editMedications: false,
      viewRecords: true,
      editRecords: false,
      viewAppointments: true,
      manageAppointments: true,
    });
    assert.equal(flags.isEditor, true);
    assert.equal(flags.permission, 'manage');

    const approvedThird = computeUpdatedMemberLists(multiFamilyProfile, 'uid_cg_third', {
      type: 'approve',
      permission: 'view',
    });
    assert.deepEqual(approvedThird.caregiverIds, [
      'uid_cg_editor',
      'uid_cg_viewer',
      'uid_cg_stale_revoked',
      'uid_cg_third',
    ]);
    assert.deepEqual(approvedThird.editorCaregiverIds, ['uid_cg_editor']);

    const promotedProfile: CareProfile = {
      ...multiFamilyProfile,
      ...approvedThird,
    };
    const promoted = computeUpdatedMemberLists(promotedProfile, 'uid_cg_third', {
      type: 'set_granular',
      permissions: {
        viewSchedules: true,
        editMedications: true,
        viewRecords: false,
        editRecords: false,
        viewAppointments: false,
        manageAppointments: false,
      },
    });
    assert.deepEqual(promoted.editorCaregiverIds, ['uid_cg_editor', 'uid_cg_third']);

    const revoked = computeUpdatedMemberLists(
      { ...promotedProfile, ...promoted },
      'uid_cg_third',
      { type: 'revoke' }
    );
    assert.equal(revoked.caregiverIds.includes('uid_cg_third'), false);
    assert.equal(revoked.editorCaregiverIds.includes('uid_cg_third'), false);
  });
});
