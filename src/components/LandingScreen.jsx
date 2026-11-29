import { useState } from 'react';
import { LANGUAGES } from '../data/dictionaries.js';
import { setActiveLanguage, t } from '../data/translations.js';

/**
 * Small, offline-ready landing screen with guest entry, Demo Mode launch,
 * shared global language selector, and a local-only owner/shop profile setup.
 */
export default function LandingScreen({
  language,
  profile,
  onLanguageChange,
  onContinueGuest,
  onSaveProfile,
  onTryDemo,
}) {
  setActiveLanguage(language);
  const [showProfileForm, setShowProfileForm] = useState(false);
  const [ownerName, setOwnerName] = useState(profile?.ownerName || '');
  const [shopName, setShopName] = useState(profile?.shopName || '');

  const handleSubmitProfile = (e) => {
    e.preventDefault();
    onSaveProfile(ownerName, shopName);
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-top">
          <div>
            <h1 className="brand-title">ShopTalk</h1>
            <p className="brand-tagline">{t('header.tagline')}</p>
          </div>
          <select
            aria-label="Language"
            className="header-lang-select"
            value={language}
            onChange={(e) => onLanguageChange(e.target.value)}
          >
            {LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-card" aria-label="About ShopTalk">
          <h2 className="section-heading">{t('landing.heading')}</h2>
          <p className="landing-desc">{t('landing.desc1')}</p>
          <p className="landing-desc">{t('landing.desc2')}</p>

          <div className="landing-actions">
            <button
              type="button"
              className="landing-primary-btn"
              onClick={onContinueGuest}
            >
              {t('landing.continueGuest')}
            </button>

            <button
              type="button"
              className="landing-secondary-btn"
              onClick={() => setShowProfileForm((open) => !open)}
            >
              {t('landing.signUpLogin')}
            </button>

            <button
              type="button"
              className="landing-demo-btn"
              onClick={onTryDemo}
            >
              {t('landing.tryDemo')}
            </button>
          </div>
        </section>

        {showProfileForm && (
          <section className="landing-card" aria-label="Local profile">
            <h2 className="section-heading">{t('landing.localProfile')}</h2>
            <p className="landing-profile-note">{t('landing.localProfileNote')}</p>
            <form className="profile-form" onSubmit={handleSubmitProfile}>
              <label className="profile-field">
                <span className="settings-label">{t('landing.ownerName')}</span>
                <input
                  type="text"
                  className="profile-input"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder={t('landing.ownerPlaceholder')}
                  required
                />
              </label>

              <label className="profile-field">
                <span className="settings-label">{t('landing.shopName')}</span>
                <input
                  type="text"
                  className="profile-input"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  placeholder={t('landing.shopPlaceholder')}
                  required
                />
              </label>

              <div className="profile-btn-row">
                <button type="submit" className="landing-primary-btn">
                  {t('landing.saveProfile')}
                </button>
                <button
                  type="button"
                  className="cancel-choice-btn"
                  onClick={() => setShowProfileForm(false)}
                >
                  {t('common.cancel')}
                </button>
              </div>
            </form>
          </section>
        )}
      </main>
    </div>
  );
}
