import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CONJUNCTIONS,
  LANGUAGE_BY_CODE,
  NUMBER_WORDS,
  SCALE_WORDS,
  UNIT_WORDS,
} from '../data/dictionaries.js';
import { normalizeText } from '../engine/fuzzyMatch.js';

const MIC_SILENCE_STOP_MS = 5000;

function isNumberToken(tok) {
  return (
    /^\d+(?:\.\d+)?$/.test(tok) ||
    Object.prototype.hasOwnProperty.call(NUMBER_WORDS, tok) ||
    Object.prototype.hasOwnProperty.call(SCALE_WORDS, tok)
  );
}

/**
 * Detects clearly unfinished/half-sentence dictation buffers so the idle timer
 * waits instead of cutting off a speaker mid-sentence.
 */
export function isIncompleteUtterance(rawText) {
  if (!rawText || typeof rawText !== 'string') return false;
  const trimmed = rawText.trim();
  if (!trimmed) return false;

  // Ends with trailing comma, semicolon, or hyphen
  if (/[,;\-]\s*$/.test(trimmed)) {
    return true;
  }

  const norm = normalizeText(trimmed);
  if (!norm) return false;
  const tokens = norm.split(' ').filter(Boolean);
  if (tokens.length === 0) return false;

  const last = tokens[tokens.length - 1];
  const prev = tokens.length >= 2 ? tokens[tokens.length - 2] : null;

  // Ends with a conjunction ("2 kg rice and", "rice aur")
  if (CONJUNCTIONS.has(last)) {
    return true;
  }

  // Ends with an unfinished command prefix
  const danglingPrefixes = [
    'put',
    'put on',
    'add',
    'add to',
    'send',
    'send reminder',
    'send reminder to',
    'reminder to',
    'remove',
    'delete',
    'make',
    'change',
    'set',
    'add customer',
    'new customer',
    'one more',
    'another',
    'also',
    'more',
  ];
  if (danglingPrefixes.includes(norm)) {
    return true;
  }
  if (/^add\s+\S+\s+more$/.test(norm)) {
    return true;
  }

  // Ends with "<number> <unit>" without an item name (e.g. "2 kg", "2 kg rice, 3 kg")
  if (UNIT_WORDS.has(last) && prev && isNumberToken(prev)) {
    const beforeNum = tokens.length >= 3 ? tokens[tokens.length - 3] : null;
    // Allow "make rice 3 kg" (preceded by a non-unit, non-number item word without comma)
    const isTrailingSetQty =
      (tokens[0] === 'make' || tokens[0] === 'change' || tokens[0] === 'set') &&
      beforeNum &&
      !isNumberToken(beforeNum) &&
      !UNIT_WORDS.has(beforeNum);
    if (!isTrailingSetQty) {
      return true;
    }
  }

  // Trailing bare number right after a comma or conjunction ("2 kg rice, 1" or "2 kg rice and 3")
  if (isNumberToken(last)) {
    const commaSplit = trimmed.split(/[,;]/);
    const lastClause = normalizeText(commaSplit[commaSplit.length - 1] || '');
    const lastClauseTokens = lastClause.split(' ').filter(Boolean);
    if (
      (commaSplit.length > 1 && lastClauseTokens.every((t) => isNumberToken(t))) ||
      (prev && CONJUNCTIONS.has(prev))
    ) {
      return true;
    }
  }

  return false;
}

function getSpeechRecognitionAPI() {
  try {
    if (typeof window === 'undefined') return null;
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  } catch {
    return null;
  }
}

/**
 * Manages ShopTalk's dual voice input:
 * 1. Always-focused Wispr Flow text box (submits on Enter or after configurable pause).
 * 2. Browser Web Speech API backup mic (auto-stops after 5s of silence, handles offline/unsupported).
 */
