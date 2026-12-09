export interface RepoPermissions {
  admin: boolean;
  maintain: boolean;
  push: boolean;
  triage: boolean;
  pull: boolean;
  canEditLabels: boolean;
  canEditIssueType: boolean;
  canLockIssue: boolean;
  canEditAssignees: boolean;
  canManageItemState: boolean;
  canManageMilestones: boolean;
  canEditMilestone: boolean;
}

type RepoPermissionsSource = Partial<Record<keyof RepoPermissions, unknown>> | null | undefined;

export function normalizeRepoPermissions(source: RepoPermissionsSource): RepoPermissions {
  const admin = Boolean(source?.admin);
  const maintain = Boolean(source?.maintain);
  const push = Boolean(source?.push);
  const triage = Boolean(source?.triage);
  const canPush = admin || maintain || push;
  const canTriage = canPush || triage;

  return {
    admin,
    maintain,
    push,
    triage,
    pull: Boolean(source?.pull),
    canEditLabels: Boolean(source?.canEditLabels),
    canEditIssueType: Boolean(source?.canEditIssueType),
    canLockIssue: Boolean(source?.canLockIssue),
    canEditAssignees: Boolean(source?.canEditAssignees || canTriage),
    canManageItemState: Boolean(source?.canManageItemState || canTriage),
    canManageMilestones: Boolean(source?.canManageMilestones || canPush),
    canEditMilestone: Boolean(source?.canEditMilestone || canTriage),
  };
}

export function createEmptyRepoPermissions(): RepoPermissions {
  return normalizeRepoPermissions(null);
}
