import { t } from '../data/translations.js';

/**
 * Shared always-focused Wispr Flow text box, backup Web Speech mic button,
 * recognised text banner, reply box, and offline/AI status notes.
 */
export default function VoiceBar({
  language,
  voice,
  recognisedText,
  replyText,
  localizedReply,
  geminiEnabled,
  onClearError,
}) {
  const showLocalizedSubline =
    language !== 'en' && localizedReply && localizedReply !== replyText;

  return (
    <section className="voice-section" aria-label="Voice and dictation input">
      <div className="voice-input-row">
        <textarea
          ref={voice.inputRef}
          className="wispr-input"
          rows={2}
          value={voice.inputValue}
          onChange={voice.handleInputChange}
          onCompositionStart={voice.handleCompositionStart}
          onCompositionEnd={voice.handleCompositionEnd}
          onKeyDown={voice.handleInputKeyDown}
          placeholder={t('voice.placeholder')}
          aria-label="Wispr Flow voice text input"
          autoFocus
        />
        <div className="voice-btn-col">
          {/* Large round mic SVG icon with Speak label */}
          <button
            type="button"
            className={`mic-btn ${voice.isListening ? 'mic-btn-active' : ''}`}
            onClick={voice.isListening ? voice.stopListening : voice.startListening}
            disabled={!voice.speechSupported}
            aria-label={
              !voice.speechSupported
                ? 'Microphone unavailable'
                : voice.isListening
                  ? 'Stop microphone'
                  : 'Start microphone'
            }
          >
            {!voice.speechSupported ? (
              <svg
                className="mic-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <line x1="1" y1="1" x2="23" y2="23" />
                <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
                <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2c0 .67-.1 1.32-.27 1.93" />
                <line x1="12" y1="19" x2="12" y2="23" />
                <line x1="8" y1="23" x2="16" y2="23" />
              </svg>
            ) : (
              <svg
                className="mic-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="9" y="1" width="6" height="12" rx="3" />
                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                <line x1="12" y1="19" x2="12" y2="23" />
                <line x1="8" y1="23" x2="16" y2="23" />
              </svg>
            )}
            <span className="mic-label">
              {!voice.speechSupported
                ? t('voice.noMic')
                : voice.isListening
                  ? t('voice.stop')
                  : t('voice.speak')}
            </span>
          </button>
          <button
            type="button"
            className="send-btn"
            onClick={voice.submitNow}
            aria-label="Submit command"
          >
            {t('voice.go')}
          </button>
        </div>
      </div>

      {!voice.speechSupported && (
        <div className="error-banner" role="status">
          <span>{t('voice.micUnavailable')}</span>
        </div>
      )}

      {voice.isListening && (
        <div className="listening-banner" role="status">
          <span className="pulse-dot" aria-hidden="true" />
          <span>{t('voice.listening')}</span>
        </div>
      )}

      {voice.speechError && (
        <div className="error-banner" role="alert">
          <span>{voice.speechError}</span>
          {voice.speechSupported && (
            <button
              type="button"
              className="retry-btn"
              onClick={() => {
                onClearError();
                voice.startListening();
              }}
            >
              {t('voice.retry')}
            </button>
          )}
        </div>
      )}

      {recognisedText !== null && (
        <div className="recognised-box" aria-live="polite">
          <span className="recognised-label">{t('voice.recognised')}:</span>{' '}
          <span className="recognised-value">
            {recognisedText ? `"${recognisedText}"` : t('voice.empty')}
          </span>
        </div>
      )}

      {replyText && (
        <div className="reply-box" role="status" aria-live="polite">
          <div className="reply-main">{replyText}</div>
          {showLocalizedSubline && (
            <div className="reply-localized">{localizedReply}</div>
          )}
        </div>
      )}

      {!geminiEnabled && <p className="ai-note">{t('voice.aiNote')}</p>}
    </section>
  );
}
