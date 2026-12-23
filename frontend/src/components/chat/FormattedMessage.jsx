import React, { useState, useMemo } from 'react';
import { Check, Copy, ExternalLink, FileDiff } from 'lucide-react';
import { highlightCode } from '../../utils/syntaxHighlighter';

function renderInlineFormatting(text) {
  if (!text) return null;
  const tokens = [];
  let remaining = text;
  let keyIdx = 0;

  while (remaining.length > 0) {
    const codeMatch = remaining.match(/`([^`]+)`/);
    const boldMatch = remaining.match(/\*\*([^*]+)\*\*/);
    const italicMatch = remaining.match(/(?<!\*)\*([^*]+)\*(?!\*)/);
    const linkMatch = remaining.match(/\[([^\]]+)\]\(([^)]+)\)/);

    const matches = [
      codeMatch ? { type: 'code', index: codeMatch.index, full: codeMatch[0], content: codeMatch[1] } : null,
      boldMatch ? { type: 'bold', index: boldMatch.index, full: boldMatch[0], content: boldMatch[1] } : null,
      italicMatch ? { type: 'italic', index: italicMatch.index, full: italicMatch[0], content: italicMatch[1] } : null,
      linkMatch ? { type: 'link', index: linkMatch.index, full: linkMatch[0], text: linkMatch[1], url: linkMatch[2] } : null
    ].filter(Boolean).sort((a, b) => a.index - b.index);

    if (matches.length === 0) {
      tokens.push(remaining);
      break;
    }

    const first = matches[0];
    if (first.index > 0) {
      tokens.push(remaining.substring(0, first.index));
    }

    if (first.type === 'code') {
      tokens.push(
        <code
          key={`code-${keyIdx++}`}
          className="px-1.5 py-0.5 mx-0.5 rounded-md bg-accent-soft text-accent font-mono text-[12.5px] border border-accent/15 font-medium inline-block align-baseline"
        >
          {first.content}
        </code>
      );
    } else if (first.type === 'bold') {
      tokens.push(
        <strong key={`bold-${keyIdx++}`} className="font-bold text-ink">
          {first.content}
        </strong>
      );
    } else if (first.type === 'italic') {
      tokens.push(
        <em key={`italic-${keyIdx++}`} className="italic text-muted">
          {first.content}
        </em>
      );
    } else if (first.type === 'link') {
      tokens.push(
        <a
          key={`link-${keyIdx++}`}
          href={first.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent hover:text-[#3730A3] underline decoration-accent/30 underline-offset-2 transition-colors font-medium inline-flex items-center gap-0.5"
        >
          <span>{first.text}</span>
          <ExternalLink className="w-2.5 h-2.5 inline" />
        </a>
      );
    }

    remaining = remaining.substring(first.index + first.full.length);
  }

  return tokens;
}

function CodeBlock({ language, code, filePath, onApplyCode }) {
  const [copied, setCopied] = useState(false);
  const highlightedHtml = useMemo(() => highlightCode(code, language), [code, language]);

  const handleCopyCode = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const buttonClass = 'flex items-center gap-1 rounded px-2 py-1 text-2xs font-semibold text-muted transition-colors hover:bg-line hover:text-ink';

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-line bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-line bg-subtle py-1 pl-3 pr-1">
        <span className="truncate font-mono text-2xs text-muted">{filePath || language || 'code'}</span>
        <div className="flex shrink-0 items-center">
          {onApplyCode && (
            <button type="button" onClick={() => onApplyCode(code, filePath)} className={buttonClass}>
              <FileDiff className="h-3.5 w-3.5" aria-hidden="true" />
              Review as change
            </button>
          )}
          <button type="button" onClick={handleCopyCode} className={buttonClass}>
            {copied ? <Check className="h-3.5 w-3.5 text-ok" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>
      <pre className="code-light overflow-x-auto p-3 font-mono text-xs leading-relaxed text-ink">
        <code dangerouslySetInnerHTML={{ __html: highlightedHtml }} />
      </pre>
    </div>
  );
}

function MarkdownTable({ rows }) {
  if (!rows || rows.length === 0) return null;

  const headerRow = rows[0];
  const isSeparator = (r) => r.every(cell => /^[-:]+$/.test(cell.trim()));
  const dataRows = rows.slice(1).filter(r => !isSeparator(r));

  return (
    <div className="my-4 overflow-x-auto rounded-lg border border-black/[0.06] bg-white shadow-xs">
      <table className="min-w-full divide-y divide-black/[0.06] text-left text-xs">
        <thead className="bg-subtle">
          <tr>
            {headerRow.map((cell, idx) => (
              <th key={`th-${idx}`} className="px-4 py-3 font-bold text-ink">
                {renderInlineFormatting(cell)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-black/[0.04]">
          {dataRows.map((row, rIdx) => (
            <tr key={`tr-${rIdx}`} className="hover:bg-subtle/60 transition-colors">
              {row.map((cell, cIdx) => (
                <td key={`td-${rIdx}-${cIdx}`} className="px-4 py-3 text-ink">
                  {renderInlineFormatting(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function FormattedMessage({ content, isAssistant, onApplyCode }) {
  if (!content) return null;

  if (!isAssistant) {
    return <p className="whitespace-pre-wrap leading-relaxed text-sm">{content}</p>;
  }

  const lines = content.split('\n');
  const elements = [];
  let inCodeBlock = false;
  let codeLanguage = '';
  let codeBuffer = [];
  let currentParagraph = [];
  let tableBuffer = [];
  let lastDetectedFilePath = null;

  const flushParagraph = () => {
    if (currentParagraph.length > 0) {
      const text = currentParagraph.join('\n').trim();
      if (text) {
        elements.push(
          <p key={`p-${elements.length}`} className="leading-[1.75] text-ink text-sm my-2.5 font-normal">
            {renderInlineFormatting(text)}
          </p>
        );
      }
      currentParagraph = [];
    }
  };

  const flushTable = () => {
    if (tableBuffer.length > 0) {
      elements.push(<MarkdownTable key={`table-${elements.length}`} rows={tableBuffer} />);
      tableBuffer = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Table rows: | Col 1 | Col 2 |
    if (line.trim().startsWith('|') && line.trim().endsWith('|')) {
      flushParagraph();
      const cells = line
        .split('|')
        .slice(1, -1)
        .map(c => c.trim());
      tableBuffer.push(cells);
      continue;
    } else {
      flushTable();
    }

    // Detect File Header preceding a code block
    // E.g. ### 📄 `src/components/MyComponent.jsx` [Action: CREATE | UPDATE]
    const fileHeaderMatch = line.match(/###\s+(?:📄\s*)?(?:File:\s*)?`?([^`\n\r\[\]]+)`?\s*(?:\[Action:\s*([^\]]+)\])?/i);
    if (fileHeaderMatch && (line.includes('📄') || line.toLowerCase().includes('file:') || line.toLowerCase().includes('[action:'))) {
      lastDetectedFilePath = fileHeaderMatch[1].trim();
    }

    // Code block start / end
    if (line.trim().startsWith('```')) {
      if (inCodeBlock) {
        elements.push(
          <CodeBlock
            key={`code-${elements.length}`}
            language={codeLanguage}
            code={codeBuffer.join('\n')}
            filePath={lastDetectedFilePath}
            onApplyCode={onApplyCode}
          />
        );
        codeBuffer = [];
        inCodeBlock = false;
        codeLanguage = '';
        lastDetectedFilePath = null;
      } else {
        flushParagraph();
        inCodeBlock = true;
        const rawFence = line.trim().replace('```', '').trim();
        // Check if fence has inline file title e.g. ```javascript:src/utils.js
        if (rawFence.includes(':')) {
          const parts = rawFence.split(':');
          codeLanguage = parts[0];
          lastDetectedFilePath = parts[1];
        } else {
          codeLanguage = rawFence;
        }
      }
      continue;
    }

    if (inCodeBlock) {
      codeBuffer.push(line);
      continue;
    }

    // Headings
    if (line.startsWith('### ')) {
      flushParagraph();
      elements.push(
        <h4 key={`h3-${elements.length}`} className="text-sm font-bold text-ink tracking-tight mt-5 mb-2 flex items-center gap-2">
          <span>{renderInlineFormatting(line.replace('### ', ''))}</span>
        </h4>
      );
      continue;
    }

    if (line.startsWith('## ')) {
      flushParagraph();
      elements.push(
        <h3 key={`h2-${elements.length}`} className="text-base  font-bold text-ink tracking-tight mt-6 mb-2.5 pb-2 border-b border-black/[0.06] flex items-center justify-between">
          <span>{renderInlineFormatting(line.replace('## ', ''))}</span>
        </h3>
      );
      continue;
    }

    if (line.startsWith('# ')) {
      flushParagraph();
      elements.push(
        <h2 key={`h1-${elements.length}`} className="text-lg sm:text-xl font-bold text-ink tracking-tight mt-6 mb-3">
          {renderInlineFormatting(line.replace('# ', ''))}
        </h2>
      );
      continue;
    }

    // Blockquote
    if (line.startsWith('> ')) {
      flushParagraph();
      elements.push(
        <div key={`quote-${elements.length}`} className="my-3.5 pl-4 py-2 border-l-2 border-accent bg-accent-soft/40 rounded-r-xl text-sm text-ink italic">
          {renderInlineFormatting(line.replace('> ', ''))}
        </div>
      );
      continue;
    }

    // Bullet points
    if (line.trim().startsWith('- ') || line.trim().startsWith('* ')) {
      flushParagraph();
      const bulletText = line.trim().substring(2);
      elements.push(
        <div key={`li-${elements.length}`} className="flex items-start gap-2.5 my-1.5 pl-1.5 text-sm text-ink leading-relaxed">
          <span className="w-1.5 h-1.5 rounded-full bg-faint mt-2 flex-shrink-0" />
          <span className="flex-1">{renderInlineFormatting(bulletText)}</span>
        </div>
      );
      continue;
    }

    // Numbered lists (1. 2. 3.)
    const numberedMatch = line.trim().match(/^(\d+)\.\s+(.*)/);
    if (numberedMatch) {
      flushParagraph();
      const num = numberedMatch[1];
      const text = numberedMatch[2];
      elements.push(
        <div key={`num-${elements.length}`} className="flex items-start gap-2.5 my-1.5 pl-1.5 text-sm text-ink leading-relaxed">
          <span className="w-5 h-5 rounded-md bg-accent-soft text-accent font-bold text-2xs flex items-center justify-center flex-shrink-0 mt-0.5">
            {num}
          </span>
          <span className="flex-1">{renderInlineFormatting(text)}</span>
        </div>
      );
      continue;
    }

    // Empty lines
    if (!line.trim()) {
      flushParagraph();
      continue;
    }

    currentParagraph.push(line);
  }

  // An answer that was cut off can end inside a code block
  if (inCodeBlock && codeBuffer.length > 0) {
    elements.push(<CodeBlock key="code-open" language={codeLanguage} code={codeBuffer.join('\n')} filePath={lastDetectedFilePath} />);
  }
  flushParagraph();
  flushTable();

  return <div className="space-y-1">{elements}</div>;
}
