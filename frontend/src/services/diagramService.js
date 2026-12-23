import apiClient from './chatService';

/** With `current`, the AI edits that map. Without it, it draws a new one. */
export const generateDiagram = async (prompt, current = null) => {
  const response = await apiClient.post('/api/diagram/generate', { prompt, current }, { timeout: 180000 });
  return response.data?.diagram;
};
