import apiClient from './chatService';

// A 30 second limit cuts off real AI answers
const AI_REQUEST = { timeout: 180000 };

// Projects CRUD & Filters
export const fetchUserProjects = async (params = {}) => {
  const token = typeof window !== "undefined" ? localStorage.getItem("voicebox_token") : null;
  if (!token) return [];
  try {
    const response = await apiClient.get('/api/projects', { params });
    return response.data?.projects || [];
  } catch (err) {
    if (err.response?.status === 401) {
      return [];
    }
    throw err;
  }
};

export const createNewProject = async (projectData) => {
  const response = await apiClient.post('/api/projects', projectData);
  return response.data?.project || null;
};

export const fetchProjectDetails = async (projectId) => {
  const response = await apiClient.get(`/api/projects/${projectId}`);
  return response.data || null;
};

export const updateProjectDetails = async (projectId, updates) => {
  const response = await apiClient.patch(`/api/projects/${projectId}`, updates);
  return response.data?.project || null;
};

export const deleteProject = async (projectId) => {
  const response = await apiClient.delete(`/api/projects/${projectId}`);
  return response.data;
};

// Files & Folders CRUD
export const fetchProjectFileTree = async (projectId) => {
  const response = await apiClient.get(`/api/projects/${projectId}/files`);
  return response.data?.files || [];
};

export const fetchProjectFileContent = async (projectId, fileId) => {
  const response = await apiClient.get(`/api/projects/${projectId}/files/${fileId}`);
  return response.data?.file || null;
};

export const createProjectFile = async (projectId, { filePath, content = '' }) => {
  const response = await apiClient.post(`/api/projects/${projectId}/files`, { filePath, content });
  return response.data?.file || null;
};

export const updateProjectFileContent = async (projectId, fileId, content) => {
  const response = await apiClient.put(`/api/projects/${projectId}/files/${fileId}`, { content });
  return response.data?.file || null;
};

export const deleteProjectFile = async (projectId, fileId) => {
  const response = await apiClient.delete(`/api/projects/${projectId}/files/${fileId}`);
  return response.data;
};

export const renameProjectFile = async (projectId, fileId, newPath) => {
  const response = await apiClient.patch(`/api/projects/${projectId}/files/${fileId}/rename`, { newPath });
  return response.data?.file || null;
};

// AI File Creation & Code Refactoring
export const aiGenerateNewFile = async (projectId, prompt, targetPath = '') => {
  const response = await apiClient.post(`/api/projects/${projectId}/ai/generate-file`, { prompt, targetPath }, AI_REQUEST);
  return response.data || null;
};

export const aiEditExistingFile = async (projectId, fileId, prompt) => {
  const response = await apiClient.post(`/api/projects/${projectId}/ai/edit-file`, { fileId, prompt }, AI_REQUEST);
  return response.data || null;
};

// Kanban Tasks
export const fetchProjectTasks = async (projectId) => {
  const response = await apiClient.get(`/api/projects/${projectId}/tasks`);
  return response.data?.tasks || [];
};

export const createProjectTask = async (projectId, taskData) => {
  const response = await apiClient.post(`/api/projects/${projectId}/tasks`, taskData);
  return response.data?.task || null;
};

export const updateProjectTask = async (projectId, taskId, updates) => {
  const response = await apiClient.patch(`/api/projects/${projectId}/tasks/${taskId}`, updates);
  return response.data?.task || null;
};

export const deleteProjectTask = async (projectId, taskId) => {
  const response = await apiClient.delete(`/api/projects/${projectId}/tasks/${taskId}`);
  return response.data;
};

// Code Quality & Issues
export const fetchProjectIssues = async (projectId) => {
  const response = await apiClient.get(`/api/projects/${projectId}/issues`);
  return response.data?.issues || [];
};

export const resolveProjectIssue = async (projectId, issueId, status = 'resolved') => {
  const response = await apiClient.patch(`/api/projects/${projectId}/issues/${issueId}/resolve`, { status });
  return response.data?.issue || null;
};

