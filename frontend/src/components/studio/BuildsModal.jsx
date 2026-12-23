import React, { useCallback, useEffect, useState } from 'react';
import { Bookmark, Loader2, Trash2 } from 'lucide-react';
import { EmptyState, IconButton, Modal, Notice } from '../ui';
import { deleteVoiceStudioSession, fetchVoiceStudioSessions } from '../../services/voiceStudioService';
import { errorText, timeAgo } from '../../utils/format';

export default function BuildsModal({ currentId, onOpen, onDeleted, onClose }) {
  const [builds, setBuilds] = useState(null);
  const [openingId, setOpeningId] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(
    () =>
      fetchVoiceStudioSessions()
        .then(setBuilds)
        .catch((err) => setError(errorText(err, 'Could not load your builds.'))),
    []
  );
  useEffect(() => {
    load();
  }, [load]);

  const open = async (build) => {
    setOpeningId(build.id);
    setError('');
    try {
      await onOpen(build.id);
    } catch (err) {
      setError(errorText(err, 'Could not open this build.'));
      setOpeningId(null);
    }
  };

  const remove = async (build) => {
    if (!window.confirm(`Delete "${build.title}"? This cannot be undone.`)) return;
    try {
      await deleteVoiceStudioSession(build.id);
      setBuilds((list) => list.filter((b) => b.id !== build.id));
      onDeleted(build.id);
    } catch (err) {
      setError(errorText(err, 'Could not delete this build.'));
    }
  };

  return (
    <Modal title="Saved builds" onClose={onClose}>
      {error && <Notice tone="danger">{error}</Notice>}
      {!builds && !error && (
        <div className="flex justify-center py-10 text-muted" role="status" aria-label="Loading">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      )}
      {builds?.length === 0 && (
        <EmptyState icon={Bookmark} title="No saved builds">
          Save a canvas to come back to it later, with its conversation.
        </EmptyState>
      )}
      <ul className="-mx-2 divide-y divide-line">
        {builds?.map((build) => (
          <li key={build.id} className="flex items-center gap-2 py-1">
            <button type="button" disabled={Boolean(openingId)} onClick={() => open(build)} className="min-w-0 flex-1 rounded-md px-2 py-2 text-left hover:bg-subtle">
              <span className="block truncate text-sm font-semibold text-ink">
                {build.title}
                {build.id === currentId && <span className="ml-2 text-2xs font-semibold text-accent">Open now</span>}
              </span>
              <span className="block truncate text-2xs text-muted">
                {[build.projectName, `${build.messageCount} messages`, timeAgo(build.updatedAt)].filter(Boolean).join(', ')}
              </span>
            </button>
            {openingId === build.id && <Loader2 className="h-4 w-4 animate-spin text-muted" />}
            <IconButton icon={Trash2} label={`Delete ${build.title}`} onClick={() => remove(build)} />
          </li>
        ))}
      </ul>
    </Modal>
  );
}
