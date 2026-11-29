import { useCallback, useEffect, useRef, useState } from 'react';
import BillScreen from './components/BillScreen.jsx';
import BottomNav from './components/BottomNav.jsx';
import HomeScreen from './components/HomeScreen.jsx';
import LandingScreen from './components/LandingScreen.jsx';
import LedgerScreen from './components/LedgerScreen.jsx';
import UpiPaymentScreen from './components/UpiPaymentScreen.jsx';
import { DEMO_STEPS } from './data/demoScript.js';
import { buildReminderMessage, LANGUAGES } from './data/dictionaries.js';
import { setActiveLanguage, t } from './data/translations.js';
import { isGeminiEnabled, normalizeWithGemini } from './engine/geminiFallback.js';
import { parseUtterance } from './engine/sentenceParser.js';
import {
  enterAppAsGuest,
  executeIntent,
  returnToLandingScreen,
  saveLocalProfileState,
} from './engine/shopReducer.js';
import {
  AUTO_SUBMIT_OPTIONS,
  createInitialState,
  loadState,
  saveState,
} from './utils/storage.js';
import { speakReply, translateReplyForLang } from './voice/speechReply.js';
import { useVoiceInput } from './voice/useVoiceInput.js';

const DEMO_REPLY_DELAY_MS = 1500;
const DEMO_AUTOPLAY_WAIT_MS = 2200;

