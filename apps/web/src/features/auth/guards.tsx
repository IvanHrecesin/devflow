import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router';
import { safeNext } from '../../lib/safe-next';
import { useSession } from './use-session';

/** Signed-out visitors are sent to sign in, then brought back. */
export function RequireAuth() {
  const session = useSession();
  const location = useLocation();
  if (!session) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  return <Outlet />;
}

/** Sign-in and registration pages are skipped when already signed in. */
export function RedirectIfSignedIn() {
  const session = useSession();
  const [params] = useSearchParams();
  if (session) return <Navigate to={safeNext(params.get('next'))} replace />;
  return <Outlet />;
}
