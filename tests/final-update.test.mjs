import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QRCodeSVG } from 'qrcode.react';
import { DEMO_STEPS } from '../src/data/demoScript.js';
import { buildReminderMessage, LANGUAGE_BY_CODE } from '../src/data/dictionaries.js';
import {
  DEFAULT_SHOP_NAME,
  DEMO_UPI_ID,
  OWNER_PHONE,
  SEED_CUSTOMERS,
  SEED_ITEMS,
} from '../src/data/seedData.js';
import {
  setActiveLanguage,
  SUPPORTED_TRANSLATION_LANGUAGES,
  t,
  TRANSLATIONS,
} from '../src/data/translations.js';
import { computeTodaySummary } from '../src/engine/askYourShop.js';
import { parseUtterance } from '../src/engine/sentenceParser.js';
import {
  computeDraftTotal,
  enterAppAsGuest,
  executeIntent,
  returnToLandingScreen,
  saveLocalProfileState,
} from '../src/engine/shopReducer.js';
import {
  buildDailyReportMessage,
  buildSmsLink,
  buildUpiPaymentLink,
  buildWhatsAppLink,
  canSendReminder,
} from '../src/utils/links.js';
import { createInitialState, loadState, saveState } from '../src/utils/storage.js';

function makeState(overrides = {}) {
  return {
    hasPassedLanding: true,
    profile: { ownerName: '', shopName: '' },
    role: 'owner',
    language: 'en',
    autoSubmitMs: 1500,
    items: SEED_ITEMS.map((it) => ({ ...it, aliases: [...it.aliases] })),
    customers: SEED_CUSTOMERS.map((c) => ({ ...c })),
    learnedAliases: {},
    draftBill: [],
    ledger: [],
    lastReminder: null,
    pendingAction: null,
    undoStack: [],
    ...overrides,
  };
}

function runVoice(state, text) {
  const intent = parseUtterance(text, state);
  return executeIntent(intent, state);
}

test('Part A.3: capitalized Wispr sentence with full stops matches lowercase clean billing', () => {
  const cleanRes = runVoice(makeState(), '2 kg rice, 1 surf excel, 3 Parle-G');
  const wisprRes = runVoice(makeState(), 'Two kilo rice, one Surf Excel, three Parle-G.');
  const multiPeriodRes = runVoice(makeState(), 'Two kilo rice. One Surf Excel. Three Parle-G.');

  assert.equal(wisprRes.nextState.pendingAction, null);
  assert.equal(computeDraftTotal(wisprRes.nextState.draftBill), 170);
  assert.equal(
    computeDraftTotal(wisprRes.nextState.draftBill),
    computeDraftTotal(cleanRes.nextState.draftBill)
  );
  assert.deepEqual(wisprRes.nextState.draftBill, cleanRes.nextState.draftBill);
  assert.deepEqual(multiPeriodRes.nextState.draftBill, cleanRes.nextState.draftBill);
});

