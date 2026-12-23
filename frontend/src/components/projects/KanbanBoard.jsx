import React, { useState } from 'react';
import { Plus, Trash2, WandSparkles } from 'lucide-react';
import { Badge, Button, IconButton, inputClass } from '../ui';

const COLUMNS = [
  { id: 'backlog', title: 'Backlog' },
  { id: 'todo', title: 'To do' },
  { id: 'in_progress', title: 'In progress' },
  { id: 'review', title: 'Review' },
  { id: 'done', title: 'Done' }
];
const PRIORITY_TONE = { urgent: 'danger', high: 'warn', medium: 'neutral', low: 'neutral' };

export default function KanbanBoard({ tasks, onCreateTask, onUpdateTask, onDeleteTask, onGenerateTasksAi, isGeneratingAi }) {
  const [title, setTitle] = useState('');
  const [dragId, setDragId] = useState(null);

  const addTask = async (event) => {
    event.preventDefault();
    if (title.trim() && (await onCreateTask({ title: title.trim(), status: 'todo' }))) setTitle('');
  };

  const generate = async () => {
    if (title.trim() && (await onGenerateTasksAi(title.trim()))) setTitle('');
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <form onSubmit={addTask} className="flex flex-wrap gap-2 border-b border-line bg-white p-3">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a task, or describe a feature to break down"
          aria-label="Task or feature"
          className={`${inputClass} min-w-48 flex-1 !py-1.5 !text-xs`}
        />
        <Button type="submit" icon={Plus} disabled={!title.trim()}>
          Add task
        </Button>
        <Button icon={WandSparkles} loading={isGeneratingAi} disabled={!title.trim()} onClick={generate}>
          Break down with AI
        </Button>
      </form>
      <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-3">
        {COLUMNS.map((column) => {
          const items = tasks.filter((t) => t.status === column.id);
          return (
            <section
              key={column.id}
              aria-label={column.title}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => dragId && onUpdateTask(dragId, { status: column.id })}
              className="flex w-64 shrink-0 flex-col rounded-lg bg-subtle lg:w-auto lg:min-w-44 lg:flex-1"
            >
              <h2 className="px-3 py-2 text-xs font-semibold text-muted">
                {column.title} <span className="tabular-nums text-faint">{items.length}</span>
              </h2>
              <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-2">
                {items.map((task) => (
                  <li
                    key={task._id}
                    draggable
                    onDragStart={() => setDragId(task._id)}
                    onDragEnd={() => setDragId(null)}
                    className="rounded-md border border-line bg-white p-2.5"
                  >
                    <p className="break-words text-xs font-semibold text-ink">{task.title}</p>
                    {task.description && <p className="mt-1 line-clamp-3 text-2xs text-muted">{task.description}</p>}
                    <div className="mt-2 flex items-center gap-1.5">
                      {PRIORITY_TONE[task.priority] !== 'neutral' && <Badge tone={PRIORITY_TONE[task.priority]}>{task.priority}</Badge>}
                      <select
                        aria-label={`Status of ${task.title}`}
                        value={task.status}
                        onChange={(e) => onUpdateTask(task._id, { status: e.target.value })}
                        className="min-w-0 flex-1 rounded bg-transparent text-2xs text-muted"
                      >
                        {COLUMNS.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title}
                          </option>
                        ))}
                      </select>
                      <IconButton icon={Trash2} label={`Delete ${task.title}`} onClick={() => onDeleteTask(task._id)} className="!h-6 !w-6 [&>svg]:h-3 [&>svg]:w-3" />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
