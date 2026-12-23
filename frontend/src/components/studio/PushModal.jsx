import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import DiffView from '../projects/DiffView';
import { Badge, Button, Field, Modal, Notice, inputClass } from '../ui';
import { applyVoiceCanvasSync, planVoiceCanvasSync, proposeCodeChange } from '../../services/projectService';
import { buildCanvasDocument } from '../../utils/canvasDocument';
import { errorText, isLinked } from '../../utils/format';

const OPTIONS = [
  { id: 'smart', title: 'Fit it into my code', text: 'Aethria reads the project and proposes changes in its framework and styling.' },
  { id: 'page', title: 'Add it as one page', text: 'Saves the canvas as a standalone HTML file.' }
];

export default function PushModal({ project, canvasHtml, onClose }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState('smart');
  const [instruction, setInstruction] = useState('');
  const [filePath, setFilePath] = useState('voice-build.html');
  const [plan, setPlan] = useState(null);
  const [excluded, setExcluded] = useState([]);
  const [selected, setSelected] = useState(null);
  const [queued, setQueued] = useState(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (action, fallback) => {
    setIsBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(errorText(err, fallback));
    } finally {
      setIsBusy(false);
    }
  };

  const next = () =>
    run(async () => {
      if (mode === 'page') {
        const name = filePath.trim().replace(/\.html?$/i, '');
        if (!name) throw new Error('Enter a file name.');
        const change = await proposeCodeChange(project._id, {
          path: `${name}.html`,
          proposedContent: buildCanvasDocument(canvasHtml),
          description: 'Page built in Voice Studio'
        });
        setQueued([change.path]);
        return;
      }
      const result = await planVoiceCanvasSync(project._id, { canvasHtml, customInstruction: instruction.trim() });
      setPlan(result);
      setSelected(result.proposals[0].path);
      setExcluded([]);
    }, 'Could not plan the change.');

  const send = () =>
    run(async () => {
      const proposals = plan.proposals.filter((p) => !excluded.includes(p.path));
      const result = await applyVoiceCanvasSync(project._id, { proposals, summary: plan.summary, workspaceType: plan.scan?.workspaceType });
      setQueued(result.changes.map((c) => c.path));
    }, 'Could not send the change.');

  if (queued) {
    return (
      <Modal
        title={queued.length === 1 ? 'Change ready to review' : `${queued.length} changes ready to review`}
        onClose={onClose}
        footer={
          <>
            <Button onClick={onClose}>Keep building</Button>
            <Button variant="primary" onClick={() => navigate(`/projects/${project._id}?view=changes`)}>
              Review changes
            </Button>
          </>
        }
      >
        <ul className="space-y-1 font-mono text-xs text-ink">
          {queued.map((path) => (
            <li key={path}>{path}</li>
          ))}
        </ul>
        <p className="mt-4 text-xs leading-relaxed text-muted">
          {isLinked(project)
            ? `Approve here or in VS Code. Nothing is written to your ${project.name} folder before that.`
            : 'This project is not connected to VS Code yet. Connect it from the Account page so approved changes reach your disk.'}
        </p>
      </Modal>
    );
  }

  if (plan) {
    const current = plan.proposals.find((p) => p.path === selected);
    const count = plan.proposals.length - excluded.length;
    return (
      <Modal
        title="Check the plan"
        description={plan.summary}
        width="max-w-5xl"
        onClose={onClose}
        footer={
          <>
            <Button className="mr-auto" disabled={isBusy} onClick={() => setPlan(null)}>
              Back
            </Button>
            <Button variant="primary" loading={isBusy} disabled={count === 0} onClick={send}>
              Send {count} {count === 1 ? 'file' : 'files'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {error && <Notice tone="danger">{error}</Notice>}
          {plan.skipped?.length > 0 && <Notice>Left out: {plan.skipped.map((s) => `${s.path} (${s.reason})`).join(', ')}</Notice>}
          {plan.dependenciesRequired?.length > 0 && <Notice>Install first: {plan.dependenciesRequired.join(', ')}</Notice>}
          <div className="flex flex-wrap gap-1.5">
            <Badge>{plan.scan?.framework}</Badge>
            <Badge>{plan.scan?.stylingSystem}</Badge>
          </div>
          <div className="flex h-[52vh] flex-col overflow-hidden rounded-lg border border-line md:flex-row">
            <ul className="max-h-36 shrink-0 overflow-y-auto border-b border-line md:max-h-none md:w-64 md:border-b-0 md:border-r">
              {plan.proposals.map((p) => (
                <li key={p.path} className={`flex items-start gap-2 px-3 py-2 ${p.path === selected ? 'bg-accent-soft' : ''}`}>
                  <input
                    type="checkbox"
                    aria-label={`Include ${p.path}`}
                    checked={!excluded.includes(p.path)}
                    onChange={() => setExcluded((list) => (list.includes(p.path) ? list.filter((x) => x !== p.path) : [...list, p.path]))}
                    className="mt-0.5 accent-accent"
                  />
                  <button type="button" onClick={() => setSelected(p.path)} className="min-w-0 flex-1 text-left">
                    <span className="block break-all font-mono text-2xs font-semibold text-ink">{p.path}</span>
                    <span className="mt-0.5 block text-2xs text-muted">{p.type === 'create' ? 'New file' : 'Update'}</span>
                  </button>
                </li>
              ))}
            </ul>
            {current && (
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                <p className="border-b border-line px-4 py-2 text-xs text-muted">{current.description}</p>
                <DiffView key={current.path} before={current.originalContent} after={current.proposedContent} path={current.path} />
              </div>
            )}
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title={`Send to ${project.name}`}
      description="You review every change before it reaches your disk."
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={isBusy} onClick={next}>
            {isBusy && mode === 'smart' ? 'Reading the project' : 'Continue'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Notice tone="danger">{error}</Notice>}
        <fieldset className="space-y-2">
          <legend className="sr-only">How to add it</legend>
          {OPTIONS.map((option) => (
            <label key={option.id} className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${mode === option.id ? 'border-accent bg-accent-soft' : 'border-line hover:bg-subtle'}`}>
              <input type="radio" name="push-mode" checked={mode === option.id} onChange={() => setMode(option.id)} className="mt-0.5 accent-accent" />
              <span>
                <span className="block text-sm font-semibold text-ink">{option.title}</span>
                <span className="block text-xs text-muted">{option.text}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {mode === 'smart' ? (
          <Field label="Anything to keep in mind?">
            <input value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="Keep the existing logo and routes" className={inputClass} />
          </Field>
        ) : (
          <Field label="File" hint="Path from the project root">
            <input value={filePath} onChange={(e) => setFilePath(e.target.value)} className={`${inputClass} font-mono`} />
          </Field>
        )}
      </div>
    </Modal>
  );
}