test('Part D: WhatsApp and SMS reminder links encode app-language text and fake phone numbers', () => {
  for (const cust of SEED_CUSTOMERS) {
    assert.match(cust.phone, /^91999990000\d$/);
  }

  const deepak = SEED_CUSTOMERS.find((c) => c.id === 'deepak');
  const msg = buildReminderMessage(deepak, 'hi');
  const waUrl = buildWhatsAppLink('+91 99999-00001', msg);
  const smsUrl = buildSmsLink(deepak.phone, msg);

  assert.equal(
    waUrl,
    `https://wa.me/919999900001?text=${encodeURIComponent(msg)}`
  );
  assert.equal(smsUrl, `sms:919999900001?body=${encodeURIComponent(msg)}`);
  assert.match(decodeURIComponent(waUrl.split('?text=')[1]), /312/);

  // Legacy saved customer without phone gets backfilled cleanly from seed data
  const prevWindow = globalThis.window;
  try {
    globalThis.window = {
      localStorage: {
        getItem: () =>
          JSON.stringify({
            customers: [{ id: 'deepak', name: 'Deepak', balance: 312 }],
          }),
        setItem: () => {},
      },
    };
    const loaded = loadState();
    assert.equal(loaded.customers[0].phone, '919999900001');
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});

test('Part E: daily report counts 2 owner + 1 staff = 3, handles legacy bills, answers voice, encodes report links', () => {
  let s = makeState({ role: 'owner' });

  s = runVoice(s, '1 kg rice').nextState;
  s = runVoice(s, 'done').nextState;
  s = runVoice(s, 'cash').nextState;

  s = runVoice(s, '1 kg sugar').nextState;
  s = runVoice(s, 'done').nextState;
  s = runVoice(s, 'upi').nextState;
  s = runVoice(s, 'payment received').nextState;

  s = { ...s, role: 'staff' };
  s = runVoice(s, '1 Parle-G').nextState;
  s = runVoice(s, 'done').nextState;
  s = runVoice(s, 'cash').nextState;

  assert.equal(s.ledger[0].createdByRole, 'staff');
  assert.equal(s.ledger[1].createdByRole, 'owner');
  assert.equal(s.ledger[2].createdByRole, 'owner');

  const summary = computeTodaySummary(s.ledger);
  assert.equal(summary.billCount, 3);
  assert.equal(summary.ownerBillCount, 2);
  assert.equal(summary.staffBillCount, 1);
  assert.equal(summary.salesTotal, 115);
  assert.equal(summary.cashTotal, 70);
  assert.equal(summary.upiTotal, 45);
  assert.equal(summary.udhaarTotal, 0);

  s = { ...s, role: 'owner' };
  assert.equal(
    runVoice(s, 'how many bills today').reply,
    '3 bills today: 2 by Owner, 1 by Counter Staff.'
  );
  assert.equal(
    runVoice(s, 'kitne bill bane aaj').reply,
    '3 bills today: 2 by Owner, 1 by Counter Staff.'
  );

  const reportMsg = buildDailyReportMessage(summary);
  assert.equal(
    buildWhatsAppLink(OWNER_PHONE, reportMsg),
    `https://wa.me/${OWNER_PHONE}?text=${encodeURIComponent(reportMsg)}`
  );
  assert.equal(
    buildSmsLink(OWNER_PHONE, reportMsg),
    `sms:${OWNER_PHONE}?body=${encodeURIComponent(reportMsg)}`
  );
  assert.match(reportMsg, /3 bills today \(2 Owner, 1 Staff\)/);
  assert.match(reportMsg, /Total sales Rs 115/);

  const legacySummary = computeTodaySummary([
    {
      id: 'legacy_1',
      kind: 'bill',
      dateKey: s.ledger[0].dateKey,
      paymentMode: 'cash',
      total: 50,
    },
    s.ledger[0],
    s.ledger[1],
  ]);
  assert.equal(legacySummary.billCount, 3);
  assert.equal(legacySummary.ownerBillCount, 2);
  assert.equal(legacySummary.staffBillCount, 1);
  assert.equal(legacySummary.salesTotal, 105);
});

test('Part G: README start lines, gitignore, env.example, and docker-check.yml assertions', () => {
  const root = process.cwd();
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const firstLines = readme.split(/\r?\n/).slice(0, 8).join('\n');
  assert.match(firstLines, /docker compose up/);
  assert.match(firstLines, /http:\/\/localhost:3000/);
  assert.match(readme, /Wispr Flow/i);
  assert.match(readme, /Web Speech/i);

  const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  assert.match(gitignore, /^\.env$/m);

  const envExample = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  assert.match(envExample, /^VITE_GEMINI_KEY=\s*$/m);

  const workflow = fs.readFileSync(
    path.join(root, '.github', 'workflows', 'docker-check.yml'),
    'utf8'
  );
  assert.match(workflow, /docker compose up --build/);
  assert.match(workflow, /http:\/\/localhost:3000/);
  assert.match(workflow, /ShopTalk/);
  assert.match(workflow, /Welcome to nginx/);
});

test('Part H: reminder uses app language (Telugu -> Hindi), disables 0-balance Aarya, ignores old customer language', () => {
  const dhruv = SEED_CUSTOMERS.find((c) => c.id === 'dhruv');
  const aarya = SEED_CUSTOMERS.find((c) => c.id === 'aarya');

  // 1. Same customer gives Telugu message when app language is 'te' and Hindi when changed to 'hi'
  const teluguMsg = buildReminderMessage(dhruv, 'te');
  const hindiMsg = buildReminderMessage(dhruv, 'hi');
  assert.notEqual(teluguMsg, hindiMsg);
  assert.match(teluguMsg, /నమస్తే Dhruv.*85/);
  assert.match(hindiMsg, /नमस्ते Dhruv.*85/);
  assert.equal(LANGUAGE_BY_CODE.te.label, 'Telugu');

  // Reducer SEND_REMINDER uses app language too
  let s = makeState({ language: 'te' });
  let res = runVoice(s, 'send reminder to Dhruv');
  assert.equal(res.nextState.lastReminder.lang, 'te');
  assert.equal(res.nextState.lastReminder.message, teluguMsg);

  // 2. Aarya (balance 0) has no active reminder button & reducer declines 0-balance reminder
  assert.equal(aarya.balance, 0);
  assert.equal(canSendReminder(aarya), false);
  assert.equal(canSendReminder(dhruv), true);
  res = runVoice(s, 'send reminder to Aarya');
  assert.equal(res.nextState.lastReminder, null);
  assert.match(res.reply, /no pending balance/i);

  // 3. Old saved data with per-customer language/preferredLang field loads cleanly and is ignored
  const prevWindow = globalThis.window;
  try {
    globalThis.window = {
      localStorage: {
        getItem: () =>
          JSON.stringify({
            language: 'hi',
            customers: [
              { id: 'dhruv', name: 'Dhruv', balance: 85, language: 'ta', preferredLang: 'ta' },
            ],
          }),
        setItem: () => {},
      },
    };
    const loaded = loadState();
    assert.equal(loaded.language, 'hi');
    assert.equal(loaded.customers[0].language, undefined);
    assert.equal(loaded.customers[0].preferredLang, undefined);
    assert.equal(buildReminderMessage(loaded.customers[0], loaded.language), hindiMsg);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});

test('Part I: landing guest/demo paths, local profile in header, refresh persistence, and landing language -> reminder', () => {
  const prevWindow = globalThis.window;
  let store = {};

  try {
    globalThis.window = {
      localStorage: {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
        setItem: (k, v) => {
          store[k] = v;
        },
      },
    };

    // Initial state starts on landing
    const fresh = createInitialState();
    assert.equal(fresh.hasPassedLanding, false);

    // 1. Guest path reaches app and refresh keeps user inside app
    const guestState = enterAppAsGuest(fresh);
    assert.equal(guestState.hasPassedLanding, true);
    saveState(guestState);
    const afterRefreshGuest = loadState();
    assert.equal(afterRefreshGuest.hasPassedLanding, true);

    // "Home" link returns to landing page
    const backToLanding = returnToLandingScreen(afterRefreshGuest);
    assert.equal(backToLanding.hasPassedLanding, false);

    // 2. Demo path from landing enters app and runs Demo Mode steps cleanly
    let demoState = enterAppAsGuest({ ...backToLanding, role: 'owner', language: 'te' });
    assert.equal(demoState.hasPassedLanding, true);
    const step0Res = runVoice(demoState, DEMO_STEPS[0].command);
    assert.equal(computeDraftTotal(step0Res.nextState.draftBill), 170);

    // 3. Local profile saves owner + shop name in localStorage (no password) and persists on refresh
    const profileState = saveLocalProfileState(fresh, 'Deepak', 'Sri Lakshmi Stores');
    assert.equal(profileState.hasPassedLanding, true);
    assert.equal(profileState.profile.ownerName, 'Deepak');
    assert.equal(profileState.profile.shopName, 'Sri Lakshmi Stores');
    saveState(profileState);
    const afterRefreshProfile = loadState();
    assert.equal(afterRefreshProfile.hasPassedLanding, true);
    assert.equal(afterRefreshProfile.profile.shopName, 'Sri Lakshmi Stores');

    // 4. Language chosen on landing ('te') persists as global language and drives reminders
    const landingLangState = { ...profileState, language: 'te' };
    saveState(landingLangState);
    const reloadedLang = loadState();
    assert.equal(reloadedLang.language, 'te');
    const reminderRes = runVoice(reloadedLang, 'send reminder to Dhruv');
    assert.equal(reminderRes.nextState.lastReminder.lang, 'te');
    assert.match(reminderRes.nextState.lastReminder.message, /నమస్తే Dhruv/);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});

test('Part J: mic button has SVG icon, bottom-nav uses position:fixed, app-main has bottom padding', () => {
  const root = process.cwd();

  // 1. VoiceBar JSX contains SVG mic icon, aria-label, and "Speak" label
  const voiceBar = fs.readFileSync(
    path.join(root, 'src', 'components', 'VoiceBar.jsx'),
    'utf8'
  );
  assert.match(voiceBar, /className="mic-icon"/, 'mic SVG icon class is present');
  assert.match(voiceBar, /className="mic-label"/, 'mic label span is present');
  assert.match(voiceBar, /Speak/, 'Speak label text is present');
  assert.match(voiceBar, /aria-label=/, 'aria-label is present on mic button');
  assert.match(voiceBar, /<svg[\s\S]*?viewBox/, 'SVG element is present');

  // 2. CSS: .bottom-nav uses position: fixed
  const css = fs.readFileSync(path.join(root, 'src', 'index.css'), 'utf8');
  const bottomNavBlock = css.match(/\.bottom-nav\s*\{[^}]+\}/);
  assert.ok(bottomNavBlock, '.bottom-nav CSS block exists');
  assert.match(bottomNavBlock[0], /position:\s*fixed/, '.bottom-nav uses position: fixed');
  assert.match(bottomNavBlock[0], /bottom:\s*0/, '.bottom-nav is pinned to bottom: 0');
  assert.match(bottomNavBlock[0], /z-index/, '.bottom-nav has z-index');

  // 3. CSS: .app-main has padding-bottom for the fixed bar
  const appMainBlock = css.match(/\.app-main\s*\{[^}]+\}/);
  assert.ok(appMainBlock, '.app-main CSS block exists');
  assert.match(appMainBlock[0], /padding-bottom/, '.app-main has padding-bottom for nav clearance');

  // 4. CSS: app uses 100dvh
  assert.match(css, /100dvh/, 'CSS uses 100dvh for viewport height');

  // 5. CSS: mic-btn is round (border-radius: 50%)
  const micBtnBlock = css.match(/\.mic-btn\s*\{[^}]+\}/);
  assert.ok(micBtnBlock, '.mic-btn CSS block exists');
  assert.match(micBtnBlock[0], /border-radius:\s*50%/, '.mic-btn is round');
  assert.match(micBtnBlock[0], /min-width:\s*72px/, '.mic-btn is at least 64px wide');

  // 6. CSS: keyboard-open hides nav on small screens
  assert.match(css, /wispr-input:focus[\s\S]*?\.bottom-nav/, 'bottom-nav hidden on input focus');
});

