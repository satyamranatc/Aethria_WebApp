import React, { useState, useCallback, useEffect, lazy, Suspense } from 'react';
import { Routes, Route, useNavigate, Navigate } from 'react-router-dom';
import LandingPage from './pages/LandingPage';
import ChatWorkspace from './pages/ChatWorkspace';
import AuthModal from './components/auth/AuthModal';
import AppShell from './components/app/AppShell';
import CommandPalette from './components/app/CommandPalette';
import { ToastProvider } from './components/ui';

const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const ProjectsPage = lazy(() => import('./pages/ProjectsPage'));
const CanvasPage = lazy(() => import('./pages/CanvasPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const ContinuousVoiceOverlay = lazy(() => import('./components/voice/ContinuousVoiceOverlay'));
const VoiceStudioPage = lazy(() => import('./pages/VoiceStudioPage'));

import { useAuth } from './hooks/useAuth';
import { useChat } from './hooks/useChat';
import { useSpeechRecognition } from './hooks/useSpeechRecognition';
import { useSpeechSynthesis } from './hooks/useSpeechSynthesis';
import { useContinuousVoice } from './hooks/useContinuousVoice';

export default function App() {
  const navigate = useNavigate();

  const [promptText, setPromptText] = useState('');
  const [selectedVoiceGender, setSelectedVoiceGender] = useState('female');
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authMessageHint, setAuthMessageHint] = useState('');
  const [isContinuousVoiceOpen, setIsContinuousVoiceOpen] = useState(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);

  // Authentication hook
  const {
    user,
    isAuthenticated,
    isAuthLoading,
    authError,
    setAuthError,
    login,
    register,
    logout,
    updateUser
  } = useAuth();

  // Speech synthesis hook (for individual message playbacks)
  const { isPlayingAudio, speakingMessageId, speakText, stopAudio } = useSpeechSynthesis();

  // Speech recognition hook (for manual prompt microphone)
  const { isListening, toggleListening, stopListening } = useSpeechRecognition({
    onResult: (text) => setPromptText(text)
  });

  // Chat hook with cloud session synchronization
  const {
    sessions,
    activeSessionId,
    setActiveSessionId,
    createNewSession,
    deleteSession,
    messages,
    isLoading,
    sendMessage,
    appendVoiceTurn,
    appendVoiceSummary
  } = useChat({
    isAuthenticated,
    onAssistantReply: (reply) => {
      if (isListening || isPlayingAudio) {
        speakText(reply.content, reply.id, selectedVoiceGender);
      }
    }
  });

  // Continuous Full-Duplex Voice Hook
  const {
    voiceState,
    isMuted,
    currentLiveTranscript,
    lastAssistantReply,
    micVolume,
    voiceGender: continuousVoiceGender,
    errorMessage: continuousVoiceError,
    setVoiceGender: setContinuousVoiceGender,
    startContinuousVoice,
    stopContinuousVoice,
    toggleMute,
    togglePause,
    replayLastResponse
  } = useContinuousVoice({
    initialMessages: messages,
    selectedVoiceGender: selectedVoiceGender,
    onTurnComplete: (userMsg, aiMsg) => {
      appendVoiceTurn(userMsg, aiMsg);
    },
    onSessionSummary: (summary) => {
      appendVoiceSummary(summary);
    }
  });

  // Launch Continuous Voice Mode
  const handleOpenContinuousVoice = useCallback(async () => {
    stopAudio();
    stopListening();
    setIsContinuousVoiceOpen(true);
    await startContinuousVoice();
  }, [stopAudio, stopListening, startContinuousVoice]);

  // Exit Continuous Voice Mode
  const handleCloseContinuousVoice = useCallback(async () => {
    await stopContinuousVoice();
    setIsContinuousVoiceOpen(false);
  }, [stopContinuousVoice]);

  // Send message handler
  const handleSendMessage = useCallback((textOverride) => {
    const textToSend = textOverride || promptText;
    if (!textToSend.trim()) return;

    if (isListening) {
      stopListening();
    }
    setPromptText('');
    sendMessage(textToSend);
  }, [promptText, isListening, stopListening, sendMessage]);

  // Handle message audio playback
  const handleSpeakMessage = useCallback((content, id) => {
    speakText(content, id, selectedVoiceGender);
  }, [speakText, selectedVoiceGender]);

  // Handle voice gender switch
  const handleSelectVoiceGender = useCallback((gender) => {
    setSelectedVoiceGender(gender);
    setContinuousVoiceGender(gender);
    if (isPlayingAudio) {
      stopAudio();
    }
  }, [isPlayingAudio, stopAudio, setContinuousVoiceGender]);

  const handleOpenAuth = useCallback((hint = '') => {
    setAuthError(null);
    setAuthMessageHint(typeof hint === 'string' ? hint : '');
    setIsAuthModalOpen(true);
  }, [setAuthError]);

  const handleLogin = useCallback(async (creds) => {
    const result = await login(creds);
    if (result?.success) {
      setIsAuthModalOpen(false);
      navigate('/projects');
    }
  }, [login, navigate]);

  const handleRegister = useCallback(async (creds) => {
    const result = await register(creds);
    if (result?.success) {
      setIsAuthModalOpen(false);
      navigate('/projects');
    }
  }, [register, navigate]);

  const handleNewChat = useCallback(() => {
    createNewSession();
    navigate('/chat');
  }, [createNewSession, navigate]);

  const handleLogout = useCallback(() => {
    logout();
    navigate('/');
  }, [logout, navigate]);

  // Cmd+K / Ctrl+K
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const loading = (
    <div className="flex h-full min-h-60 items-center justify-center" role="status" aria-label="Loading">
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-line border-t-accent" />
    </div>
  );

  const chatPage = (
    <ChatWorkspace
      messages={messages}
      isLoading={isLoading}
      promptText={promptText}
      onChangePrompt={setPromptText}
      onSendMessage={handleSendMessage}
      isListening={isListening}
      onToggleListening={toggleListening}
      speakingMessageId={speakingMessageId}
      onSpeak={handleSpeakMessage}
      onStopAudio={stopAudio}
      sessions={sessions}
      activeSessionId={activeSessionId}
      onSelectSession={setActiveSessionId}
      onNewSession={createNewSession}
      onDeleteSession={deleteSession}
      isAuthenticated={isAuthenticated}
      onOpenContinuousVoice={handleOpenContinuousVoice}
      onOpenAuth={handleOpenAuth}
    />
  );
  const projectsPage = <ProjectsPage isAuthenticated={isAuthenticated} onOpenAuth={handleOpenAuth} />;
  const voiceStudioPage = <VoiceStudioPage user={user} isAuthenticated={isAuthenticated} onOpenAuth={handleOpenAuth} />;

  return (
    <ToastProvider>
      <Suspense fallback={loading}>
        <Routes>
          {/* Public Landing Page */}
          <Route
            path="/"
            element={
              <LandingPage
                onLaunchChat={() => {
                  if (isAuthenticated) {
                    navigate('/projects');
                  } else {
                    handleOpenAuth('Sign in to connect your codebase.');
                  }
                }}
                selectedVoiceGender={selectedVoiceGender}
                onSelectVoiceGender={handleSelectVoiceGender}
                user={user}
                isAuthenticated={isAuthenticated}
                onOpenProfile={() => navigate('/profile')}
                onOpenProjects={() => navigate('/projects')}
                onOpenBuilder={() => navigate('/builder')}
                onOpenAuth={handleOpenAuth}
                onLogout={logout}
              />
            }
          />

          <Route element={<AppShell user={user} onOpenAuth={handleOpenAuth} onOpenPalette={() => setIsPaletteOpen(true)} loading={loading} />}>
            <Route path="/projects" element={projectsPage} />
            <Route path="/projects/:projectId" element={projectsPage} />
            <Route path="/chat" element={chatPage} />
            <Route path="/chat/:sessionId" element={chatPage} />
            <Route path="/canvas" element={<CanvasPage isAuthenticated={isAuthenticated} />} />
            <Route path="/builder" element={voiceStudioPage} />
            <Route path="/voice-studio" element={voiceStudioPage} />
            <Route
              path="/profile"
              element={user ? <ProfilePage user={user} onUpdateUser={updateUser} onLogout={handleLogout} /> : <Navigate to="/" replace />}
            />
          </Route>

          {/* 404 Catch-All Page */}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>

        {/* Hands-free voice conversation */}
        {isContinuousVoiceOpen && (
          <ContinuousVoiceOverlay
            onClose={handleCloseContinuousVoice}
            voiceState={voiceState}
            isMuted={isMuted}
            micVolume={micVolume}
            currentLiveTranscript={currentLiveTranscript}
            lastAssistantReply={lastAssistantReply}
            voiceGender={continuousVoiceGender || selectedVoiceGender}
            onToggleMute={toggleMute}
            onTogglePause={togglePause}
            onSelectVoiceGender={handleSelectVoiceGender}
            onReplayLast={replayLastResponse}
            errorMessage={continuousVoiceError}
          />
        )}
      </Suspense>

      {isAuthModalOpen && (
        <AuthModal
          onClose={() => setIsAuthModalOpen(false)}
          onLogin={handleLogin}
          onRegister={handleRegister}
          isLoading={isAuthLoading}
          authError={authError}
          onClearError={() => setAuthError(null)}
          messageHint={authMessageHint}
        />
      )}
      {isPaletteOpen && <CommandPalette onClose={() => setIsPaletteOpen(false)} onNewChat={handleNewChat} />}
    </ToastProvider>
  );
}
