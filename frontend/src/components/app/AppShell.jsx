import React, { Suspense } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { FolderGit2, MessageSquare, Mic, Search, Workflow } from 'lucide-react';

const NAV = [
  { to: '/projects', label: 'Projects', icon: FolderGit2 },
  { to: '/chat', label: 'Chat', icon: MessageSquare },
  { to: '/canvas', label: 'Maps', icon: Workflow },
  { to: '/builder', label: 'Voice', icon: Mic }
];

const itemClass = ({ isActive }) =>
  `flex flex-1 flex-col items-center justify-center gap-1 rounded-lg py-2 text-2xs font-semibold transition-colors md:flex-none ${
    isActive ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-subtle hover:text-ink'
  }`;

export default function AppShell({ user, onOpenAuth, onOpenPalette, loading }) {
  return (
    <div className="flex h-dvh flex-col-reverse bg-canvas text-ink md:flex-row">
      <nav aria-label="Main" className="flex shrink-0 gap-1 border-t border-line bg-white px-2 py-1.5 md:w-[76px] md:flex-col md:border-r md:border-t-0 md:py-3">
        <Link to="/" title="Aethria home" className="mb-2 hidden justify-center py-1 md:flex">
          <img src="/Logo.png" alt="Aethria" className="h-7 w-7 rounded object-contain" />
        </Link>
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} className={itemClass}>
            <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
            {label}
          </NavLink>
        ))}
        <button type="button" onClick={onOpenPalette} title="Search and jump (⌘K)" className={`${itemClass({ isActive: false })} md:mt-auto`}>
          <Search className="h-[18px] w-[18px]" aria-hidden="true" />
          <span>Search</span>
        </button>
        {user ? (
          <NavLink to="/profile" title={user.name} className={itemClass}>
            {user.avatar ? (
              <img src={user.avatar} alt="" className="h-6 w-6 rounded-full object-cover" />
            ) : (
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-ink text-2xs font-bold text-white">{user.name?.[0]?.toUpperCase()}</span>
            )}
            <span>Account</span>
          </NavLink>
        ) : (
          <button type="button" onClick={() => onOpenAuth()} className={`${itemClass({ isActive: false })} text-accent`}>
            Sign in
          </button>
        )}
      </nav>
      <div className="min-h-0 min-w-0 flex-1">
        <Suspense fallback={loading}>
          <Outlet />
        </Suspense>
      </div>
    </div>
  );
}
