import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchStudioSpeech } from '../services/studioSpeechService';

const SILENCE_MS = 8000;

/**
 * Microphone and spoken replies for Voice Studio.
 * Hands-free starts and stops only with the microphone button: after a reply is
 * spoken it listens again, and a typed command never turns the microphone on.
 */
export function useStudioVoice({ onCommand, voiceId, isSpeechOn }) {
  const [status, setStatus] = useState('idle'); // idle | listening | speaking
  const [interim, setInterim] = useState('');
  const [error, setError] = useState('');

  const recognitionRef = useRef(null);
  const audioRef = useRef(null);
  const silenceRef = useRef(null);
  const handsFreeRef = useRef(false);
  const speechRunRef = useRef(0);
  const latest = useRef({});
  useEffect(() => {
    latest.current = { onCommand, voiceId, isSpeechOn };
  });

  const stopSpeech = useCallback(() => {
    speechRunRef.current += 1;
    audioRef.current?.pause();
    audioRef.current = null;
    window.speechSynthesis?.cancel();
    setStatus((s) => (s === 'speaking' ? 'idle' : s));
  }, []);

  const stopRecognition = useCallback(() => {
    clearTimeout(silenceRef.current);
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    recognition?.abort();
    setInterim('');
    setStatus((s) => (s === 'listening' ? 'idle' : s));
  }, []);

  const stop = useCallback(() => {
    handsFreeRef.current = false;
    stopRecognition();
    stopSpeech();
  }, [stopRecognition, stopSpeech]);

  const listen = useCallback(() => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      handsFreeRef.current = false;
      setError('This browser has no speech recognition. Type below, or open Aethria in Chrome or Edge.');
      return;
    }
    stopRecognition();
    stopSpeech();
    setError('');

    const recognition = new Recognition();
    recognition.interimResults = true;
    recognition.lang = 'en-IN';
    let heard = '';
    const restartSilenceTimer = () => {
      clearTimeout(silenceRef.current);
      silenceRef.current = setTimeout(() => recognition.stop(), SILENCE_MS);
    };

    recognition.onresult = (event) => {
      const results = Array.from(event.results);
      heard = results.filter((r) => r.isFinal).map((r) => r[0].transcript).join(' ').trim();
      setInterim(results.map((r) => r[0].transcript).join(' '));
      restartSilenceTimer();
    };
    recognition.onerror = (event) => {
      if (event.error === 'aborted' || event.error === 'no-speech') return;
      handsFreeRef.current = false;
      setError(event.error === 'not-allowed' ? 'The microphone is blocked. Allow it in the browser address bar.' : 'The microphone stopped working. Try again.');
    };
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      clearTimeout(silenceRef.current);
      recognitionRef.current = null;
      setInterim('');
      setStatus('idle');
      if (heard) latest.current.onCommand(heard);
      else handsFreeRef.current = false; // Nobody spoke, so stop listening
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setStatus('listening');
      restartSilenceTimer();
    } catch {
      recognitionRef.current = null;
      setError('The microphone could not start. Try again.');
    }
  }, [stopRecognition, stopSpeech]);

  const start = useCallback(() => {
    handsFreeRef.current = true;
    listen();
  }, [listen]);

  /** Speaks a reply, then listens again in hands-free mode. Never throws: the text is on screen anyway. */
  const speak = useCallback(
    async (text, { force = false } = {}) => {
      stopSpeech();
      const run = speechRunRef.current;
      const isCurrent = () => speechRunRef.current === run;

      if (text && (force || latest.current.isSpeechOn)) {
        setStatus('speaking');
        try {
          const url = await fetchStudioSpeech(text, latest.current.voiceId);
          if (!isCurrent()) return;
          await new Promise((resolve, reject) => {
            const audio = new Audio(url);
            audioRef.current = audio;
            audio.onended = resolve;
            audio.onpause = resolve;
            audio.onerror = reject;
            audio.play().catch(reject);
          });
        } catch {
          if (isCurrent() && window.speechSynthesis) {
            await new Promise((resolve) => {
              const utterance = new SpeechSynthesisUtterance(text);
              utterance.onend = resolve;
              utterance.onerror = resolve;
              // Some browsers never report the end when no voice is installed
              setTimeout(resolve, 3000 + text.length * 90);
              window.speechSynthesis.speak(utterance);
            });
          }
        }
        if (!isCurrent()) return;
        setStatus('idle');
      }
      if (handsFreeRef.current && !force) listen();
    },
    [listen, stopSpeech]
  );

  useEffect(() => stop, [stop]);

  return { status, interim, error, clearError: useCallback(() => setError(''), []), start, stop, stopSpeech, speak };
}