export function useVoiceInput({
  language,
  activeScreen,
  autoSubmitMs = 1500,
  onCommand,
}) {
  const [inputValue, setInputValue] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [speechError, setSpeechError] = useState(null);

  const inputRef = useRef(null);
  const idleTimerRef = useRef(null);
  const silenceTimerRef = useRef(null);
  const recognitionRef = useRef(null);
  const onCommandRef = useRef(onCommand);
  const latestValueRef = useRef('');
  const isComposingRef = useRef(false);
  const sessionIdRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    onCommandRef.current = onCommand;
  }, [onCommand]);

  const SpeechRecognitionAPI = getSpeechRecognitionAPI();
  const speechSupported = Boolean(SpeechRecognitionAPI);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const refocusInput = useCallback(() => {
    if (!mountedRef.current) return;
    if (activeScreen === 'home' || activeScreen === 'bill' || activeScreen === 'upi') {
      setTimeout(() => {
        if (mountedRef.current) {
          inputRef.current?.focus();
        }
      }, 0);
    }
  }, [activeScreen]);

  useEffect(() => {
    refocusInput();
  }, [activeScreen, refocusInput]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sessionIdRef.current += 1;
      clearIdleTimer();
      clearSilenceTimer();
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop errors on unmount
      }
    };
  }, [clearIdleTimer, clearSilenceTimer]);

  const submitText = useCallback(
    (rawText) => {
      clearIdleTimer();
      const trimmed = typeof rawText === 'string' ? rawText.trim() : '';
      latestValueRef.current = '';
      setInputValue('');
      onCommandRef.current(trimmed);
      refocusInput();
    },
    [clearIdleTimer, refocusInput]
  );

  const scheduleAutoSubmit = useCallback(
    (val) => {
      clearIdleTimer();
      if (!autoSubmitMs || autoSubmitMs <= 0) return;
      if (!val || !val.trim() || isComposingRef.current) return;

      idleTimerRef.current = setTimeout(() => {
        const current = latestValueRef.current;
        if (!current.trim() || isComposingRef.current) return;
        // Defer auto-submit if dictation stopped mid-sentence
        if (isIncompleteUtterance(current)) {
          return;
        }
        submitText(current);
      }, autoSubmitMs);
    },
    [autoSubmitMs, clearIdleTimer, submitText]
  );

  // Reschedule or clear pending timer if user changes pause setting
  useEffect(() => {
    if (latestValueRef.current.trim()) {
      scheduleAutoSubmit(latestValueRef.current);
    } else {
      clearIdleTimer();
    }
  }, [autoSubmitMs, clearIdleTimer, scheduleAutoSubmit]);

  const handleInputChange = useCallback(
    (e) => {
      const val = e.target.value;
      latestValueRef.current = val;
      setInputValue(val);
      scheduleAutoSubmit(val);
    },
    [scheduleAutoSubmit]
  );

  const handleCompositionStart = useCallback(() => {
    isComposingRef.current = true;
    clearIdleTimer();
  }, [clearIdleTimer]);

  const handleCompositionEnd = useCallback(
    (e) => {
      isComposingRef.current = false;
      const val = e?.target?.value ?? latestValueRef.current;
      latestValueRef.current = val;
      scheduleAutoSubmit(val);
    },
    [scheduleAutoSubmit]
  );

  const handleInputKeyDown = useCallback(
    (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !isComposingRef.current) {
        e.preventDefault();
        submitText(latestValueRef.current);
      }
    },
    [submitText]
  );

  const stopListening = useCallback(() => {
    sessionIdRef.current += 1;
    clearSilenceTimer();
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore already stopped recognition
    }
    setIsListening(false);
    refocusInput();
  }, [clearSilenceTimer, refocusInput]);

  const resetSilenceWatchdog = useCallback(
    (activeSession) => {
      clearSilenceTimer();
      silenceTimerRef.current = setTimeout(() => {
        if (sessionIdRef.current !== activeSession) return;
        try {
          recognitionRef.current?.stop();
        } catch {
          // Ignore
        }
        if (mountedRef.current) {
          setIsListening(false);
        }
      }, MIC_SILENCE_STOP_MS);
    },
    [clearSilenceTimer]
  );

  const startListening = useCallback(() => {
    if (!SpeechRecognitionAPI) {
      setSpeechError(
        'Voice mic is not supported in this browser. The Wispr Flow text box still works.'
      );
      refocusInput();
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSpeechError(
        'No internet connection for browser mic. Use Wispr Flow text box or Demo Mode, or retry when online.'
      );
      refocusInput();
      return;
    }

    setSpeechError(null);
    const activeSession = sessionIdRef.current + 1;
    sessionIdRef.current = activeSession;

    try {
      const recognition = new SpeechRecognitionAPI();
      recognitionRef.current = recognition;
      recognition.lang = LANGUAGE_BY_CODE[language]?.speechLang || 'en-IN';
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        if (!mountedRef.current || sessionIdRef.current !== activeSession) return;
        setIsListening(true);
        resetSilenceWatchdog(activeSession);
      };

      recognition.onspeechstart = () => {
        if (!mountedRef.current || sessionIdRef.current !== activeSession) return;
        resetSilenceWatchdog(activeSession);
      };

      recognition.onresult = (event) => {
        if (!mountedRef.current || sessionIdRef.current !== activeSession) return;
        resetSilenceWatchdog(activeSession);
        if (!event?.results) return;

        let finalTranscript = '';
        let interimTranscript = '';

        const startIdx = typeof event.resultIndex === 'number' ? event.resultIndex : 0;
        for (let i = startIdx; i < event.results.length; i += 1) {
          const piece = event.results[i]?.[0]?.transcript || '';
          if (event.results[i]?.isFinal) {
            finalTranscript += piece;
          } else {
            interimTranscript += piece;
          }
        }

        if (interimTranscript) {
          latestValueRef.current = interimTranscript;
          setInputValue(interimTranscript);
        }

        if (finalTranscript.trim()) {
          sessionIdRef.current += 1;
          clearIdleTimer();
          clearSilenceTimer();
          setIsListening(false);
          latestValueRef.current = '';
          setInputValue('');
          onCommandRef.current(finalTranscript.trim());
          refocusInput();
        }
      };

      recognition.onerror = (event) => {
        if (!mountedRef.current || sessionIdRef.current !== activeSession) return;
        clearSilenceTimer();
        setIsListening(false);
        const errCode = event?.error || 'unknown';
        if (errCode === 'network') {
          setSpeechError(
            'Mic needs internet in this browser. Use Wispr Flow text box or tap Retry.'
          );
        } else if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          setSpeechError(
            'Microphone permission blocked. Allow mic access or type/speak with Wispr Flow.'
          );
        } else if (errCode === 'no-speech') {
          setSpeechError('No speech detected for 5 seconds. Tap Mic to try again.');
        } else if (errCode !== 'aborted') {
          setSpeechError(`Mic error (${errCode}). Use Wispr Flow text box or retry.`);
        }
        refocusInput();
      };

      recognition.onend = () => {
        if (!mountedRef.current || sessionIdRef.current !== activeSession) return;
        clearSilenceTimer();
        setIsListening(false);
        refocusInput();
      };

      recognition.start();
    } catch {
      clearSilenceTimer();
      setIsListening(false);
      setSpeechError('Could not start browser mic. Use Wispr Flow text box or tap Retry.');
      refocusInput();
    }
  }, [
    SpeechRecognitionAPI,
    clearIdleTimer,
    clearSilenceTimer,
    language,
    refocusInput,
    resetSilenceWatchdog,
  ]);

  return {
    inputRef,
    inputValue,
    isListening,
    speechSupported,
    speechError,
    clearSpeechError: () => setSpeechError(null),
    handleInputChange,
    handleCompositionStart,
    handleCompositionEnd,
    handleInputKeyDown,
    submitNow: () => submitText(latestValueRef.current),
    startListening,
    stopListening,
    refocusInput,
  };
}
