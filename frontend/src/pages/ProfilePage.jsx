import React, { useState } from 'react';
import { Check, Copy, LogOut } from 'lucide-react';
import SEOHead from '../components/common/SEOHead';
import { Button, Field, Notice, inputClass } from '../components/ui';
import { APK_DOWNLOAD_URL } from '../constants';

export default function ProfilePage({ user, onUpdateUser, onLogout }) {
  const [name, setName] = useState(user.name || '');
  const [avatar, setAvatar] = useState(user.avatar || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);

  const copyToken = async () => {
    await navigator.clipboard.writeText(localStorage.getItem('voicebox_token') || '');
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const save = async (event) => {
    event.preventDefault();
    if (Boolean(currentPassword) !== Boolean(newPassword)) {
      setResult({ tone: 'danger', text: 'To change your password, fill in both the current and the new one.' });
      return;
    }
    setIsSaving(true);
    setResult(null);
    const response = await onUpdateUser({ name: name.trim(), avatar: avatar.trim() || null, ...(newPassword && { currentPassword, newPassword }) });
    setIsSaving(false);
    if (response?.success) {
      setCurrentPassword('');
      setNewPassword('');
      setResult({ tone: 'ok', text: 'Saved.' });
    } else setResult({ tone: 'danger', text: response?.error || 'Could not save your changes.' });
  };

  return (
    <div className="h-full overflow-y-auto">
      <SEOHead title="Account | Aethria" description="Account settings and VS Code connection." canonicalUrl="https://www.aethria.in/profile" />
      <div className="mx-auto max-w-2xl space-y-10 px-4 py-6 sm:px-8 sm:py-10">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-ink">Account</h1>
            <p className="mt-1 truncate text-sm text-muted">{user.email}</p>
          </div>
          <Button icon={LogOut} onClick={onLogout}>
            Sign out
          </Button>
        </div>

        <section>
          <h2 className="text-base font-bold text-ink">Connect VS Code</h2>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-muted">
            <li>Search for "Aethria" in the VS Code extensions view and install it.</li>
            <li>Open the Aethria sidebar and choose Connect Account.</li>
            <li>Paste your token, then open a folder and sync it.</li>
          </ol>
          <div className="mt-4">
            <Button variant="primary" icon={copied ? Check : Copy} onClick={copyToken}>
              {copied ? 'Copied' : 'Copy token'}
            </Button>
            <p className="mt-2 text-2xs text-faint">Anyone with this token can act as you, so treat it like a password.</p>
          </div>
        </section>

        <section>
          <h2 className="text-base font-bold text-ink">Phone remote</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">The Android app controls Voice Studio by voice from your phone.</p>
          <a href={APK_DOWNLOAD_URL} className="mt-2 inline-block text-sm font-semibold text-accent hover:underline">
            Download the Android app
          </a>
        </section>

        <form onSubmit={save} className="space-y-4">
          <h2 className="text-base font-bold text-ink">Profile</h2>
          {result && <Notice tone={result.tone}>{result.text}</Notice>}
          <Field label="Name">
            <input required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Photo link">
            <input type="url" value={avatar} onChange={(e) => setAvatar(e.target.value)} placeholder="https://" className={inputClass} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Current password">
              <input type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className={inputClass} />
            </Field>
            <Field label="New password">
              <input type="password" autoComplete="new-password" minLength={6} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className={inputClass} />
            </Field>
          </div>
          <Button type="submit" variant="primary" loading={isSaving} disabled={!name.trim()}>
            Save changes
          </Button>
        </form>
      </div>
    </div>
  );
}
