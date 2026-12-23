import {
  BLUEPRINT_LIMITS,
  CareConnection,
  CarePermission,
  CareProfile,
  GranularPermissions,
  UserRole,
} from '../types/care';

export const DEFAULT_VIEW_PERMISSIONS: GranularPermissions = {
  viewSchedules: true,
  editMedications: false,
  viewRecords: true,
  editRecords: false,
  viewAppointments: true,
  manageAppointments: false,
};

export const DEFAULT_MANAGE_PERMISSIONS: GranularPermissions = {
  viewSchedules: true,
  editMedications: true,
  viewRecords: true,
  editRecords: true,
  viewAppointments: true,
  manageAppointments: true,
};

export const EMPTY_PERMISSIONS: GranularPermissions = {
  viewSchedules: false,
  editMedications: false,
  viewRecords: false,
  editRecords: false,
  viewAppointments: false,
  manageAppointments: false,
};

export function hasCompleteGranularPermissions(
  perms: unknown
): perms is GranularPermissions {
  if (!perms || typeof perms !== 'object') return false;
  const p = perms as Record<string, unknown>;
  return (
    typeof p.viewSchedules === 'boolean' &&
    typeof p.editMedications === 'boolean' &&
    typeof p.viewRecords === 'boolean' &&
    typeof p.editRecords === 'boolean' &&
    typeof p.viewAppointments === 'boolean' &&
    typeof p.manageAppointments === 'boolean'
  );
}

export function defaultGranularPermissionsFor(permission: CarePermission): GranularPermissions {
  return permission === 'manage'
    ? { ...DEFAULT_MANAGE_PERMISSIONS }
    : { ...DEFAULT_VIEW_PERMISSIONS };
}

export function deriveConnectionFlags(perms: GranularPermissions): {
  permission: CarePermission;
  isEditor: boolean;
} {
  const isEditor = Boolean(
    perms.editMedications || perms.editRecords || perms.manageAppointments
  );
  return {
    permission: isEditor ? 'manage' : 'view',
    isEditor,
  };
}

/**
 * Resolves explicit granular permissions from an approved connection document.
 * Zero legacy fallbacks: missing connection, non-approved status, or incomplete permissions map
 * strictly yields all-false permissions.
 */
export function resolveConnectionGranularPermissions(
  conn?: CareConnection | null
): GranularPermissions {
  if (!conn || conn.status !== 'approved' || !hasCompleteGranularPermissions(conn.permissions)) {
    return { ...EMPTY_PERMISSIONS };
  }
  return {
    viewSchedules: conn.permissions.viewSchedules,
    editMedications: conn.permissions.editMedications,
    viewRecords: conn.permissions.viewRecords,
    editRecords: conn.permissions.editRecords,
    viewAppointments: conn.permissions.viewAppointments,
    manageAppointments: conn.permissions.manageAppointments,
  };
}

export interface DerivedProfilePermissions {
  accountProfileRole: UserRole;
  isParentOnProfile: boolean;
  isCaregiverOnProfile: boolean;
  isEditorCaregiverOnProfile: boolean;
  canManageCare: boolean;
  isReadOnlyCaregiver: boolean;
  canViewSchedules: boolean;
  canEditMedications: boolean;
  canViewRecords: boolean;
  canEditRecords: boolean;
  canViewAppointments: boolean;
  canManageAppointments: boolean;
  granularPermissions: GranularPermissions;
  permissionSummary: 'owner_parent' | 'manage' | 'view' | 'none';
}

const NO_ACCESS_BASE = {
  isParentOnProfile: false,
  isCaregiverOnProfile: false,
  isEditorCaregiverOnProfile: false,
  canManageCare: false,
  isReadOnlyCaregiver: false,
  canViewSchedules: false,
  canEditMedications: false,
  canViewRecords: false,
  canEditRecords: false,
  canViewAppointments: false,
  canManageAppointments: false,
  granularPermissions: EMPTY_PERMISSIONS,
  permissionSummary: 'none' as const,
};

/**
 * Strict zero-fallback role & granular permission derivation for a care profile.
 * Caregiver access requires:
 * 1. User UID present in profile.caregiverIds
 * 2. Existing CareConnection document with status === 'approved'
 * 3. Complete 6-flag GranularPermissions map on that connection
 * 4. For write flags (editMedications, editRecords, manageAppointments), UID also in explicit profile.editorCaregiverIds
 */
