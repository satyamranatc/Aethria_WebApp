import apiClient from './chatService';

export const STUDIO_VOICES = [
  { id: 'onwK4e9ZLuTAKqWW03F9', name: 'Daniel', style: 'calm' },
  { id: 'nPczCjzI2devNBz1zQrb', name: 'Brian', style: 'deep' },
  { id: 'JBFqnCBsd6RMkjVDRZzb', name: 'George', style: 'warm' },
  { id: 'N2lVS1w4EtoT3dr4eOWO', name: 'Callum', style: 'confident' },
  { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah', style: 'soft' },
  { id: 'qDuRKMlYmrm8trt5QyBn', name: 'Taksh', style: 'Indian English' }
];

const cache = new Map();

/** Object URL of the spoken text. Repeated phrases are only generated once. */
export async function fetchStudioSpeech(text, voiceId) {
  const key = `${voiceId}:${text}`;
  if (!cache.has(key)) {
    const response = await apiClient.post('/api/tts/studio', { text, voiceId }, { responseType: 'blob', timeout: 60000 });
    if (cache.size >= 30) {
      const [oldest, url] = cache.entries().next().value;
      URL.revokeObjectURL(url);
      cache.delete(oldest);
    }
    cache.set(key, URL.createObjectURL(response.data));
  }
  return cache.get(key);
}