test('Part K: demo UPI QR link (am=170), not saved before payment, saved after payment received, cancel keeps draft, ledger UPI total increases', () => {
  // 1. Seed fake UPI ID & QR link exact formatting
  assert.equal(DEMO_UPI_ID, 'shoptalk.demo@upi');
  const defaultQrLink = buildUpiPaymentLink(170);
  assert.equal(
    defaultQrLink,
    `upi://pay?pa=${DEMO_UPI_ID}&pn=${encodeURIComponent(DEFAULT_SHOP_NAME)}&am=170&cu=INR`
  );
  assert.match(defaultQrLink, /\bam=170\b/);
  assert.match(defaultQrLink, /\bcu=INR\b/);

  const customQrLink = buildUpiPaymentLink(170, 'Sri Lakshmi Stores');
  assert.equal(
    customQrLink,
    `upi://pay?pa=${DEMO_UPI_ID}&pn=Sri%20Lakshmi%20Stores&am=170&cu=INR`
  );

  // Offline QR SVG renders cleanly without internet
  const qrSvgHtml = renderToStaticMarkup(
    React.createElement(QRCodeSVG, { value: defaultQrLink, size: 208 })
  );
  assert.match(qrSvgHtml, /^<svg[\s\S]*<\/svg>$/);

  // 2. Owner builds Rs 170 bill -> "done" -> "upi": NOT saved before simulated payment
  let s = makeState({ role: 'owner', profile: { ownerName: 'Deepak', shopName: 'Sri Lakshmi Stores' } });
  s = runVoice(s, '2 kg rice, 1 surf excel, 3 Parle-G').nextState;
  assert.equal(computeDraftTotal(s.draftBill), 170);

  let res = runVoice(s, 'done');
  s = res.nextState;
  assert.equal(s.pendingAction?.type, 'PAYMENT_CHOICE');

  res = runVoice(s, 'upi');
  s = res.nextState;
  assert.equal(s.pendingAction?.type, 'UPI_PAYMENT_PENDING');
  assert.equal(s.pendingAction?.total, 170);
  assert.equal(res.switchScreen, 'upi');
  assert.match(res.reply, /Waiting for payment/i);

  // Before simulated payment: ledger empty, draft intact, stock untouched
  assert.equal(s.ledger.length, 0);
  assert.equal(s.draftBill.length, 3);
  assert.equal(computeDraftTotal(s.draftBill), 170);
  assert.equal(s.items.find((i) => i.id === 'rice').stock, 50);
  assert.equal(s.items.find((i) => i.id === 'surf_excel').stock, 25);
  assert.equal(s.items.find((i) => i.id === 'parle_g').stock, 40);
  assert.equal(computeTodaySummary(s.ledger).upiTotal, 0);

  // Unrelated text while waiting does NOT save the bill
  const noiseRes = runVoice(s, 'hello');
  assert.equal(noiseRes.nextState.ledger.length, 0);
  assert.equal(noiseRes.nextState.pendingAction?.type, 'UPI_PAYMENT_PENDING');

  // 3. Cancel saves nothing, keeps draft, returns to bill
  const cancelRes = runVoice(s, 'cancel');
  assert.equal(cancelRes.switchScreen, 'bill');
  assert.equal(cancelRes.nextState.pendingAction, null);
  assert.equal(cancelRes.nextState.ledger.length, 0);
  assert.equal(cancelRes.nextState.draftBill.length, 3);
  assert.equal(computeDraftTotal(cancelRes.nextState.draftBill), 170);
  assert.equal(cancelRes.nextState.items.find((i) => i.id === 'rice').stock, 50);
  assert.equal(computeTodaySummary(cancelRes.nextState.ledger).upiTotal, 0);

  // 4. Re-enter UPI and confirm by typing "payment received"
  s = runVoice(cancelRes.nextState, 'done').nextState;
  s = runVoice(s, 'upi').nextState;
  assert.equal(s.pendingAction?.type, 'UPI_PAYMENT_PENDING');
  assert.equal(s.ledger.length, 0);

  const paidRes = runVoice(s, 'payment received');
  s = paidRes.nextState;
  assert.equal(paidRes.switchScreen, 'bill');
  assert.equal(s.pendingAction, null);
  assert.equal(s.draftBill.length, 0);
  assert.equal(s.ledger.length, 1);
  assert.equal(s.ledger[0].paymentMode, 'upi');
  assert.equal(s.ledger[0].createdByRole, 'owner');
  assert.equal(s.ledger[0].total, 170);
  assert.equal(s.items.find((i) => i.id === 'rice').stock, 48);
  assert.equal(s.items.find((i) => i.id === 'surf_excel').stock, 24);
  assert.equal(s.items.find((i) => i.id === 'parle_g').stock, 37);
  assert.equal(computeTodaySummary(s.ledger).upiTotal, 170);

  // 5. Counter Staff can also accept UPI via "Simulate customer payment" button (CONFIRM_UPI_PAYMENT)
  s = { ...s, role: 'staff' };
  s = runVoice(s, '1 kg sugar').nextState; // Rs 45
  s = runVoice(s, 'done').nextState;
  s = runVoice(s, 'upi').nextState;
  assert.equal(s.ledger.length, 1); // Still not saved yet

  const staffPaidRes = executeIntent({ type: 'CONFIRM_UPI_PAYMENT' }, s);
  s = staffPaidRes.nextState;
  assert.equal(s.ledger.length, 2);
  assert.equal(s.ledger[0].paymentMode, 'upi');
  assert.equal(s.ledger[0].createdByRole, 'staff');
  assert.equal(s.ledger[0].total, 45);
  assert.equal(computeTodaySummary(s.ledger).upiTotal, 215); // 170 + 45

  // 6. UI component strings & offline single QR dependency check
  const root = process.cwd();
  const upiScreen = fs.readFileSync(
    path.join(root, 'src', 'components', 'UpiPaymentScreen.jsx'),
    'utf8'
  );
  assert.match(upiScreen, /DEMO PAYMENT: simulated, no real money/);
  assert.match(upiScreen, /Waiting for payment/);
  assert.match(upiScreen, /Simulate customer payment/);
  assert.match(upiScreen, /Cancel/);
  assert.match(upiScreen, /QRCodeSVG/);

  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys(pkg.dependencies).sort(), [
    'qrcode.react',
    'react',
    'react-dom',
  ]);
});

