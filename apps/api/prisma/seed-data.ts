import type { Priority, ProjectStatus, Role, TaskStatus } from '../src/generated/prisma/enums.js';

/**
 * Demo content for local development. Every demo account shares one password,
 * documented in the README. Never used outside development.
 */
export const DEMO_PASSWORD = 'devflow-demo';

export const DEMO_USERS = [
  { key: 'ava', email: 'ava@devflow.dev', name: 'Ava Chen' },
  { key: 'marcus', email: 'marcus@devflow.dev', name: 'Marcus Reid' },
  { key: 'priya', email: 'priya@devflow.dev', name: 'Priya Natarajan' },
  { key: 'leo', email: 'leo@devflow.dev', name: 'Leo Okafor' },
  { key: 'sofia', email: 'sofia@devflow.dev', name: 'Sofia Lindqvist' },
] as const;

export type DemoUserKey = (typeof DEMO_USERS)[number]['key'];

export const ACME = {
  slug: 'acme',
  name: 'Acme Product',
  owner: 'ava' as DemoUserKey,
  members: [
    { user: 'ava', role: 'OWNER' },
    { user: 'marcus', role: 'ADMIN' },
    { user: 'priya', role: 'MEMBER' },
    { user: 'leo', role: 'MEMBER' },
    { user: 'sofia', role: 'MEMBER' },
  ] satisfies { user: DemoUserKey; role: Role }[],
};

/** A second workspace Ava does not belong to — handy for checking isolation. */
export const NORTHWIND = {
  slug: 'northwind',
  name: 'Northwind Labs',
  owner: 'leo' as DemoUserKey,
  members: [{ user: 'leo', role: 'OWNER' }] satisfies { user: DemoUserKey; role: Role }[],
};

export const LABELS = [
  { name: 'bug', color: '#ef4444' },
  { name: 'feature', color: '#6366f1' },
  { name: 'design', color: '#ec4899' },
  { name: 'infra', color: '#f59e0b' },
  { name: 'docs', color: '#10b981' },
  { name: 'tech-debt', color: '#64748b' },
] as const;

export type LabelName = (typeof LABELS)[number]['name'];

export interface DemoTask {
  title: string;
  description?: string;
  status: TaskStatus;
  priority: Priority;
  assignee?: DemoUserKey;
  reporter: DemoUserKey;
  /** Days from today; negative means overdue (unless done). */
  due?: number;
  estimate?: number;
  labels?: LabelName[];
  comments?: { author: DemoUserKey; body: string }[];
}

export interface DemoProject {
  key: string;
  name: string;
  description: string;
  status: ProjectStatus;
  /** Days from today. */
  start?: number;
  target?: number;
  archived?: boolean;
  lead: DemoUserKey;
  members: DemoUserKey[];
  tasks: DemoTask[];
}

