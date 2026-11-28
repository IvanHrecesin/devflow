// The rules live in @devflow/shared so the web app hides exactly what the API forbids.
export {
  hasRoleAtLeast,
  canEditWorkspace,
  canDeleteWorkspace,
  canManageInvitations,
  canGrantRole,
  canEditProject,
  canDeleteTask,
  canManageLabels,
  canManageMember,
} from '@devflow/shared';
