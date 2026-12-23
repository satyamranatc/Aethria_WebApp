import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FolderGit2, MessageSquarePlus, Mic, Search, User, Workflow } from 'lucide-react';
import { fetchUserProjects } from '../../services/projectService';

export default function CommandPalette({ onClose, onNewChat }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [projects, setProjects] = useState([]);
  const [index, setIndex] = useState(0);
  const listRef = useRef(null);

  useEffect(() => {
    let active = true;
    fetchUserProjects()
      .then((list) => active && setProjects(list))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const items = useMemo(() => {
    const go = (path) => () => navigate(path);
    const all = [
      { label: 'New chat', icon: MessageSquarePlus, run: onNewChat },
      ...projects.flatMap((p) => [
        { label: p.name, detail: p.framework, icon: FolderGit2, run: go(`/projects/${p._id}`) },
        { label: `${p.name}: architecture map`, icon: Workflow, run: go(`/canvas?project=${p._id}`) }
      ]),
      { label: 'All projects', icon: FolderGit2, run: go('/projects') },
      { label: 'Maps', icon: Workflow, run: go('/canvas') },
      { label: 'Voice Studio', icon: Mic, run: go('/builder') },
      { label: 'Account and VS Code token', icon: User, run: go('/profile') }
    ];
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((item) => words.every((w) => item.label.toLowerCase().includes(w)));
  }, [projects, query, navigate, onNewChat]);

  const selected = Math.min(index, Math.max(0, items.length - 1));
  const run = (item) => {
    onClose();
    item?.run();
  };

  const onKeyDown = (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && items.length) {
      event.preventDefault();
      const next = (selected + step + items.length) % items.length;
      setIndex(next);
      listRef.current?.children[next]?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (items[selected]) run(items[selected]);
    } else if (event.key === 'Escape') onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-ink/40 p-4 pt-[14vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Search and jump" className="w-full max-w-xl overflow-hidden rounded-xl border border-line bg-white shadow-xl">
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <Search className="h-4 w-4 text-faint" aria-hidden="true" />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items.length ? `palette-${selected}` : undefined}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Jump to a project, map or page"
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-faint"
          />
        </div>
        <ul id="palette-list" role="listbox" ref={listRef} className="max-h-80 overflow-y-auto p-1.5">
          {items.map((item, i) => (
            <li
              key={`${item.label}-${i}`}
              id={`palette-${i}`}
              role="option"
              aria-selected={i === selected}
              onMouseMove={() => setIndex(i)}
              onClick={() => run(item)}
              className={`flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm ${i === selected ? 'bg-accent-soft text-accent-strong' : 'text-ink'}`}
            >
              <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate font-medium">{item.label}</span>
              {item.detail && <span className="ml-auto shrink-0 text-2xs text-faint">{item.detail}</span>}
            </li>
          ))}
          {items.length === 0 && <li className="px-3 py-6 text-center text-xs text-muted">Nothing matches "{query}".</li>}
        </ul>
      </div>
    </div>
  );
}