test('Part L: translations switch Ledger headings across 6 languages, fall back to English, cover all UI keys, and never show raw keys', () => {
  const root = process.cwd();

  // 1. Switching active language changes Ledger heading text immediately via t()
  try {
    setActiveLanguage('en');
    assert.equal(t('ledger.dailyReport'), 'Daily Report');
    assert.equal(t('ledger.customerDues'), 'Customer Udhaar Dues');
    assert.equal(t('ledger.savedTransactions'), 'Saved Transactions');

    setActiveLanguage('hi');
    assert.equal(t('ledger.dailyReport'), 'दैनिक रिपोर्ट');
    assert.equal(t('ledger.customerDues'), 'ग्राहक उधार बाकी');
    assert.equal(t('ledger.savedTransactions'), 'सहेजे गए लेन-देन');

    setActiveLanguage('ta');
    assert.equal(t('ledger.dailyReport'), 'தினசரி அறிக்கை');
    assert.equal(t('ledger.customerDues'), 'வாடிக்கையாளர் கடன் பாக்கி');

    setActiveLanguage('te');
    assert.equal(t('ledger.dailyReport'), 'రోజువారీ నివేదిక');
    assert.equal(t('ledger.customerDues'), 'కస్టమర్ బాకీ వివరాలు');

    setActiveLanguage('kn');
    assert.equal(t('ledger.dailyReport'), 'ದೈನಂದಿನ ವರದಿ');

    setActiveLanguage('ml');
    assert.equal(t('ledger.dailyReport'), 'ദിവസേനയുള്ള റിപ്പോർട്ട്');

    // 2. Customer names, numbers, and brand name ShopTalk are preserved
    setActiveLanguage('te');
    assert.equal(t('ledger.sendReminderTo', { name: 'Dhruv' }), 'Dhruv కు రిమైండర్ పంపండి');
    assert.match(t('home.replying'), /ShopTalk/);
    assert.equal(t('home.draftPill', { count: 3 }), 'డ్రాఫ్ట్: 3 వస్తువులు');

    // 3. Missing key in a non-English language falls back to English
    TRANSLATIONS.en['__test.englishOnlyKey'] = 'Sample English Label';
    try {
      setActiveLanguage('ta');
      assert.equal(t('__test.englishOnlyKey'), 'Sample English Label');
    } finally {
      delete TRANSLATIONS.en['__test.englishOnlyKey'];
    }

    // Unknown key never renders raw dot/camel key
    setActiveLanguage('ml');
    const unknownRendered = t('nonexistent.customWidgetTitle');
    assert.notEqual(unknownRendered, 'nonexistent.customWidgetTitle');
    assert.equal(unknownRendered, 'Custom Widget Title');
  } finally {
    setActiveLanguage('en');
  }

  // 4. Every English key exists across all 6 languages & never resolves to raw key
  const englishKeys = Object.keys(TRANSLATIONS.en);
  assert.ok(englishKeys.length >= 60);
  for (const lang of SUPPORTED_TRANSLATION_LANGUAGES) {
    assert.ok(TRANSLATIONS[lang], `Missing language table: ${lang}`);
    for (const key of englishKeys) {
      const val = TRANSLATIONS[lang][key];
      assert.equal(typeof val, 'string', `Missing ${key} in ${lang}`);
      assert.ok(val.trim().length > 0, `Empty ${key} in ${lang}`);
      const rendered = t(key, lang);
      assert.notEqual(rendered, key, `Key ${key} rendered as raw key in ${lang}`);
    }
  }

  // 5. Every t('...') key referenced in all JSX files exists in TRANSLATIONS.en & has all 6 translations
  const jsxFiles = [
    path.join(root, 'src', 'App.jsx'),
    ...fs
      .readdirSync(path.join(root, 'src', 'components'))
      .filter((f) => f.endsWith('.jsx'))
      .map((f) => path.join(root, 'src', 'components', f)),
  ];
  const referencedKeys = new Set();
  for (const filePath of jsxFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    for (const match of content.matchAll(/\bt\(\s*['"]([^'"]+)['"]/g)) {
      referencedKeys.add(match[1]);
    }
  }
  assert.ok(referencedKeys.size >= 40, 'JSX components must use t() keys');
  for (const key of referencedKeys) {
    assert.ok(
      Object.prototype.hasOwnProperty.call(TRANSLATIONS.en, key),
      `JSX key "${key}" missing from TRANSLATIONS.en`
    );
    for (const lang of SUPPORTED_TRANSLATION_LANGUAGES) {
      assert.ok(
        Object.prototype.hasOwnProperty.call(TRANSLATIONS[lang], key),
        `JSX key "${key}" missing from TRANSLATIONS.${lang}`
      );
    }
  }

  // 6. CSS wrapping & fixed equal height bottom bar on 360px phone
  const css = fs.readFileSync(path.join(root, 'src', 'index.css'), 'utf8');
  assert.match(css, /\.nav-btn\s*\{[^}]*height:\s*60px/);
  assert.match(css, /\.split-grid\s*\{[^}]*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /overflow-wrap:\s*anywhere/);
});

test('Part M: index.html viewport-fit=cover, max-width 600px full-width CSS, 48px targets, >=72px centered mic below box, and Bill empty state examples', () => {
  const root = process.cwd();

  // 1. index.html viewport tag
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(
    html,
    /<meta\s+name="viewport"\s+content="width=device-width,\s*initial-scale=1,\s*viewport-fit=cover"\s*\/?>/
  );

  // 2. CSS: @media (max-width: 600px) uses full width 100% and wide screens center around 480px
  const css = fs.readFileSync(path.join(root, 'src', 'index.css'), 'utf8');
  assert.match(css, /@media\s*\(\s*max-width:\s*600px\s*\)/);
  assert.match(css, /\.app-shell\s*\{[^}]*max-width:\s*480px/);
  assert.match(
    css,
    /@media\s*\(\s*max-width:\s*600px\s*\)[\s\S]*?\.app-shell\s*\{[^}]*max-width:\s*100%/
  );

  // 3. Base font >= 16px, inputs >= 16px, buttons/controls >= 48px, mic button >= 72px centered
  assert.match(css, /font-size:\s*16px/);
  assert.match(css, /button\s*\{[^}]*min-height:\s*48px/);
  assert.match(css, /\.header-home-link\s*\{[^}]*min-height:\s*48px/);
  assert.match(css, /\.header-lang-select\s*\{[^}]*min-height:\s*48px/);
  assert.match(css, /\.header-settings-btn\s*\{[^}]*min-height:\s*48px/);
  assert.match(css, /\.mic-btn\s*\{[^}]*width:\s*80px[^}]*height:\s*80px/);
  assert.match(css, /\.voice-mic-row\s*\{[^}]*justify-content:\s*center/);
  assert.match(css, /env\(safe-area-inset-bottom/);

  // 4. VoiceBar puts mic row below text input row
  const voiceBar = fs.readFileSync(
    path.join(root, 'src', 'components', 'VoiceBar.jsx'),
    'utf8'
  );
  const inputIdx = voiceBar.indexOf('className="voice-input-row"');
  const micRowIdx = voiceBar.indexOf('className="voice-mic-row"');
  assert.ok(inputIdx > 0 && micRowIdx > inputIdx, 'Mic button row placed below text input');

  // 5. BillScreen empty state includes both example sentences and big MicButton
  const billScreen = fs.readFileSync(
    path.join(root, 'src', 'components', 'BillScreen.jsx'),
    'utf8'
  );
  assert.match(billScreen, /2 kg rice, 1 surf excel, 3 Parle-G/);
  assert.match(billScreen, /Put on Deepak's account/);
  assert.match(billScreen, /<MicButton/);
});
