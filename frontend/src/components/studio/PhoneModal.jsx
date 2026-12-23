import React, { useState } from 'react';
import { APK_DOWNLOAD_URL } from '../../constants';
import { Button, Field, Modal, Notice, inputClass } from '../ui';

export default function PhoneModal({ remote, roomCode, onChangeRoom, email, onClose }) {
  const [code, setCode] = useState(roomCode);
  const clean = code.trim().toUpperCase();

  return (
    <Modal title="Phone remote" description="Speak on your phone and build on this canvas." onClose={onClose} footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-5">
        {remote.hasPhone ? (
          <Notice tone="ok">Your phone is connected.</Notice>
        ) : (
          <Notice>{remote.isOnline ? 'Waiting for your phone.' : remote.error || 'Connecting to the sync server.'}</Notice>
        )}
        <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-muted">
          <li>
            Install{' '}
            <a href={APK_DOWNLOAD_URL} className="font-semibold text-accent hover:underline">
              Aethria Remote
            </a>{' '}
            on Android.
          </li>
          <li>
            Sign in there as <span className="font-semibold text-ink">{email}</span>.
          </li>
          <li>
            Check that its room code is <span className="font-mono font-semibold text-ink">{roomCode}</span>.
          </li>
        </ol>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (clean) onChangeRoom(clean);
          }}
        >
          <Field label="Room code" hint="Only change this to run two studios at once. Codes are private to your account.">
            <input value={code} maxLength={40} onChange={(e) => setCode(e.target.value)} className={`${inputClass} font-mono uppercase`} />
          </Field>
          {clean && clean !== roomCode && (
            <Button type="submit" className="mt-2">
              Use this code
            </Button>
          )}
        </form>
      </div>
    </Modal>
  );
}
