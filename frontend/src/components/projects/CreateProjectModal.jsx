import React, { useState } from 'react';
import { createNewProject } from '../../services/projectService';
import { errorText } from '../../utils/format';
import { Button, Field, Modal, Notice, inputClass } from '../ui';

const PROJECT_TYPES = [
  ['fullstack', 'Full stack'],
  ['frontend', 'Frontend'],
  ['backend', 'Backend or API'],
  ['mobile', 'Mobile'],
  ['ai', 'AI application'],
  ['datascience', 'Data'],
  ['devops', 'Infrastructure'],
  ['library', 'Library'],
  ['other', 'Other']
];

export default function CreateProjectModal({ onClose, onCreated }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [projectType, setProjectType] = useState('fullstack');
  const [stack, setStack] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    if (!name.trim() || isSaving) return;
    const technologies = stack.split(',').map((t) => t.trim()).filter(Boolean);
    setIsSaving(true);
    setError('');
    try {
      const project = await createNewProject({
        name: name.trim(),
        description: description.trim(),
        projectType,
        technologies,
        framework: technologies.slice(0, 2).join(' / ') || PROJECT_TYPES.find(([id]) => id === projectType)[1]
      });
      onCreated(project);
    } catch (err) {
      setError(errorText(err, 'Could not create the project.'));
      setIsSaving(false);
    }
  };

  return (
    <Modal
      title="New project"
      description="Already have the code? Sync the folder from VS Code instead and it appears here by itself."
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="create-project" loading={isSaving} disabled={!name.trim()}>
            Create project
          </Button>
        </>
      }
    >
      <form id="create-project" onSubmit={submit} className="space-y-4">
        {error && <Notice tone="danger">{error}</Notice>}
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="payments-api" className={inputClass} />
        </Field>
        <Field label="Description">
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" className={inputClass} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type">
            <select value={projectType} onChange={(e) => setProjectType(e.target.value)} className={inputClass}>
              {PROJECT_TYPES.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Stack" hint="Separate with commas">
            <input value={stack} onChange={(e) => setStack(e.target.value)} placeholder="Express, MongoDB" className={inputClass} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