export function deriveProfilePermissions(
  profile: CareProfile | null,
  userUid: string | null | undefined,
  fallbackAccountRole?: UserRole,
  userConnection?: CareConnection | null
): DerivedProfilePermissions {
  if (!userUid || !profile) {
    return {
      accountProfileRole: fallbackAccountRole || (profile ? 'caregiver' : 'parent'),
      ...NO_ACCESS_BASE,
      granularPermissions: { ...EMPTY_PERMISSIONS },
    };
  }

  const isParentOnProfile = profile.parentUid === userUid;
  const isCaregiverInList =
    Array.isArray(profile.caregiverIds) && profile.caregiverIds.includes(userUid);
  const hasExplicitEditorList = Array.isArray(profile.editorCaregiverIds);
  const isEditorInProfile =
    isCaregiverInList &&
    hasExplicitEditorList &&
    profile.editorCaregiverIds!.includes(userUid);

  const accountProfileRole: UserRole = isParentOnProfile
    ? 'parent'
    : isCaregiverInList
    ? 'caregiver'
    : fallbackAccountRole || 'caregiver';

  if (isParentOnProfile) {
    return {
      accountProfileRole,
      isParentOnProfile: true,
      isCaregiverOnProfile: false,
      isEditorCaregiverOnProfile: false,
      canManageCare: true,
      isReadOnlyCaregiver: false,
      canViewSchedules: true,
      canEditMedications: true,
      canViewRecords: true,
      canEditRecords: true,
      canViewAppointments: true,
      canManageAppointments: true,
      granularPermissions: { ...DEFAULT_MANAGE_PERMISSIONS },
      permissionSummary: 'owner_parent',
    };
  }

  if (
    !isCaregiverInList ||
    !userConnection ||
    userConnection.status !== 'approved' ||
    !hasCompleteGranularPermissions(userConnection.permissions)
  ) {
    return {
      accountProfileRole,
      ...NO_ACCESS_BASE,
      granularPermissions: { ...EMPTY_PERMISSIONS },
    };
  }

  const granular = resolveConnectionGranularPermissions(userConnection);
  const canEditMedications = isEditorInProfile && granular.editMedications;
  const canEditRecords = isEditorInProfile && granular.editRecords;
  const canManageAppointments = isEditorInProfile && granular.manageAppointments;
  const effectiveEditor = Boolean(
    canEditMedications || canEditRecords || canManageAppointments
  );

  return {
    accountProfileRole,
    isParentOnProfile: false,
    isCaregiverOnProfile: true,
    isEditorCaregiverOnProfile: effectiveEditor,
    canManageCare: effectiveEditor,
    isReadOnlyCaregiver: !effectiveEditor,
    canViewSchedules: granular.viewSchedules,
    canEditMedications,
    canViewRecords: granular.viewRecords,
    canEditRecords,
    canViewAppointments: granular.viewAppointments,
    canManageAppointments,
    granularPermissions: {
      viewSchedules: granular.viewSchedules,
      editMedications: canEditMedications,
      viewRecords: granular.viewRecords,
      editRecords: canEditRecords,
      viewAppointments: granular.viewAppointments,
      manageAppointments: canManageAppointments,
    },
    permissionSummary: effectiveEditor ? 'manage' : 'view',
  };
}

export function computeUpdatedMemberLists(
  profile: CareProfile,
  caregiverUid: string,
  action:
    | { type: 'approve' | 'set_permission'; permission: CarePermission }
    | { type: 'set_granular'; permissions: GranularPermissions }
    | { type: 'revoke' }
): { caregiverIds: string[]; editorCaregiverIds: string[] } {
  const baseCaregivers = Array.isArray(profile.caregiverIds) ? profile.caregiverIds : [];
  const baseEditors = Array.isArray(profile.editorCaregiverIds)
    ? profile.editorCaregiverIds
    : [];

  if (action.type === 'revoke') {
    return {
      caregiverIds: baseCaregivers.filter((id) => id !== caregiverUid),
      editorCaregiverIds: baseEditors.filter((id) => id !== caregiverUid),
    };
  }

  const nextCaregivers = baseCaregivers.includes(caregiverUid)
    ? [...baseCaregivers]
    : [...baseCaregivers, caregiverUid].slice(0, BLUEPRINT_LIMITS.CAREGIVER_MAX);

  let nextEditors = baseEditors.filter((id) => id !== caregiverUid);
  const shouldBeEditor =
    action.type === 'set_granular'
      ? deriveConnectionFlags(action.permissions).isEditor
      : action.permission === 'manage';

  if (shouldBeEditor) {
    nextEditors = [...nextEditors, caregiverUid].slice(0, BLUEPRINT_LIMITS.CAREGIVER_MAX);
  }

  return {
    caregiverIds: nextCaregivers,
    editorCaregiverIds: nextEditors,
  };
}
