import {
  canGrantRole,
  canManageInvitations,
  canManageMember,
  hasRoleAtLeast,
  inviteMemberInputSchema,
  ROLES,
  type Role,
  type WorkspaceMemberItem,
} from '@devflow/shared';
import { MailPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ErrorState } from '../../components/ErrorState';
import { Alert } from '../../components/ui/Alert';
import { Avatar } from '../../components/ui/Avatar';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { SelectField, TextField } from '../../components/ui/Field';
import { LoadingBlock } from '../../components/ui/Spinner';
import { PageHeader } from '../../layouts/AppShell';
import { errorMessage } from '../../lib/api/client';
import { cardClass } from '../../lib/styles';
import { useForm } from '../../lib/use-form';
import { useSession } from '../auth/use-session';
import { useCurrentWorkspace } from './current-workspace';
import { ROLE_LABELS } from './roles';
import {
  useChangeRole,
  useInvitations,
  useInvite,
  useMembers,
  useRemoveMember,
  useRevokeInvitation,
} from './workspaces-api';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

function MemberRow({
  member,
  myRole,
  isMe,
  workspaceId,
  onRemove,
}: {
  member: WorkspaceMemberItem;
  myRole: Role;
  isMe: boolean;
  workspaceId: string;
  onRemove: (member: WorkspaceMemberItem) => void;
}) {
  const changeRole = useChangeRole(workspaceId);
  // Mirrors the server: others need rank (or ownership); yourself, only stepping down.
  const roleChoices = ROLES.filter((role) =>
    isMe
      ? !hasRoleAtLeast(role, member.role) || role === member.role
      : canManageMember(myRole, member.role) && canGrantRole(myRole, role),
  );
  const canChangeRole = roleChoices.length > 1;
  const canRemove = isMe || canManageMember(myRole, member.role);

  return (
    <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Avatar name={member.name} id={member.userId} />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">
            {member.name}
            {isMe && <span className="ml-1.5 font-normal text-neutral-500">(you)</span>}
          </p>
          <p className="truncate text-sm text-neutral-500 dark:text-neutral-400">{member.email}</p>
        </div>
      </div>
      <div className="flex items-center gap-2 sm:justify-end">
        <span className="hidden text-xs whitespace-nowrap text-neutral-500 lg:inline">
          Joined {dateFormat.format(new Date(member.joinedAt))}
        </span>
        {canChangeRole ? (
          <SelectField
            label={`Role of ${member.name}`}
            hideLabel
            className="w-32"
            value={member.role}
            disabled={changeRole.isPending}
            onChange={(e) =>
              changeRole.mutate({ userId: member.userId, role: e.target.value as Role })
            }
          >
            {roleChoices.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </SelectField>
        ) : (
          <Badge>{ROLE_LABELS[member.role]}</Badge>
        )}
        {canRemove && (
          <Button variant="ghost" size="sm" onClick={() => onRemove(member)}>
            {isMe ? 'Leave' : 'Remove'}
          </Button>
        )}
      </div>
      {changeRole.isError && (
        <p role="alert" className="text-sm text-red-600 sm:basis-full dark:text-red-400">
          {errorMessage(changeRole.error)}
        </p>
      )}
    </li>
  );
}

function InviteDialog({
  open,
  onClose,
  workspaceId,
  myRole,
}: {
  open: boolean;
  onClose: () => void;
  workspaceId: string;
  myRole: Role;
}) {
  const invite = useInvite(workspaceId);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useForm(inviteMemberInputSchema, { email: '', role: 'MEMBER' });
  const grantable = ROLES.filter((role) => canGrantRole(myRole, role));

  const close = () => {
    setSentTo(null);
    form.setValues({ email: '', role: 'MEMBER' });
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Invite a teammate"
      description="They'll get an email with a link to join. Links expire after 7 days."
    >
      {sentTo && (
        <Alert tone="success" className="mb-4">
          Invitation sent to <strong>{sentTo}</strong>.
        </Alert>
      )}
      <form
        noValidate
        className="space-y-4"
        onSubmit={form.handleSubmit(async (data) => {
          await invite.mutateAsync(data);
          setSentTo(data.email);
          form.setValues({ email: '', role: data.role });
        })}
      >
        {form.formError && <Alert tone="error">{form.formError}</Alert>}
        <TextField label="Email" type="email" autoFocus {...form.field('email')} />
        <SelectField label="Role" {...form.field('role')}>
          {grantable.map((role) => (
            <option key={role} value={role}>
              {ROLE_LABELS[role]}
            </option>
          ))}
        </SelectField>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={close}>
            Done
          </Button>
          <Button type="submit" loading={form.submitting}>
            Send invitation
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function PendingInvitations({ workspaceId }: { workspaceId: string }) {
  const invitations = useInvitations(workspaceId, true);
  const revoke = useRevokeInvitation(workspaceId);

  if (invitations.isPending) return <LoadingBlock label="Loading invitations" />;
  if (invitations.isError) {
    return <ErrorState error={invitations.error} onRetry={() => void invitations.refetch()} />;
  }
  if (invitations.data.length === 0) {
    return <p className="px-4 py-6 text-sm text-neutral-500">No pending invitations.</p>;
  }
  return (
    <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
      {invitations.data.map((inv) => (
        <li key={inv.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{inv.email}</p>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              {ROLE_LABELS[inv.role]} Â· invited by {inv.invitedBy.name} Â· expires{' '}
              {dateFormat.format(new Date(inv.expiresAt))}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            loading={revoke.isPending && revoke.variables === inv.id}
            onClick={() => revoke.mutate(inv.id)}
          >
            Revoke
          </Button>
        </li>
      ))}
    </ul>
  );
}

export function MembersPage() {
  const workspace = useCurrentWorkspace();
  const session = useSession();
  const navigate = useNavigate();
  const members = useMembers(workspace.id);
  const remove = useRemoveMember(workspace.id);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [removing, setRemoving] = useState<WorkspaceMemberItem | null>(null);
  const canInvite = canManageInvitations(workspace.role);
  const myId = session?.user.id;
  const leaving = removing?.userId === myId;

  const list = members.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <>
      <PageHeader
        title="Members"
        description={`People who can see and work in ${workspace.name}.`}
        actions={
          canInvite && (
            <Button
              icon={<MailPlus className="size-4" aria-hidden />}
              onClick={() => setInviteOpen(true)}
            >
              Invite
            </Button>
          )
        }
      />
      <div className="space-y-8 px-4 py-6 sm:px-8">
        <section aria-labelledby="members-heading">
          <h2 id="members-heading" className="sr-only">
            Current members
          </h2>
          {members.isPending ? (
            <LoadingBlock label="Loading members" />
          ) : members.isError ? (
            <ErrorState error={members.error} onRetry={() => void members.refetch()} />
          ) : list.length === 0 ? (
            <EmptyState icon={<Users className="size-6" />} title="No members yet" />
          ) : (
            <div className={cardClass}>
              <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {list.map((member) => (
                  <MemberRow
                    key={member.id}
                    member={member}
                    myRole={workspace.role}
                    isMe={member.userId === myId}
                    workspaceId={workspace.id}
                    onRemove={setRemoving}
                  />
                ))}
              </ul>
              {members.hasNextPage && (
                <div className="border-t border-neutral-200 p-2 text-center dark:border-neutral-800">
                  <Button
                    variant="ghost"
                    size="sm"
                    loading={members.isFetchingNextPage}
                    onClick={() => void members.fetchNextPage()}
                  >
                    Load more
                  </Button>
                </div>
              )}
            </div>
          )}
        </section>

        {canInvite && (
          <section aria-labelledby="invitations-heading">
            <h2 id="invitations-heading" className="mb-2 text-sm font-semibold">
              Pending invitations
            </h2>
            <div className={cardClass}>
              <PendingInvitations workspaceId={workspace.id} />
            </div>
          </section>
        )}
      </div>

      <InviteDialog
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        workspaceId={workspace.id}
        myRole={workspace.role}
      />
      <Dialog
        open={removing !== null}
        onClose={() => {
          setRemoving(null);
          remove.reset();
        }}
        title={leaving ? `Leave ${workspace.name}?` : `Remove ${removing?.name ?? ''}?`}
        description={
          leaving
            ? 'You will lose access to its projects and tasks until someone invites you again.'
            : 'They will lose access immediately. Their comments and the tasks they reported stay; tasks assigned to them become unassigned.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={() => {
                if (!removing) return;
                remove.mutate(removing.userId, {
                  onSuccess: () => {
                    setRemoving(null);
                    if (leaving) void navigate('/', { replace: true });
                  },
                });
              }}
            >
              {leaving ? 'Leave workspace' : 'Remove member'}
            </Button>
          </>
        }
      >
        {remove.isError && <Alert tone="error">{errorMessage(remove.error)}</Alert>}
      </Dialog>
    </>
  );
}