// AI Intelligence & Actions
export const analyzeProjectWithAi = async (projectId) => {
  const response = await apiClient.post(`/api/projects/${projectId}/ai/analyze`, {}, AI_REQUEST);
  return response.data?.analysis || null;
};

export const runComprehensiveCodeReview = async (projectId) => {
  const response = await apiClient.post(`/api/projects/${projectId}/ai/review`, {}, AI_REQUEST);
  return response.data || null;
};

export const fetchNextBestActionPlan = async (projectId) => {
  const response = await apiClient.get(`/api/projects/${projectId}/ai/next-action`, AI_REQUEST);
  return response.data?.plan || null;
};

export const generateProjectTasksFromAi = async (projectId, prompt = '') => {
  const response = await apiClient.post(`/api/projects/${projectId}/ai/generate-tasks`, { prompt }, AI_REQUEST);
  return response.data?.tasks || [];
};

/** Returns { message, sources: [{ path, start, end }] } */
export const chatWithProjectAi = async (projectId, { message, activeFilePath = '', activeFileContent, history = [] }) => {
  const response = await apiClient.post(
    `/api/projects/${projectId}/ai/chat`,
    { prompt: { message, activeFilePath, activeFileContent, history } },
    AI_REQUEST
  );
  return { message: response.data?.message?.content || '', sources: response.data?.sources || [] };
};

// Remote Changes
export const proposeCodeChange = async (projectId, { path, originalContent, proposedContent, description, diff }) => {
  const response = await apiClient.post(`/api/projects/${projectId}/changes`, {
    projectId,
    path,
    originalContent,
    proposedContent,
    description,
    diff
  });
  return response.data?.change || null;
};

export const fetchProjectChanges = async (projectId, status = '') => {
  const url = status ? `/api/projects/${projectId}/changes?status=${status}` : `/api/projects/${projectId}/changes`;
  const response = await apiClient.get(url);
  return response.data?.changes || [];
};

export const updateProjectChangeStatus = async (projectId, changeId, status) => {
  const response = await apiClient.patch(`/api/projects/${projectId}/changes/${changeId}`, { status });
  return response.data?.change || null;
};

/** Only the VS Code extension may report 'applied', after it has written the file. */
export const approveProjectChange = async (projectId, changeId) => {
  return await updateProjectChangeStatus(projectId, changeId, 'approved');
};

export const rejectProjectChange = async (projectId, changeId) => {
  return await updateProjectChangeStatus(projectId, changeId, 'rejected');
};

export const proposeAiCodePlan = async (projectId, { prompt, targetFilePath = '' }) => {
  const response = await apiClient.post(`/api/projects/${projectId}/ai/plan-and-propose`, {
    prompt,
    targetFilePath
  }, AI_REQUEST);
  return response.data || null;
};

export const fetchProjectArchitectureGraph = async (projectId) => {
  const response = await apiClient.get(`/api/projects/${projectId}/ai/architecture-graph`, AI_REQUEST);
  return response.data?.architecture || null;
};

export const syncVoiceCanvasToWorkspace = async (projectId, { canvasHtml, customInstruction = "", action = "" }) => {
  const response = await apiClient.post(`/api/projects/${projectId}/ai/sync-voice-canvas`, {
    canvasHtml,
    customInstruction,
    action
  }, AI_REQUEST);
  return response.data || null;
};

export const planVoiceCanvasSync = async (projectId, { canvasHtml, customInstruction = "" }) => {
  const response = await apiClient.post(`/api/projects/${projectId}/ai/plan-voice-canvas-sync`, {
    canvasHtml,
    customInstruction
  }, AI_REQUEST);
  return response.data || null;
};

export const applyVoiceCanvasSync = async (projectId, { proposals, summary, workspaceType }) => {
  const response = await apiClient.post(`/api/projects/${projectId}/ai/apply-voice-canvas-sync`, {
    proposals,
    summary,
    workspaceType
  });
  return response.data || null;
};

