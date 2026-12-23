import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { API_BASE_URL } from '../services/chatService';

/**
 * Live link to the phone remote. The server puts each account in its own rooms,
 * so a phone can only reach the studio of the user who is signed in on it.
 */
export function useStudioRemote({ enabled, roomCode, handlers, state }) {
  const [isOnline, setIsOnline] = useState(false);
  const [hasPhone, setHasPhone] = useState(false);
  const [error, setError] = useState('');
  const socketRef = useRef(null);
  const latest = useRef({});
  useEffect(() => {
    latest.current = { handlers, state, roomCode };
  });

  const emit = useCallback((event, payload) => {
    if (socketRef.current?.connected) socketRef.current.emit(event, payload);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const socket = io(API_BASE_URL, {
      transports: ['websocket', 'polling'],
      auth: (done) => done({ token: localStorage.getItem('voicebox_token') })
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setIsOnline(true);
      setError('');
      socket.emit('studio:join', { roomId: latest.current.roomCode, role: 'desktop' });
    });
    socket.on('disconnect', () => {
      setIsOnline(false);
      setHasPhone(false);
    });
    socket.on('connect_error', (err) => {
      setIsOnline(false);
      setError(err.message === 'Sign in to use the phone remote.' ? err.message : 'Could not reach the sync server. Trying again.');
    });
    socket.on('studio:peer_status', (data) => {
      setHasPhone(Boolean(data.hasMobile));
      // A phone that has just joined needs the current state
      if (data.joinedRole === 'mobile') socket.emit('studio:state_update', latest.current.state);
    });
    socket.on('studio:remote_voice_command', (data) => data?.text && latest.current.handlers.onCommand(data.text));
    socket.on('studio:remote_control_action', (data) => data?.action && latest.current.handlers.onAction(data.action, data.payload));
    socket.on('studio:project_selected', (data) => data?.projectId && latest.current.handlers.onSelectProject(data.projectId));
    socket.on('studio:project_created', (data) => data?.project && latest.current.handlers.onProjectCreated(data.project));

    return () => {
      socket.disconnect();
      socketRef.current = null;
      setIsOnline(false);
      setHasPhone(false);
    };
  }, [enabled]);

  useEffect(() => {
    if (roomCode) emit('studio:join', { roomId: roomCode, role: 'desktop' });
  }, [roomCode, emit]);

  const snapshot = JSON.stringify(state);
  useEffect(() => {
    emit('studio:state_update', JSON.parse(snapshot));
  }, [snapshot, emit]);

  return { isOnline, hasPhone, error, emit };
}
