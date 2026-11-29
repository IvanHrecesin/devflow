import { hasRoleAtLeast, type CommentItem } from '@devflow/shared';
import { Download, Paperclip, Trash2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { errorMessage } from '../../lib/api/client';
import { formatBytes, fullDateTime, timeAgo } from '../../lib/time';
import { useSession } from '../auth/use-session';
import { useCurrentWorkspace } from '../workspaces/current-workspace';
import {
  downloadAttachment,
  useAttachmentMutations,
  useAttachments,
  useCommentMutations,
  useComments,
  useTaskActivity,
} from './collab-api';
import { describeActivity } from './describe-activity';

const textareaClass =
  'block w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm shadow-xs focus:outline-2 focus:outline-offset-0 focus:outline-accent-500 dark:border-neutral-700 dark:bg-neutral-900';

function Time({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} title={fullDateTime(iso)} className="text-xs text-neutral-500">
      {timeAgo(iso)}
    </time>
  );
}

function SectionTitle({ id, children }: { id: string; children: string }) {
  return (
    <h3 id={id} className="text-sm font-medium">
      {children}
    </h3>
  );
}

// ─── Attachments ────────────────────────────────────────────────────────────

export function TaskAttachments({ taskId, readOnly }: { taskId: string; readOnly: boolean }) {
  const workspace = useCurrentWorkspace();
  const session = useSession();
  const attachments = useAttachments(workspace.id, taskId);
  const { upload, remove } = useAttachmentMutations(workspace.id, taskId);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const isAdmin = hasRoleAtLeast(workspace.role, 'ADMIN');

  const error = upload.error ?? remove.error;

  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <div className="flex items-center justify-between">
        <SectionTitle id={headingId}>Attachments</SectionTitle>
        {!readOnly && (
          <>
            <input
              ref={inputRef}
              type="file"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) upload.mutate(file);
                e.target.value = '';
              }}
            />
            <Button
              variant="ghost"
              size="sm"
              loading={upload.isPending}
              icon={<Paperclip className="size-4" aria-hidden />}
              onClick={() => inputRef.current?.click()}
            >
              Attach file
            </Button>
          </>
        )}
      </div>
      {(error ?? downloadError) && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error ? errorMessage(error) : downloadError}
        </p>
      )}
      {attachments.isPending ? (
        <p className="text-sm text-neutral-500">Loading…</p>
      ) : attachments.isError ? (
        <p className="text-sm text-red-600">{errorMessage(attachments.error)}</p>
      ) : attachments.data.length === 0 ? (
        <p className="text-sm text-neutral-500">No files attached.</p>
      ) : (
        <ul className="divide-y divide-neutral-200 rounded-md border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
          {attachments.data.map((file) => {
            const canRemove = !readOnly && (file.uploadedBy.id === session?.user.id || isAdmin);
            return (
              <li key={file.id} className="flex items-center gap-2 px-3 py-2">
                <button
                  type="button"
                  onClick={() => {
                    setDownloadError(null);
                    downloadAttachment(workspace.id, file).catch((e: unknown) =>
                      setDownloadError(errorMessage(e)),
                    );
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm hover:underline"
                >
                  <Download className="size-4 shrink-0 text-neutral-400" aria-hidden />
                  <span className="truncate">{file.fileName}</span>
                  <span className="sr-only">, download</span>
                </button>
                <span className="shrink-0 text-xs text-neutral-500">
                  {formatBytes(file.sizeBytes)} · {file.uploadedBy.name}
                </span>
                {canRemove && (
                  <button
                    type="button"
                    aria-label={`Delete ${file.fileName}`}
                    onClick={() => remove.mutate(file.id)}
                    className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-red-600 dark:hover:bg-neutral-800"
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ─── Comments ───────────────────────────────────────────────────────────────

function CommentRow({
  comment,
  canEdit,
  canDelete,
  onSave,
  onDelete,
  busy,
}: {
  comment: CommentItem;
  canEdit: boolean;
  canDelete: boolean;
  onSave: (body: string) => Promise<unknown>;
  onDelete: () => void;
  busy: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const [confirming, setConfirming] = useState(false);

  return (
    <li className="flex gap-3">
      <Avatar name={comment.author.name} id={comment.author.id} size="sm" className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm font-medium">{comment.author.name}</span>
          <Time iso={comment.createdAt} />
          {comment.editedAt && <span className="text-xs text-neutral-500">(edited)</span>}
        </div>
        {editing ? (
          <form
            className="mt-1 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!draft.trim()) return;
              void onSave(draft).then(() => setEditing(false));
            }}
          >
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={3}
              aria-label="Edit comment"
              className={textareaClass}
              autoFocus
            />
            <div className="flex gap-2">
              <Button type="submit" size="sm" loading={busy}>
                Save
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDraft(comment.body);
                  setEditing(false);
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <p className="mt-0.5 text-sm break-words whitespace-pre-wrap text-neutral-800 dark:text-neutral-200">
            {comment.body}
          </p>
        )}
        {!editing && (canEdit || canDelete) && (
          <div className="mt-1 flex gap-3 text-xs">
            {canEdit && (
              <button
                type="button"
                className="text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
                onClick={() => setEditing(true)}
              >
                Edit
              </button>
            )}
            {canDelete &&
              (confirming ? (
                <span className="flex gap-2">
                  <button type="button" className="font-medium text-red-600" onClick={onDelete}>
                    Confirm delete
                  </button>
                  <button
                    type="button"
                    className="text-neutral-500"
                    onClick={() => setConfirming(false)}
                  >
                    Keep
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  className="text-neutral-500 hover:text-red-600"
                  onClick={() => setConfirming(true)}
                >
                  Delete
                </button>
              ))}
          </div>
        )}
      </div>
    </li>
  );
}

export function TaskComments({ taskId, readOnly }: { taskId: string; readOnly: boolean }) {
  const workspace = useCurrentWorkspace();
  const session = useSession();
  const comments = useComments(workspace.id, taskId);
  const { add, edit, remove } = useCommentMutations(workspace.id, taskId);
  const [body, setBody] = useState('');
  const headingId = useId();
  const isAdmin = hasRoleAtLeast(workspace.role, 'ADMIN');
  const list = comments.data?.pages.flatMap((p) => p.items) ?? [];

  const submit = () => {
    if (!body.trim()) return;
    add.mutate(body, { onSuccess: () => setBody('') });
  };

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <SectionTitle
        id={headingId}
      >{`Comments${list.length ? ` (${list.length})` : ''}`}</SectionTitle>
      {comments.isPending ? (
        <p className="text-sm text-neutral-500">Loading…</p>
      ) : comments.isError ? (
        <p className="text-sm text-red-600">{errorMessage(comments.error)}</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-neutral-500">No comments yet.</p>
      ) : (
        <ul className="space-y-4">
          {list.map((c) => {
            const mine = c.author.id === session?.user.id;
            return (
              <CommentRow
                key={c.id}
                comment={c}
                canEdit={!readOnly && mine}
                canDelete={!readOnly && (mine || isAdmin)}
                busy={edit.isPending}
                onSave={(text) => edit.mutateAsync({ id: c.id, body: text })}
                onDelete={() => remove.mutate(c.id)}
              />
            );
          })}
        </ul>
      )}
      {comments.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          loading={comments.isFetchingNextPage}
          onClick={() => void comments.fetchNextPage()}
        >
          Show more comments
        </Button>
      )}
      {(edit.error ?? remove.error) && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {errorMessage(edit.error ?? remove.error)}
        </p>
      )}
      {!readOnly && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                submit();
              }
            }}
            rows={3}
            maxLength={10_000}
            placeholder="Write a comment…"
            aria-label="Write a comment"
            className={textareaClass}
          />
          {add.isError && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {errorMessage(add.error)}
            </p>
          )}
          <div className="flex items-center justify-between">
            <span className="text-xs text-neutral-500">Ctrl/⌘ + Enter to send</span>
            <Button type="submit" size="sm" loading={add.isPending} disabled={!body.trim()}>
              Comment
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

// ─── History ────────────────────────────────────────────────────────────────

export function TaskHistory({ taskId }: { taskId: string }) {
  const workspace = useCurrentWorkspace();
  const activity = useTaskActivity(workspace.id, taskId);
  const headingId = useId();
  const items = activity.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <SectionTitle id={headingId}>History</SectionTitle>
      {activity.isPending ? (
        <p className="text-sm text-neutral-500">Loading…</p>
      ) : activity.isError ? (
        <p className="text-sm text-red-600">{errorMessage(activity.error)}</p>
      ) : (
        <ol className="space-y-2 border-l border-neutral-200 pl-4 dark:border-neutral-800">
          {items.map((item) => (
            <li key={item.id} className="relative text-sm">
              <span
                className="absolute top-1.5 -left-[1.3rem] size-2 rounded-full bg-neutral-300 dark:bg-neutral-700"
                aria-hidden
              />
              <span className="font-medium">{item.actor.name}</span>{' '}
              <span className="text-neutral-600 dark:text-neutral-400">
                {describeActivity(item)}
              </span>{' '}
              <Time iso={item.createdAt} />
            </li>
          ))}
        </ol>
      )}
      {activity.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          loading={activity.isFetchingNextPage}
          onClick={() => void activity.fetchNextPage()}
        >
          Show older
        </Button>
      )}
    </section>
  );
}
