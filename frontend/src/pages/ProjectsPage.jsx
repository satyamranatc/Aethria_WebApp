import React from 'react';
import { useParams } from 'react-router-dom';
import { FolderGit2 } from 'lucide-react';
import ProjectCommandCenterPage from './ProjectCommandCenterPage';
import ProjectWorkspacePage from './ProjectWorkspacePage';
import { Button, EmptyState } from '../components/ui';

export default function ProjectsPage({ isAuthenticated, onOpenAuth }) {
  const { projectId } = useParams();

  if (!isAuthenticated) {
    return (
      <div className="flex h-full items-center justify-center">
        <EmptyState
          icon={FolderGit2}
          title="Sign in to see your projects"
          action={
            <Button variant="primary" onClick={() => onOpenAuth()}>
              Sign in
            </Button>
          }
        >
          Projects are private to your account.
        </EmptyState>
      </div>
    );
  }
  return projectId ? <ProjectWorkspacePage key={projectId} projectId={projectId} /> : <ProjectCommandCenterPage />;
}
