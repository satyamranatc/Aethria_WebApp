import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, FilePlus, Pencil, Trash2 } from 'lucide-react';
import { IconButton } from '../ui';

function buildTree(files) {
  const root = { folders: new Map(), files: [] };
  for (const file of files) {
    const parts = file.path.split('/');
    let node = root;
    let folderPath = '';
    for (const part of parts.slice(0, -1)) {
      folderPath = folderPath ? `${folderPath}/${part}` : part;
      if (!node.folders.has(part)) node.folders.set(part, { name: part, path: folderPath, folders: new Map(), files: [] });
      node = node.folders.get(part);
    }
    node.files.push(file);
  }
  return root;
}

const byName = (a, b) => a.name.localeCompare(b.name);
const CHANGE_LETTER = { create: 'A', update: 'M', delete: 'D' };

export default function FileTree({ files, activePath, changeTypes, dirtyPaths, onOpen, onCreate, onRename, onDelete }) {
  const [filter, setFilter] = useState('');
  const [closed, setClosed] = useState(() => new Set());
  const [newPath, setNewPath] = useState(null);
  const query = filter.trim().toLowerCase();

  const tree = useMemo(() => buildTree(query ? files.filter((f) => f.path.toLowerCase().includes(query)) : files), [files, query]);

  const toggle = (path) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const submitNewFile = async (event) => {
    event.preventDefault();
    if (newPath.trim() && (await onCreate(newPath.trim()))) setNewPath(null);
  };

  const renderNode = (node, depth) => (
    <>
      {[...node.folders.values()].sort(byName).map((folder) => {
        const isOpen = Boolean(query) || !closed.has(folder.path);
        return (
          <li key={folder.path}>
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => toggle(folder.path)}
              className="flex h-7 w-full items-center gap-1 pr-2 text-left text-xs font-medium text-ink hover:bg-subtle"
              style={{ paddingLeft: 8 + depth * 12 }}
            >
              {isOpen ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-faint" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-faint" />}
              <span className="truncate">{folder.name}</span>
            </button>
            {isOpen && <ul>{renderNode(folder, depth + 1)}</ul>}
          </li>
        );
      })}
      {[...node.files].sort(byName).map((file) => {
        const change = changeTypes[file.path];
        const isActive = file.path === activePath;
        return (
          <li key={file._id} className={`group flex h-7 items-center pr-1 ${isActive ? 'bg-accent-soft' : 'hover:bg-subtle'}`}>
            <button
              type="button"
              title={file.path}
              onClick={() => onOpen(file)}
              className={`flex h-full min-w-0 flex-1 items-center gap-2 text-left text-xs ${isActive ? 'font-semibold text-accent-strong' : 'text-muted'}`}
              style={{ paddingLeft: 26 + depth * 12 }}
            >
              <span className="truncate">{file.name}</span>
              {dirtyPaths.has(file.path) && <span title="Unsaved edits" className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />}
            </button>
            {change && (
              <span title="Waiting change" className="px-1 font-mono text-2xs font-semibold text-warn group-hover:hidden">
                {CHANGE_LETTER[change]}
              </span>
            )}
            {/* Protected files are placeholders here, so only VS Code may move or remove the real ones */}
            {!file.isSensitive && (
              <span className="hidden group-focus-within:flex group-hover:flex">
                {!file.isBinary && (
                  <button type="button" aria-label={`Rename ${file.path}`} title="Rename" onClick={() => onRename(file)} className="rounded p-1 text-faint hover:text-ink">
                    <Pencil className="h-3 w-3" />
                  </button>
                )}
                <button type="button" aria-label={`Delete ${file.path}`} title="Delete" onClick={() => onDelete(file)} className="rounded p-1 text-faint hover:text-danger">
                  <Trash2 className="h-3 w-3" />
                </button>
              </span>
            )}
          </li>
        );
      })}
    </>
  );

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 border-b border-line p-2">
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter files"
          aria-label="Filter files"
          className="h-8 min-w-0 flex-1 rounded-md bg-subtle px-2.5 text-xs outline-none placeholder:text-faint focus:ring-2 focus:ring-accent/20"
        />
        <IconButton icon={FilePlus} label="New file" onClick={() => setNewPath('')} />
      </div>
      {newPath !== null && (
        <form onSubmit={submitNewFile} className="border-b border-line p-2">
          <input
            autoFocus
            value={newPath}
            onChange={(e) => setNewPath(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setNewPath(null)}
            placeholder="src/lib/cache.ts"
            aria-label="Path for the new file"
            className="h-8 w-full rounded-md border border-accent px-2.5 font-mono text-xs outline-none"
          />
        </form>
      )}
      <ul className="flex-1 overflow-y-auto py-1.5">{renderNode(tree, 0)}</ul>
      {files.length === 0 && <p className="px-4 pb-6 text-xs text-muted">No files yet.</p>}
      {files.length > 0 && query && tree.files.length + tree.folders.size === 0 && <p className="px-4 pb-6 text-xs text-muted">No file matches "{filter}".</p>}
    </div>
  );
}
