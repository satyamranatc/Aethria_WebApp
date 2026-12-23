import React, { useEffect, useMemo, useRef } from 'react';
import { highlightCode } from '../../utils/syntaxHighlighter';

const LINE_HEIGHT = 20;
const HIGHLIGHT_LIMIT = 120_000;

/** Highlighted code under a transparent textarea. Both share one scroll box, so line numbers always match. */
export default function CodeEditor({ value, onChange, path, readOnly = false, focusLine }) {
  const scrollRef = useRef(null);
  const language = path?.split('.').pop() || 'javascript';
  const lineCount = useMemo(() => value.split('\n').length, [value]);
  const html = useMemo(() => (value.length > HIGHLIGHT_LIMIT ? null : highlightCode(value, language)), [value, language]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: focusLine?.line ? Math.max(0, (focusLine.line - 6) * LINE_HEIGHT) : 0, left: 0 });
  }, [path, focusLine]);

  const handleKeyDown = (event) => {
    if (event.key !== 'Tab' || event.shiftKey || readOnly) return;
    event.preventDefault();
    const { selectionStart, selectionEnd } = event.target;
    // Keeps the browser's own undo history
    if (!document.execCommand('insertText', false, '  ')) {
      onChange(`${value.slice(0, selectionStart)}  ${value.slice(selectionEnd)}`);
    }
  };

  const text = 'whitespace-pre font-mono text-xs';
  const style = { lineHeight: `${LINE_HEIGHT}px`, tabSize: 2 };

  return (
    <div ref={scrollRef} className="code-light flex-1 overflow-auto bg-white">
      <div className="flex min-h-full w-max min-w-full">
        <div aria-hidden="true" className={`sticky left-0 z-10 shrink-0 select-none border-r border-line bg-white py-3 pl-4 pr-3 text-right text-faint ${text}`} style={style}>
          {Array.from({ length: lineCount }, (_, i) => (
            <div key={i} className={focusLine?.line === i + 1 ? 'font-bold text-accent' : undefined}>
              {i + 1}
            </div>
          ))}
        </div>
        <div className="relative flex-1">
          {focusLine?.line && <div className="absolute inset-x-0 bg-accent-soft" style={{ top: 12 + (focusLine.line - 1) * LINE_HEIGHT, height: LINE_HEIGHT }} />}
          <pre aria-hidden="true" className={`pointer-events-none relative m-0 min-h-full px-4 py-3 text-ink ${text}`} style={style}>
            {html === null ? value : <code dangerouslySetInnerHTML={{ __html: `${html}\n` }} />}
          </pre>
          <textarea
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            readOnly={readOnly}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-label={`Code editor for ${path}`}
            className={`absolute inset-0 h-full w-full resize-none overflow-hidden border-0 bg-transparent px-4 py-3 text-transparent caret-ink outline-none selection:bg-accent/20 ${text}`}
            style={style}
          />
        </div>
      </div>
    </div>
  );
}
