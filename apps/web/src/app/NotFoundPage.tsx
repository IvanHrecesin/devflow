import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { Logo } from '../components/Logo';
import { linkClass } from '../lib/styles';

function Frame({ title, body }: { title: string; body: string }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 text-center">
      <Logo className="mb-8" />
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 max-w-sm text-sm text-neutral-500 dark:text-neutral-400">{body}</p>
      <Link to="/" className={`mt-6 text-sm ${linkClass}`}>
        Go to DevFlow
      </Link>
    </main>
  );
}

export function NotFoundPage() {
  return <Frame title="Page not found" body="The link may be broken, or the page was moved." />;
}

/** Last-resort boundary for errors thrown while rendering a route. */
export function RouteErrorPage() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;
  return (
    <Frame
      title="Something went wrong"
      body="An unexpected error stopped this page from loading. Reload to try again."
    />
  );
}