export const ACME_PROJECTS: DemoProject[] = [
  {
    key: 'WEB',
    name: 'Web App Redesign',
    description:
      'Refresh the customer-facing web app: new navigation, faster dashboard, dark mode.',
    status: 'ACTIVE',
    start: -30,
    target: 25,
    lead: 'ava',
    members: ['ava', 'marcus', 'priya', 'sofia'],
    tasks: [
      {
        title: 'Audit current navigation and collect usability findings',
        status: 'DONE',
        priority: 'MEDIUM',
        assignee: 'sofia',
        reporter: 'ava',
        due: -20,
        estimate: 3,
        labels: ['design'],
      },
      {
        title: 'Design new sidebar with collapsible sections',
        description: 'Cover desktop, tablet and mobile breakpoints. Include keyboard focus states.',
        status: 'DONE',
        priority: 'HIGH',
        assignee: 'sofia',
        reporter: 'ava',
        due: -12,
        estimate: 5,
        labels: ['design', 'feature'],
        comments: [
          { author: 'ava', body: 'Looks great. Can we keep the workspace switcher at the top?' },
          { author: 'sofia', body: 'Yes — moved it above the search field in v3 of the mockup.' },
        ],
      },
      {
        title: 'Implement design tokens for light and dark themes',
        status: 'IN_REVIEW',
        priority: 'HIGH',
        assignee: 'priya',
        reporter: 'sofia',
        due: 2,
        estimate: 5,
        labels: ['feature'],
        comments: [{ author: 'marcus', body: 'Left a few notes on contrast for muted text.' }],
      },
      {
        title: 'Build responsive app shell',
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        assignee: 'priya',
        reporter: 'ava',
        due: 5,
        estimate: 8,
        labels: ['feature'],
      },
      {
        title: 'Dashboard loads slowly for large workspaces',
        description:
          'p95 load time is ~4s for workspaces with more than 2k tasks. Profile the aggregate queries.',
        status: 'IN_PROGRESS',
        priority: 'URGENT',
        assignee: 'marcus',
        reporter: 'ava',
        due: -2,
        estimate: 5,
        labels: ['bug'],
        comments: [
          {
            author: 'marcus',
            body: 'The status breakdown query is doing a sequential scan. Adding an index.',
          },
        ],
      },
      {
        title: 'Keyboard shortcuts for board navigation',
        status: 'TODO',
        priority: 'MEDIUM',
        assignee: 'priya',
        reporter: 'marcus',
        due: 12,
        estimate: 3,
        labels: ['feature'],
      },
      {
        title: 'Empty states for projects, board and search',
        status: 'TODO',
        priority: 'LOW',
        assignee: 'sofia',
        reporter: 'ava',
        due: 14,
        estimate: 2,
        labels: ['design'],
      },
      {
        title: 'Fix focus ring clipped inside task cards',
        status: 'TODO',
        priority: 'MEDIUM',
        assignee: 'priya',
        reporter: 'sofia',
        due: -4,
        estimate: 1,
        labels: ['bug'],
      },
      {
        title: 'Write migration guide for the new navigation',
        status: 'BACKLOG',
        priority: 'LOW',
        reporter: 'ava',
        estimate: 2,
        labels: ['docs'],
      },
      {
        title: 'Replace legacy date picker',
        status: 'BACKLOG',
        priority: 'NONE',
        reporter: 'marcus',
        labels: ['tech-debt'],
      },
      {
        title: 'User avatar upload',
        status: 'BACKLOG',
        priority: 'LOW',
        reporter: 'sofia',
        estimate: 3,
        labels: ['feature'],
      },
    ],
  },
  {
    key: 'API',
    name: 'Public API v2',
    description: 'Versioned REST API with token auth, rate limits and complete reference docs.',
    status: 'ACTIVE',
    start: -45,
    target: 40,
    lead: 'marcus',
    members: ['marcus', 'leo', 'priya', 'ava'],
    tasks: [
      {
        title: 'Define resource naming and versioning conventions',
        status: 'DONE',
        priority: 'HIGH',
        assignee: 'marcus',
        reporter: 'marcus',
        due: -30,
        estimate: 2,
        labels: ['docs'],
      },
      {
        title: 'Personal access tokens',
        description: 'Scoped tokens, shown once on creation, revocable from settings.',
        status: 'DONE',
        priority: 'HIGH',
        assignee: 'leo',
        reporter: 'marcus',
        due: -9,
        estimate: 8,
        labels: ['feature'],
      },
      {
        title: 'Per-token rate limiting',
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        assignee: 'leo',
        reporter: 'marcus',
        due: 3,
        estimate: 5,
        labels: ['infra', 'feature'],
        comments: [
          {
            author: 'leo',
            body: 'Going with a sliding window in Postgres first; Redis if we need it.',
          },
          { author: 'marcus', body: 'Agreed, keep the dependency footprint small for now.' },
        ],
      },
      {
        title: 'Webhooks for task events',
        status: 'TODO',
        priority: 'MEDIUM',
        assignee: 'leo',
        reporter: 'ava',
        due: 18,
        estimate: 8,
        labels: ['feature'],
      },
      {
        title: 'Pagination returns duplicate items under concurrent writes',
        description:
          'Offset pagination skips/duplicates rows. Switch list endpoints to cursor pagination.',
        status: 'TODO',
        priority: 'URGENT',
        assignee: 'marcus',
        reporter: 'priya',
        due: -1,
        estimate: 3,
        labels: ['bug'],
      },
      {
        title: 'Generate OpenAPI reference from Zod schemas',
        status: 'IN_REVIEW',
        priority: 'MEDIUM',
        assignee: 'priya',
        reporter: 'marcus',
        due: 6,
        estimate: 5,
        labels: ['docs'],
      },
      {
        title: 'Consistent error envelope across endpoints',
        status: 'DONE',
        priority: 'MEDIUM',
        assignee: 'marcus',
        reporter: 'marcus',
        due: -15,
        estimate: 3,
        labels: ['tech-debt'],
      },
      {
        title: 'Load test list endpoints at 500 rps',
        status: 'BACKLOG',
        priority: 'MEDIUM',
        reporter: 'leo',
        estimate: 3,
        labels: ['infra'],
      },
      {
        title: 'SDK for TypeScript',
        status: 'BACKLOG',
        priority: 'LOW',
        reporter: 'ava',
        estimate: 13,
        labels: ['feature'],
      },
    ],
  },
  {
    key: 'MOB',
    name: 'Mobile Launch',
    description:
      'Ship the first mobile release with board view, notifications and offline reading.',
    status: 'PLANNED',
    start: 20,
    target: 90,
    lead: 'ava',
    members: ['ava', 'sofia', 'leo'],
    tasks: [
      {
        title: 'Pick cross-platform framework',
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        assignee: 'leo',
        reporter: 'ava',
        due: 7,
        estimate: 3,
      },
      {
        title: 'Mobile board interaction prototype',
        status: 'TODO',
        priority: 'MEDIUM',
        assignee: 'sofia',
        reporter: 'ava',
        due: 21,
        estimate: 5,
        labels: ['design'],
      },
      {
        title: 'Push notification service',
        status: 'BACKLOG',
        priority: 'MEDIUM',
        reporter: 'leo',
        estimate: 8,
        labels: ['infra'],
      },
      {
        title: 'App store listing copy and screenshots',
        status: 'BACKLOG',
        priority: 'LOW',
        reporter: 'ava',
        labels: ['docs'],
      },
    ],
  },
  {
    key: 'LEG',
    name: 'Legacy Tracker Migration',
    description: 'Import projects and history from the old tracker. Completed and archived.',
    status: 'COMPLETED',
    start: -120,
    target: -60,
    archived: true,
    lead: 'marcus',
    members: ['marcus', 'ava'],
    tasks: [
      {
        title: 'Export data from legacy tracker',
        status: 'DONE',
        priority: 'HIGH',
        assignee: 'marcus',
        reporter: 'marcus',
        due: -90,
        estimate: 3,
      },
      {
        title: 'Map legacy statuses to the new workflow',
        status: 'DONE',
        priority: 'MEDIUM',
        assignee: 'ava',
        reporter: 'marcus',
        due: -80,
        estimate: 2,
      },
      {
        title: 'Run import and verify counts',
        status: 'DONE',
        priority: 'HIGH',
        assignee: 'marcus',
        reporter: 'ava',
        due: -65,
        estimate: 3,
        labels: ['infra'],
      },
    ],
  },
];

export const NORTHWIND_PROJECTS: DemoProject[] = [
  {
    key: 'SITE',
    name: 'Marketing Site',
    description: 'Private to Northwind Labs.',
    status: 'ACTIVE',
    start: -10,
    target: 30,
    lead: 'leo',
    members: ['leo'],
    tasks: [
      {
        title: 'Landing page copy',
        status: 'TODO',
        priority: 'MEDIUM',
        assignee: 'leo',
        reporter: 'leo',
        due: 9,
      },
      {
        title: 'Set up analytics',
        status: 'BACKLOG',
        priority: 'LOW',
        reporter: 'leo',
      },
    ],
  },
];
