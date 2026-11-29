import { Navigate, Outlet, type RouteObject } from 'react-router';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { ProjectsPage } from '../features/projects/ProjectsPage';
import { TaskRedirect } from '../features/tasks/TaskRedirect';
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage';
import { RedirectIfSignedIn, RequireAuth } from '../features/auth/guards';
import { LoginPage } from '../features/auth/LoginPage';
import { RegisterPage } from '../features/auth/RegisterPage';
import { ResetPasswordPage } from '../features/auth/ResetPasswordPage';
import { CreateWorkspacePage } from '../features/workspaces/CreateWorkspacePage';
import { HomeRedirect } from '../features/workspaces/HomeRedirect';
import { InvitePage } from '../features/workspaces/InvitePage';
import { MembersPage } from '../features/workspaces/MembersPage';
import { SettingsPage } from '../features/workspaces/SettingsPage';
import { WorkspaceLayout } from '../features/workspaces/WorkspaceLayout';
import { LoadingBlock } from '../components/ui/Spinner';
import { NotFoundPage, RouteErrorPage } from './NotFoundPage';

export const routes: RouteObject[] = [
  {
    element: <Outlet />,
    errorElement: <RouteErrorPage />,
    children: [
      {
        element: <RedirectIfSignedIn />,
        children: [
          { path: 'login', element: <LoginPage /> },
          { path: 'register', element: <RegisterPage /> },
        ],
      },
      { path: 'forgot-password', element: <ForgotPasswordPage /> },
      { path: 'reset-password', element: <ResetPasswordPage /> },
      // Public: shows the invitation, then asks to sign in or accept.
      { path: 'invite', element: <InvitePage /> },
      {
        element: <RequireAuth />,
        children: [
          { index: true, element: <HomeRedirect /> },
          { path: 'new', element: <CreateWorkspacePage /> },
          {
            path: 'w/:slug',
            element: <WorkspaceLayout />,
            children: [
              { index: true, element: <Navigate to="dashboard" replace /> },
              { path: 'dashboard', element: <DashboardPage /> },
              {
                path: 'search',
                lazy: async () => ({
                  Component: (await import('../features/search/SearchPage')).SearchPage,
                }),
                HydrateFallback: () => <LoadingBlock label="Loading search" />,
              },
              { path: 'tasks/:taskId', element: <TaskRedirect /> },
              { path: 'projects', element: <ProjectsPage /> },
              {
                path: 'projects/:projectId',
                // Loaded on demand: drag-and-drop is only needed on the board.
                lazy: async () => ({
                  Component: (await import('../features/tasks/BoardPage')).BoardPage,
                }),
                HydrateFallback: () => <LoadingBlock label="Loading board" />,
              },
              { path: 'members', element: <MembersPage /> },
              { path: 'settings', element: <SettingsPage /> },
            ],
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