export default function App() {
  const [state, setState] = useState(() => loadState());
  const [activeScreen, setActiveScreen] = useState('home');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [recognisedText, setRecognisedText] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [localizedReply, setLocalizedReply] = useState('');
  const [demoChat, setDemoChat] = useState(null);

  const stateRef = useRef(state);
  stateRef.current = state;

  const demoTimerRef = useRef(null);
  const demoAutoTimerRef = useRef(null);
  const demoAutoPlayRef = useRef(false);
  const geminiEnabled = isGeminiEnabled();
  setActiveLanguage(state.language);

  useEffect(() => {
    saveState(state);
  }, [state]);

  const clearDemoTimers = useCallback(() => {
    if (demoTimerRef.current) {
      clearTimeout(demoTimerRef.current);
      demoTimerRef.current = null;
    }
    if (demoAutoTimerRef.current) {
      clearTimeout(demoAutoTimerRef.current);
      demoAutoTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearDemoTimers();
  }, [clearDemoTimers]);

  const presentReply = useCallback((text, langCode) => {
    setReplyText(text);
    const { localizedText } = speakReply(text, langCode);
    setLocalizedReply(localizedText);
    return localizedText;
  }, []);

  const executeCommandSync = useCallback((rawText) => {
    const intent = parseUtterance(rawText, stateRef.current);
    const outcome = executeIntent(intent, stateRef.current);
    stateRef.current = outcome.nextState;
    setState(outcome.nextState);
    return outcome;
  }, []);

  const runCommand = useCallback(
    async (rawText) => {
      const current = stateRef.current;
      setRecognisedText(rawText);

      let intent = parseUtterance(rawText, current);

      if (intent.type === 'LOW_CONFIDENCE' && geminiEnabled && rawText.trim()) {
        const rewritten = await normalizeWithGemini(
          rawText,
          current.items.map((it) => it.name)
        );
        if (rewritten) {
          intent = parseUtterance(rewritten, stateRef.current);
        }
      }

      const outcome = executeIntent(intent, stateRef.current);
      stateRef.current = outcome.nextState;
      setState(outcome.nextState);
      presentReply(outcome.reply, outcome.nextState.language);

      if (outcome.switchScreen) {
        if (outcome.switchScreen === 'ledger' && outcome.nextState.role !== 'owner') {
          return;
        }
        setActiveScreen(outcome.switchScreen);
      }
    },
    [geminiEnabled, presentReply]
  );

  const voice = useVoiceInput({
    language: state.language,
    activeScreen: state.hasPassedLanding ? activeScreen : 'landing',
    autoSubmitMs: state.autoSubmitMs,
    onCommand: runCommand,
  });

  const handleAutoSubmitChange = (nextMs) => {
    setState((prev) => {
      const updated = { ...prev, autoSubmitMs: nextMs };
      stateRef.current = updated;
      return updated;
    });
    voice.refocusInput();
  };

  const handleRoleChange = (nextRole) => {
    clearDemoTimers();
    demoAutoPlayRef.current = false;
    setDemoChat(null);
    setState((prev) => {
      const updated = { ...prev, role: nextRole, pendingAction: null };
      stateRef.current = updated;
      return updated;
    });
    if ((nextRole !== 'owner' && activeScreen === 'ledger') || activeScreen === 'upi') {
      setActiveScreen('home');
    }
    presentReply(
      nextRole === 'owner' ? 'Owner mode active.' : 'Counter staff mode active.',
      stateRef.current.language
    );
    voice.refocusInput();
  };

  const handleLanguageChange = (nextLang) => {
    setActiveLanguage(nextLang);
    setState((prev) => {
      let nextReminder = prev.lastReminder;
      if (nextReminder) {
        const cust = prev.customers.find((c) => c.id === nextReminder.customerId);
        if (cust) {
          nextReminder = {
            ...nextReminder,
            lang: nextLang,
            message: buildReminderMessage(cust, nextLang),
          };
        }
      }
      const updated = {
        ...prev,
        language: nextLang,
        lastReminder: nextReminder,
      };
      stateRef.current = updated;
      return updated;
    });
    if (replyText) {
      setLocalizedReply(translateReplyForLang(replyText, nextLang));
    }
    if (stateRef.current.hasPassedLanding) {
      voice.refocusInput();
    }
  };

  const handlePickCandidate = (candidateId) => {
    const outcome = executeIntent(
      { type: 'PICK_DISAMBIGUATION', candidateId },
      stateRef.current
    );
    stateRef.current = outcome.nextState;
    setState(outcome.nextState);
    presentReply(outcome.reply, outcome.nextState.language);
    if (outcome.switchScreen) {
      setActiveScreen(outcome.switchScreen);
    }
    voice.refocusInput();
  };

  const handleSelectPayment = (mode) => {
    const outcome = executeIntent(
      { type: 'SELECT_PAYMENT_MODE', mode },
      stateRef.current
    );
    stateRef.current = outcome.nextState;
    setState(outcome.nextState);
    presentReply(outcome.reply, outcome.nextState.language);
    if (outcome.switchScreen) {
      setActiveScreen(outcome.switchScreen);
    }
    voice.refocusInput();
  };

  const handleSimulateUpiPayment = () => {
    const outcome = executeIntent(
      { type: 'CONFIRM_UPI_PAYMENT' },
      stateRef.current
    );
    stateRef.current = outcome.nextState;
    setState(outcome.nextState);
    presentReply(outcome.reply, outcome.nextState.language);
    setActiveScreen(outcome.switchScreen || 'bill');
    voice.refocusInput();
  };

  const handleCancelUpiPayment = () => {
    const outcome = executeIntent(
      { type: 'CANCEL_PENDING' },
      stateRef.current
    );
    stateRef.current = outcome.nextState;
    setState(outcome.nextState);
    presentReply(outcome.reply, outcome.nextState.language);
    setActiveScreen(outcome.switchScreen || 'bill');
    voice.refocusInput();
  };

  const handleSendReminder = (customerId) => {
    const current = stateRef.current;
    if (current.role !== 'owner') {
      presentReply('Please ask the owner', current.language);
      return;
    }
    const cust = current.customers.find((c) => c.id === customerId);
    if (!cust || cust.balance <= 0) return;

    const message = buildReminderMessage(cust, current.language);
    setState((prev) => ({
      ...prev,
      lastReminder: {
        customerId: cust.id,
        customerName: cust.name,
        lang: current.language,
        message,
      },
    }));
    presentReply(
      `Reminder ready for ${cust.name}. Balance is ${cust.balance} rupees.`,
      current.language
    );
  };

  const handleResetDemo = () => {
    clearDemoTimers();
    demoAutoPlayRef.current = false;
    setDemoChat(null);
    const fresh = {
      ...createInitialState(),
      hasPassedLanding: true,
      profile: stateRef.current.profile,
    };
    stateRef.current = fresh;
    setState(fresh);
    setRecognisedText(null);
    presentReply('Seed data restored.', fresh.language);
    setActiveScreen('home');
  };

  const startDemoStep = useCallback(
    (index) => {
      clearDemoTimers();
      const step = DEMO_STEPS[index];
      if (!step) {
        demoAutoPlayRef.current = false;
        setDemoChat(null);
        return;
      }

      const shopkeeperMsg = {
        id: `sk_${index}_${Date.now()}`,
        sender: 'shopkeeper',
        text: step.command,
      };

      setRecognisedText(step.command);
      setDemoChat((prev) => ({
        stepIndex: index,
        phase: 'thinking',
        autoPlay: demoAutoPlayRef.current,
        messages: [...(prev?.messages || []), shopkeeperMsg],
      }));

      demoTimerRef.current = setTimeout(() => {
        const outcome = executeCommandSync(step.command);
        const localized = presentReply(outcome.reply, outcome.nextState.language);

        const botMsg = {
          id: `st_${index}_${Date.now()}`,
          sender: 'shoptalk',
          text: outcome.reply,
          localizedText: localized,
        };

        setDemoChat((prev) =>
          prev
            ? {
                ...prev,
                stepIndex: index,
                phase: 'done',
                autoPlay: demoAutoPlayRef.current,
                messages: [...prev.messages, botMsg],
              }
            : null
        );

        if (demoAutoPlayRef.current && index < DEMO_STEPS.length - 1) {
          demoAutoTimerRef.current = setTimeout(() => {
            startDemoStep(index + 1);
          }, DEMO_AUTOPLAY_WAIT_MS);
        }
      }, DEMO_REPLY_DELAY_MS);
    },
    [clearDemoTimers, executeCommandSync, presentReply]
  );

  const handleStartDemo = () => {
    clearDemoTimers();
    demoAutoPlayRef.current = false;
    const prepared = {
      ...stateRef.current,
      hasPassedLanding: true,
      role: 'owner',
      draftBill: [],
      pendingAction: null,
    };
    stateRef.current = prepared;
    setState(prepared);
    setSettingsOpen(false);
    setActiveScreen('home');
    setDemoChat({
      stepIndex: 0,
      phase: 'thinking',
      autoPlay: false,
      messages: [],
    });
    startDemoStep(0);
    voice.refocusInput();
  };

  const handleNextDemoStep = () => {
    if (!demoChat || demoChat.phase === 'thinking') return;
    clearDemoTimers();
    if (demoChat.stepIndex >= DEMO_STEPS.length - 1) {
      demoAutoPlayRef.current = false;
      setDemoChat(null);
    } else {
      startDemoStep(demoChat.stepIndex + 1);
    }
    voice.refocusInput();
  };

  const handleToggleDemoAutoPlay = () => {
    if (!demoChat) return;
    const nextAuto = !demoChat.autoPlay;
    demoAutoPlayRef.current = nextAuto;
    setDemoChat((prev) => (prev ? { ...prev, autoPlay: nextAuto } : null));

    if (!nextAuto) {
      if (demoAutoTimerRef.current) {
        clearTimeout(demoAutoTimerRef.current);
        demoAutoTimerRef.current = null;
      }
    } else if (
      demoChat.phase === 'done' &&
      demoChat.stepIndex < DEMO_STEPS.length - 1
    ) {
      demoAutoTimerRef.current = setTimeout(() => {
        startDemoStep(demoChat.stepIndex + 1);
      }, DEMO_AUTOPLAY_WAIT_MS);
    }
    voice.refocusInput();
  };

  const handleStopDemo = () => {
    clearDemoTimers();
    demoAutoPlayRef.current = false;
    setDemoChat(null);
    voice.refocusInput();
  };

  const handleNavigate = (screen) => {
    setSettingsOpen(false);
    if (screen === 'ledger' && stateRef.current.role !== 'owner') {
      presentReply('Please ask the owner', stateRef.current.language);
      voice.refocusInput();
      return;
    }
    setActiveScreen(screen);
  };

  const handleContinueGuest = () => {
    const next = enterAppAsGuest(stateRef.current);
    stateRef.current = next;
    setState(next);
    setActiveScreen('home');
  };

  const handleSaveProfile = (ownerName, shopName) => {
    const next = saveLocalProfileState(stateRef.current, ownerName, shopName);
    stateRef.current = next;
    setState(next);
    setActiveScreen('home');
  };

  const handleReturnToLanding = () => {
    clearDemoTimers();
    demoAutoPlayRef.current = false;
    setDemoChat(null);
    setSettingsOpen(false);
    const next = returnToLandingScreen(stateRef.current);
    stateRef.current = next;
    setState(next);
  };

  if (!state.hasPassedLanding) {
    return (
      <LandingScreen
        language={state.language}
        profile={state.profile}
        onLanguageChange={handleLanguageChange}
        onContinueGuest={handleContinueGuest}
        onSaveProfile={handleSaveProfile}
        onTryDemo={handleStartDemo}
      />
    );
  }

  return (
    <div
      className="app-shell"
      onClick={(e) => {
        if (
          (activeScreen === 'home' || activeScreen === 'bill' || activeScreen === 'upi') &&
          e.target.tagName !== 'BUTTON' &&
          e.target.tagName !== 'TEXTAREA' &&
          e.target.tagName !== 'SELECT' &&
          e.target.tagName !== 'OPTION' &&
          e.target.tagName !== 'INPUT' &&
          e.target.tagName !== 'A'
        ) {
          voice.refocusInput();
        }
      }}
    >
      <header className="app-header">
        <div className="header-top">
          <div>
            <div className="header-brand-row">
              <h1 className="brand-title">ShopTalk</h1>
              <button
                type="button"
                className="header-home-link"
                onClick={handleReturnToLanding}
                aria-label="Return to welcome page"
              >
                {t('nav.home')}
              </button>
            </div>
            {state.profile?.shopName ? (
              <p className="brand-tagline">
                {state.profile.shopName}
                {state.profile.ownerName ? ` · ${state.profile.ownerName}` : ''}
              </p>
            ) : (
              <p className="brand-tagline">{t('header.tagline')}</p>
            )}
          </div>

          <div className="header-controls">
            <select
              aria-label="Language"
              className="header-lang-select"
              value={state.language}
              onChange={(e) => handleLanguageChange(e.target.value)}
            >
              {LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="header-settings-btn"
              aria-expanded={settingsOpen}
              aria-label="Role and voice settings"
              onClick={() => {
                setSettingsOpen((open) => !open);
                voice.refocusInput();
              }}
            >
              {state.role === 'owner' ? t('role.owner') : t('role.staff')} ▾
            </button>
          </div>
        </div>

        {settingsOpen && (
          <div className="header-settings-panel" aria-label="Settings">
            <div className="settings-group">
              <span className="settings-label">{t('settings.role')}</span>
              <div className="settings-role-row">
                <button
                  type="button"
                  className={`settings-role-btn ${
                    state.role === 'owner' ? 'settings-role-btn-active' : ''
                  }`}
                  onClick={() => handleRoleChange('owner')}
                >
                  {t('role.owner')}
                </button>
                <button
                  type="button"
                  className={`settings-role-btn ${
                    state.role === 'staff' ? 'settings-role-btn-active' : ''
                  }`}
                  onClick={() => handleRoleChange('staff')}
                >
                  {t('role.staff')}
                </button>
              </div>
            </div>

            <div className="settings-row">
              <label htmlFor="header-pause-select" className="settings-label">
                {t('settings.autoSendPause')}
              </label>
              <select
                id="header-pause-select"
                className="pause-select"
                value={state.autoSubmitMs}
                onChange={(e) => handleAutoSubmitChange(Number(e.target.value))}
              >
                {AUTO_SUBMIT_OPTIONS.map((opt) => (
                  <option key={opt.ms} value={opt.ms}>
                    {opt.ms === 0 ? t('settings.manualPause') : opt.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              className="settings-undo-btn"
              onClick={() => {
                runCommand('undo');
                setSettingsOpen(false);
                voice.refocusInput();
              }}
            >
              {t('settings.undoLastAction')}
            </button>
          </div>
        )}
      </header>

      <main className="app-main">
        {activeScreen === 'home' && (
          <HomeScreen
            state={state}
            voice={voice}
            recognisedText={recognisedText}
            replyText={replyText}
            localizedReply={localizedReply}
            geminiEnabled={geminiEnabled}
            demoChat={demoChat}
            onCommand={(cmd) => {
              runCommand(cmd);
              voice.refocusInput();
            }}
            onPickCandidate={handlePickCandidate}
            onSelectPayment={handleSelectPayment}
            onOpenUpi={() => setActiveScreen('upi')}
            onSimulateUpiPayment={handleSimulateUpiPayment}
            onStartDemo={handleStartDemo}
            onNextDemoStep={handleNextDemoStep}
            onToggleDemoAutoPlay={handleToggleDemoAutoPlay}
            onStopDemo={handleStopDemo}
            onOpenBill={() => setActiveScreen('bill')}
          />
        )}

        {(activeScreen === 'bill' ||
          (activeScreen === 'upi' &&
            state.pendingAction?.type !== 'UPI_PAYMENT_PENDING')) && (
          <BillScreen
            state={state}
            voice={voice}
            recognisedText={recognisedText}
            replyText={replyText}
            localizedReply={localizedReply}
            geminiEnabled={geminiEnabled}
            onCommand={(cmd) => {
              runCommand(cmd);
              voice.refocusInput();
            }}
            onPickCandidate={handlePickCandidate}
            onSelectPayment={handleSelectPayment}
            onOpenUpi={() => setActiveScreen('upi')}
            onSimulateUpiPayment={handleSimulateUpiPayment}
          />
        )}

        {activeScreen === 'upi' &&
          state.pendingAction?.type === 'UPI_PAYMENT_PENDING' && (
            <UpiPaymentScreen
              state={state}
              voice={voice}
              recognisedText={recognisedText}
              replyText={replyText}
              localizedReply={localizedReply}
              geminiEnabled={geminiEnabled}
              onSimulatePayment={handleSimulateUpiPayment}
              onCancel={handleCancelUpiPayment}
            />
          )}

        {activeScreen === 'ledger' && state.role === 'owner' && (
          <LedgerScreen
            state={state}
            onSendReminder={handleSendReminder}
            onResetDemo={handleResetDemo}
          />
        )}
      </main>

      <BottomNav
        activeScreen={activeScreen}
        language={state.language}
        draftCount={state.draftBill.length}
        onNavigate={handleNavigate}
      />
    </div>
  );
}
