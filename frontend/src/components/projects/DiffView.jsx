import React, { useMemo, useState } from 'react';
import { diffLines, foldDiff } from '../../utils/lineDiff';
import { highlightCode } from '../../utils/syntaxHighlighter';

const ROW = { add: 'bg-[#e8f7ee]', del: 'bg-[#fdecea]', same: '' };
const SIGN = { add: '+', del: '-', same: ' ' };

export default function DiffView({ before, after, path }) {
  const [expanded, setExpanded] = useState(false);
  const rows = useMemo(() => diffLines(before, after), [before, after]);
  const visible = useMemo(() => (expanded ? rows : foldDiff(rows)), [rows, expanded]);
  const added = rows.filter((r) => r.type === 'add').length;
  const removed = rows.filter((r) => r.type === 'del').length;
  const language = path?.split('.').pop() || 'javascript';

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white">
      <div className="flex items-center gap-3 border-b border-line px-4 py-1.5 text-2xs font-semibold">
        <span className="text-ok">+{added}</span>
        <span className="text-danger">-{removed}</span>
        <button type="button" onClick={() => setExpanded((v) => !v)} className="ml-auto text-muted hover:text-ink">
          {expanded ? 'Show changes only' : 'Show whole file'}
        </button>
      </div>
      <div className="code-light flex-1 overflow-auto font-mono text-xs leading-[1.6]">
        {added + removed === 0 ? (
          <p className="p-6 text-center font-sans text-muted">This change does not alter any lines.</p>
        ) : (
          <div className="w-max min-w-full py-1">
            {visible.map((row, i) =>
              row.type === 'gap' ? (
                <button key={i} type="button" onClick={() => setExpanded(true)} className="block w-full bg-subtle px-4 py-1 text-left font-sans text-2xs text-muted hover:text-ink">
                  {row.count} unchanged {row.count === 1 ? 'line' : 'lines'}
                </button>
              ) : (
                <div key={i} className={`flex ${ROW[row.type]}`}>
                  <span className="w-11 shrink-0 select-none pr-2 text-right text-faint">{row.oldNo || ''}</span>
                  <span className="w-11 shrink-0 select-none pr-2 text-right text-faint">{row.newNo || ''}</span>
                  <span className={`w-5 shrink-0 select-none text-center ${row.type === 'add' ? 'text-ok' : row.type === 'del' ? 'text-danger' : 'text-faint'}`}>{SIGN[row.type]}</span>
                  <span className="whitespace-pre pr-6" dangerouslySetInnerHTML={{ __html: highlightCode(row.text, language) || ' ' }} />
                </div>
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
}
