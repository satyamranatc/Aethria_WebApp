import React, { useState } from 'react';
import { Button, Field, Modal, Notice, Tabs, inputClass } from '../ui';

const MODES = [
  { id: 'login', label: 'Sign in' },
  { id: 'register', label: 'Create account' }
];

/** Mounted only while open, so the fields always start empty. */
export default function AuthModal({ onClose, onLogin, onRegister, isLoading, authError, onClearError, messageHint }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const isLogin = mode === 'login';

  const submit = (event) => {
    event.preventDefault();
    if (isLogin) onLogin({ email: email.trim(), password });
    else onRegister({ name: name.trim(), email: email.trim(), password });
  };

  return (
    <Modal title={isLogin ? 'Sign in to Aethria' : 'Create your account'} description={messageHint || undefined} onClose={onClose} width="max-w-sm">
      <Tabs
        label="Account"
        options={MODES}
        value={mode}
        onChange={(next) => {
          setMode(next);
          onClearError();
        }}
      />
      <form onSubmit={submit} className="mt-4 space-y-4">
        {authError && <Notice tone="danger">{authError}</Notice>}
        {!isLogin && (
          <Field label="Name">
            <input required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
          </Field>
        )}
        <Field label="Email">
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Password" hint={isLogin ? undefined : 'At least 6 characters'}>
          <input
            type="password"
            required
            minLength={6}
            autoComplete={isLogin ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
        </Field>
        <Button type="submit" variant="primary" loading={isLoading} className="!h-10 w-full">
          {isLogin ? 'Sign in' : 'Create account'}
        </Button>
      </form>
    </Modal>
  );
}
