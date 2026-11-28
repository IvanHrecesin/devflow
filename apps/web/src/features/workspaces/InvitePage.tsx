import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ErrorState } from '../../components/ErrorState';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { LoadingBlock } from '../../components/ui/Spinner';
import { errorMessage, isApiError } from '../../lib/api/client';
import { session as sessionStorage, STORAGE_KEYS } from '../../lib/storage';
import { linkClass } from '../../lib/styles';
import { authApi } from '../auth/auth-api';
import { AuthLayout } from '../auth/AuthLayout';
import { useSession } from '../auth/use-session';
import { withArticle } from './roles';
import { useAcceptInvitation, useInvitationPreview } from './workspaces-api';

/**
 * The emailed link is `/invite#token=…`. The token is moved out of the URL
 * at once (kept for this tab only), so it survives the detour through
 * sign-in or registration without lingering in history.
 */
function takeToken(): string {
  const fromHash = new URLSearchParams(window.location.hash.slice(1)).get('token');
  if (fromHash) {
    sessionStorage.set(STORAGE_KEYS.pendingInvite, fromHash);
    window.history.replaceState(null, '', window.location.pathname);
    return fromHash;
  }
  return sessionStorage.get(STORAGE_KEYS.pendingInvite) ?? '';
}

export function InvitePage() {
  const [token] = useState(takeToken);
  const session = useSession();
  const navigate = useNavigate();
  const preview = useInvitationPreview(token);
  const accept = useAcceptInvitation();

  if (!token) {
    return (
      <AuthLayout title="Invitation link missing">
        <Alert tone="error">Open the link from your invitation email again.</Alert>
      </AuthLayout>
    );
  }
  if (preview.isPending) {
    return (
      <AuthLayout title="Checking your invitation">
        <LoadingBlock label="Checking" />
      </AuthLayout>
    );
  }
  if (preview.isError) {
    const expired = isApiError(preview.error) && preview.error.status === 404;
    return (
      <AuthLayout title={expired ? 'This invitation has expired' : 'Could not open invitation'}>
        {expired ? (
          <Alert tone="error">
            It may have been used, revoked or replaced by a newer one. Ask the person who invited
            you to send a new invitation.
          </Alert>
        ) : (
          <ErrorState error={preview.error} onRetry={() => void preview.refetch()} />
        )}
      </AuthLayout>
    );
  }

  const invitation = preview.data;
  const wrongAccount = session && session.user.email !== invitation.email;
  const next = encodeURIComponent('/invite');
  const email = encodeURIComponent(invitation.email);

  return (
    <AuthLayout
      title={`Join ${invitation.workspace.name}`}
      subtitle={
        <>
          {invitation.invitedBy.name} invited <strong>{invitation.email}</strong> to join as{' '}
          {withArticle(invitation.role)}.
        </>
      }
    >
      {!session ? (
        <div className="space-y-3">
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Sign in or create an account with {invitation.email} to accept.
          </p>
          <Link
            to={`/register?next=${next}&email=${email}`}
            className="flex h-9 w-full items-center justify-center rounded-md bg-accent-600 text-sm font-medium text-white hover:bg-accent-700"
          >
            Create account
          </Link>
          <Link
            to={`/login?next=${next}&email=${email}`}
            className="flex h-9 w-full items-center justify-center rounded-md border border-neutral-300 text-sm font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            I already have an account
          </Link>
        </div>
      ) : wrongAccount ? (
        <div className="space-y-4">
          <Alert tone="error">
            You are signed in as <strong>{session.user.email}</strong>, but this invitation is for{' '}
            <strong>{invitation.email}</strong>.
          </Alert>
          <Button
            variant="secondary"
            className="w-full"
            onClick={() =>
              void authApi.logout().then(() => navigate(`/login?next=${next}&email=${email}`))
            }
          >
            Sign in with a different account
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {accept.isError && <Alert tone="error">{errorMessage(accept.error)}</Alert>}
          <Button
            className="w-full"
            loading={accept.isPending}
            onClick={() =>
              accept.mutate(token, {
                onSuccess: ({ workspace }) => {
                  sessionStorage.remove(STORAGE_KEYS.pendingInvite);
                  void navigate(`/w/${workspace.slug}`, { replace: true });
                },
              })
            }
          >
            Accept and join
          </Button>
          <Link to="/" className={`block text-center text-sm ${linkClass}`}>
            Not now
          </Link>
        </div>
      )}
    </AuthLayout>
  );
}
