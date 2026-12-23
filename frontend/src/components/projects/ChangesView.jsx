import React, { useEffect, useRef } from 'react';
import { Check, FileDiff, X } from 'lucide-react';
import DiffView from './DiffView';
import { Badge, Button, EmptyState, Notice } from '../ui';
import { isLinked, timeAgo } from '../../utils/format';

const STATUS = {
  pending: { label: 'Needs review', tone: 'warn' },
  approved: { label: 'Waiting for VS Code', tone: 'accent' },
  applied: { label: 'Written to disk', tone: 'ok' },
  rejected: { label: 'Rejected', tone: 'neutral' }
};
const TYPE_LETTER = { create: ['A', 'text-ok'], update: ['M', 'text-warn'], delete: ['D', 'text-danger'] };

export default function ChangesView({ project, changes, selectedId, onSelect, onApprove, onReject, busyId }) {
  const open = changes.filter((c) => c.status === 'pending' || c.status === 'approved');
  const history = changes.filter((c) => c.status === 'applied' || c.status === 'rejected');
  const ordered = [...open, ...history];
  const selected = ordered.find((c) => c._id === selectedId) || ordered[0];
  const pending = open.filter((c) => c.status === 'pending');

  // J/K to move, A to approve, R to reject
  const keys = useRef(null);
  useEffect(() => {
    keys.current = (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.target.closest('input, textarea, select, [role="dialog"]')) return;
      const index = ordered.indexOf(selected);
      const key = event.key.toLowerCase();
      if (key === 'j' && ordered[index + 1]) onSelect(ordered[index + 1]._id);
      else if (key === 'k' && ordered[index - 1]) onSelect(ordered[index - 1]._id);
      else if (key === 'a' && selected?.status === 'pending' && !busyId) onApprove([selected]);
      else if (key === 'r' && selected?.status === 'pending' && !busyId) onReject(selected);
    };
  });
  useEffect(() => {
    const listener = (event) => keys.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  if (ordered.length === 0) {
    return (
      <EmptyState icon={FileDiff} title="No changes yet">
        Edits you save here and changes the assistant proposes show up as diffs. Nothing reaches your disk until you approve it.
      </EmptyState>
    );
  }

  const renderRow = (change) => {
    const [letter, color] = TYPE_LETTER[change.type] || TYPE_LETTER.update;
    return (
      <li key={change._id}>
        <button
          type="button"
          onClick={() => onSelect(change._id)}
          aria-current={change === selected}
          className={`flex w-full items-start gap-2 px-3 py-2 text-left ${change === selected ? 'bg-accent-soft' : 'hover:bg-subtle'}`}
        >
          <span className={`mt-px font-mono text-xs font-bold ${color}`}>{letter}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-semibold text-ink" title={change.path}>
              {change.path.split('/').pop()}
            </span>
            <span className="block truncate text-2xs text-faint">
              {STATUS[change.status].label}, {timeAgo(change.appliedAt || change.updatedAt || change.createdAt)}
            </span>
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <div className="max-h-44 shrink-0 overflow-y-auto border-b border-line bg-white md:max-h-none md:w-64 md:border-b-0 md:border-r">
        {open.length > 0 && (
          <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-3">
            <h2 className="text-2xs font-semibold text-faint">Open</h2>
            {pending.length > 1 && (
              <button type="button" disabled={Boolean(busyId)} onClick={() => onApprove(pending)} className="text-2xs font-semibold text-accent hover:underline disabled:opacity-50">
                Approve all {pending.length}
              </button>
            )}
          </div>
        )}
        <ul>{open.map(renderRow)}</ul>
        {history.length > 0 && <h2 className="px-3 pb-1 pt-4 text-2xs font-semibold text-faint">History</h2>}
        <ul>{history.map(renderRow)}</ul>
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line bg-white px-4 py-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="break-all font-mono text-xs font-semibold text-ink">{selected.path}</span>
              <Badge tone={STATUS[selected.status].tone}>{STATUS[selected.status].label}</Badge>
            </div>
            {selected.description && <p className="mt-1 text-xs text-muted">{selected.description}</p>}
          </div>
          {selected.status === 'pending' && (
            <div className="flex gap-2">
              <Button icon={X} variant="danger" disabled={Boolean(busyId)} onClick={() => onReject(selected)} title="Reject (R)">
                Reject
              </Button>
              <Button icon={Check} variant="primary" loading={busyId === selected._id} disabled={Boolean(busyId)} onClick={() => onApprove([selected])} title="Approve (A)">
                Approve
              </Button>
            </div>
          )}
          {selected.status === 'approved' && (
            <Button icon={X} disabled={Boolean(busyId)} onClick={() => onReject(selected)}>
              Withdraw
            </Button>
          )}
        </div>
        {selected.status === 'approved' && (
          <div className="border-b border-line bg-white px-4 py-2">
            <Notice>
              {isLinked(project)
                ? 'VS Code writes this to disk the next time it is open with this project. If you changed the file there since, it asks you first.'
                : 'This project is not connected to VS Code yet, so nothing can write this to your disk. Connect it from the Account page.'}
            </Notice>
          </div>
        )}
        <DiffView key={selected._id} before={selected.originalContent} after={selected.type === 'delete' ? '' : selected.proposedContent} path={selected.path} />
      </div>
    </div>
  );
}
