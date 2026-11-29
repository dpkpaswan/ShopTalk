import { t } from '../data/translations.js';

/**
 * Bottom navigation bar for Home, Bill, and Ledger screens.
 */
export default function BottomNav({
  activeScreen,
  language,
  draftCount,
  onNavigate,
}) {
  return (
    <nav className="bottom-nav" aria-label="Main navigation" data-lang={language}>
      <button
        type="button"
        className={`nav-btn ${activeScreen === 'home' ? 'nav-btn-active' : ''}`}
        onClick={() => onNavigate('home')}
      >
        <span className="nav-btn-text">{t('nav.home')}</span>
      </button>

      <button
        type="button"
        className={`nav-btn ${
          activeScreen === 'bill' || activeScreen === 'upi' ? 'nav-btn-active' : ''
        }`}
        onClick={() => onNavigate('bill')}
      >
        <span className="nav-btn-text">
          {t('nav.bill')}
          {draftCount > 0 ? ` (${draftCount})` : ''}
        </span>
      </button>

      <button
        type="button"
        className={`nav-btn ${activeScreen === 'ledger' ? 'nav-btn-active' : ''}`}
        onClick={() => onNavigate('ledger')}
      >
        <span className="nav-btn-text">{t('nav.ledger')}</span>
      </button>
    </nav>
  );
}
