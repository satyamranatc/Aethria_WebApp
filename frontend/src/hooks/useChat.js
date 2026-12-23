import { useCallback, useEffect, useRef, useState } from 'react';
import { sendChatRequest } from '../services/chatService';
import { deleteSavedConversation, fetchSavedConversations, saveConversation, updateSavedConversation } from '../services/authService';
import { errorText } from '../utils/format';

const STORAGE_KEY = 'voicebox_sessions';
const LOCAL_PREFIX = 'session-';
const DEFAULT_TITLE = 'New conversation';
const isLocal = (id) => String(id).startsWith(LOCAL_PREFIX);

const cleanMessages = (msgs) => {
  if (!Array.isArray(msgs)) return [];
  return msgs.filter((m) => {
    const text = (m?.content || '').toLowerCase();
    return !text.includes('voicebox') && !text.includes('how can i help you today');
  });
};

const createInitialSession = () => ({
  id: `${LOCAL_PREFIX}${Date.now()}`,
  title: DEFAULT_TITLE,
  createdAt: Date.now(),
  messages: []
});

const makeMessage = (role, content, extra = {}) => ({
  id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  role,
  content,
  timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  ...extra
});

const titleFor = (session, firstText) => {
  if (session.messages.some((m) => m.role === 'user') || !firstText) return session.title;
  return firstText.length > 48 ? `${firstText.slice(0, 48)}...` : firstText;
};

function readSessions() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(parsed) && parsed.length > 0) return parsed.map((s) => ({ ...s, messages: cleanMessages(s.messages) }));
  } catch {
    // Start fresh when the saved copy is damaged
  }
  return [createInitialSession()];
}

export function useChat({ onAssistantReply, isAuthenticated } = {}) {
  const [sessions, setSessions] = useState(readSessions);
  const [activeSessionId, setActiveSessionId] = useState(() => sessions[0].id);
  const [isLoading, setIsLoading] = useState(false);

  const sessionsRef = useRef(sessions);
  const savedIds = useRef(new Map()); // local id -> promise of the cloud id
  const cloudIds = useRef(new Map()); // local id -> cloud id, once saved
  const wasAuthenticated = useRef(isAuthenticated);

  const commit = useCallback((next) => {
    sessionsRef.current = typeof next === 'function' ? next(sessionsRef.current) : next;
    setSessions(sessionsRef.current);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
    } catch {
      // Storage is full or blocked
    }
  }, [sessions]);

  useEffect(() => {
    if (!isAuthenticated) {
      // After signing out, the next person on this browser must not see these conversations
      if (wasAuthenticated.current) {
        const fresh = createInitialSession();
        savedIds.current.clear();
        commit([fresh]);
        setActiveSessionId(fresh.id);
      }
      wasAuthenticated.current = false;
      return;
    }
    wasAuthenticated.current = true;
    let active = true;
    fetchSavedConversations()
      .then((cloud) => {
        if (!active || !Array.isArray(cloud) || cloud.length === 0) return;
        const unsaved = sessionsRef.current.filter((s) => isLocal(s.id) && s.messages.length > 0);
        const merged = [...unsaved, ...cloud.map((s) => ({ ...s, messages: cleanMessages(s.messages) }))];
        commit(merged);
        setActiveSessionId((id) => (merged.some((s) => s.id === id) ? id : merged[0].id));
      })
      .catch((err) => console.warn('Could not load saved conversations:', err.message));
    return () => {
      active = false;
    };
  }, [isAuthenticated, commit]);

  const currentSession = sessions.find((s) => s.id === activeSessionId) || sessions[0];

  /** A conversation starts with a local id and gets its cloud id on the first save. */
  const persist = useCallback(
    async (startId) => {
      if (!isAuthenticated) return;
      const id = cloudIds.current.get(startId) || startId;
      const session = sessionsRef.current.find((s) => s.id === id);
      if (!session) return;
      const payload = { title: session.title, messages: session.messages.filter((m) => !m.isError) };
      try {
        if (!isLocal(id)) {
          await updateSavedConversation(id, payload);
          return;
        }
        const saving = savedIds.current.get(id);
        if (saving) {
          await updateSavedConversation(await saving, payload);
          return;
        }
        const request = saveConversation(payload).then((saved) => saved.id);
        savedIds.current.set(id, request);
        const cloudId = await request;
        cloudIds.current.set(id, cloudId);
        commit((prev) => prev.map((s) => (s.id === id ? { ...s, id: cloudId } : s)));
        setActiveSessionId((current) => (current === id ? cloudId : current));
      } catch (err) {
        savedIds.current.delete(id);
        console.warn('Could not save the conversation:', err.message);
      }
    },
    [isAuthenticated, commit]
  );

  const append = useCallback(
    (startId, newMessages) => {
      const id = cloudIds.current.get(startId) || startId;
      const firstText = newMessages.find((m) => m.role === 'user')?.content;
      commit((prev) =>
        prev.map((s) => (s.id === id ? { ...s, title: titleFor(s, firstText), updatedAt: new Date().toISOString(), messages: [...s.messages, ...newMessages] } : s))
      );
    },
    [commit]
  );

  const sendMessage = useCallback(
    async (content) => {
      const text = content?.trim();
      if (!text || isLoading) return;
      const id = currentSession.id;

      append(id, [makeMessage('user', text)]);
      setIsLoading(true);
      try {
        const history = sessionsRef.current.find((s) => s.id === (cloudIds.current.get(id) || id)).messages.filter((m) => !m.isError);
        const data = await sendChatRequest({ messages: history });
        const reply = makeMessage('assistant', data.message.content, { model: data.model });
        append(id, [reply]);
        onAssistantReply?.(reply);
      } catch (err) {
        append(id, [makeMessage('assistant', errorText(err, 'The message could not be sent.'), { isError: true })]);
      } finally {
        setIsLoading(false);
        persist(id);
      }
    },
    [currentSession, isLoading, append, persist, onAssistantReply]
  );

  const appendVoiceTurn = useCallback(
    (userMsg, assistantMsg) => {
      const turn = [userMsg, assistantMsg].filter(Boolean);
      if (turn.length === 0) return;
      append(currentSession.id, turn);
      persist(currentSession.id);
    },
    [currentSession, append, persist]
  );

  const appendVoiceSummary = useCallback(
    (summary) => {
      if (!summary) return;
      append(currentSession.id, [makeMessage('assistant', `## Voice session summary\n\n${summary}`)]);
      persist(currentSession.id);
    },
    [currentSession, append, persist]
  );

  const createNewSession = useCallback(() => {
    if (currentSession.messages.length === 0) return;
    const fresh = createInitialSession();
    commit((prev) => [fresh, ...prev.filter((s) => s.messages.length > 0)]);
    setActiveSessionId(fresh.id);
  }, [currentSession, commit]);

  const deleteSession = useCallback(
    async (id) => {
      const rest = sessionsRef.current.filter((s) => s.id !== id);
      const next = rest.length > 0 ? rest : [createInitialSession()];
      commit(next);
      setActiveSessionId((current) => (current === id ? next[0].id : current));
      if (!isAuthenticated || isLocal(id)) return;
      try {
        await deleteSavedConversation(id);
      } catch (err) {
        console.warn('Could not delete the saved conversation:', err.message);
      }
    },
    [isAuthenticated, commit]
  );

  return {
    sessions,
    activeSessionId: currentSession.id,
    setActiveSessionId,
    createNewSession,
    deleteSession,
    messages: currentSession.messages,
    isLoading,
    sendMessage,
    appendVoiceTurn,
    appendVoiceSummary
  };
}
