# ShopTalk — `docker compose up` then open http://localhost:3000

```bash
docker compose up
```

Then open **http://localhost:3000** in your browser (no `.env` file or secret keys required; rebuild with `docker compose up --build`).

**Speak your bills. Track your udhaar.**

ShopTalk is an offline-first, voice-first billing and credit (`udhaar`) web app built for small kirana and retail shops in southern India. Built with **React 19 + Vite 6 + plain CSS**, it runs a deterministic multilingual rule-based parser and plain-JavaScript money/stock math persisted in browser `localStorage` — with **no backend**, **no login server**, and **no API keys required**.

- **Live Deployment**: [https://shoptalk-ivory.vercel.app](https://shoptalk-ivory.vercel.app)
- **Repository**: [https://github.com/dpkpaswan/ShopTalk](https://github.com/dpkpaswan/ShopTalk)

---

## Quick Start

### Option 1: Docker Compose (Recommended, Zero Setup)
Runs a multi-stage `node:22-alpine` build served by `nginx:alpine` on port `3000` with SPA fallback routing (`try_files $uri $uri/ /index.html;`) and no `.env` file needed:

```bash
docker compose up --build
# Open http://localhost:3000
```

### Option 2: Local Node.js Development
Requires Node.js 22+ (no `.env` file needed):

```bash
npm ci
npm test       # Runs all 26 automated tests (node --test tests/*.test.mjs)
npm run dev    # Starts Vite dev server
npm run build  # Builds static production bundle into dist/
```

---

## Using Voice Input (Wispr Flow & Browser-Mic Backup)

- **Wispr Flow (Primary)**: The dictation box on **Home**, **Bill**, and **UPI Payment** keeps focus automatically after commands and menu actions. Trigger your Wispr Flow hotkey and dictate naturally — including mixed languages, capital letters, and periods (e.g., `"Two kilo rice, one Surf Excel, three Parle-G."`). Commands submit on `Enter`, **Go**, or after the configurable auto-send pause (`1.5s` default; options `1.0s`, `1.5s`, `2.5s`, `3.5s`, `Manual`). Incomplete fragments (`"2 kg rice,"`, `"put on"`) wait instead of submitting early.
- **Browser-Mic Backup**: Tap the large round **Speak** SVG icon button centered **below** the text box to dictate via the browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`). It turns chilli-red with a pulse while listening, stops automatically after **5 seconds of silence**, and displays a clear error banner + **Retry** button if mic permissions or internet are unavailable.
- **Spoken Replies**: Uses browser `speechSynthesis` in the selected app language when a matching voice exists, falling back silently to text-only display.

---

## Supported Commands & Voice Flow

| Category | Example Spoken / Typed Commands | Behavior |
|---|---|---|
| **Multi-item billing** | `"2 kg rice, 1 surf excel, 3 Parle-G"`, `"Two kilo rice. One Surf Excel. Three Parle-G."` | Adds recognized items immediately (`₹170`) |
| **Mixed South Indian + Hindi** | `"rendu kilo arisi, do surf excel, moonu parle-g"` | Recognizes multilingual numbers + item aliases |
| **Homophones & fillers** | `"one more mango"`, `"to kg rice"`, `"for pc parle-g"` | Strips fillers (`one more`/`another`/`also`/`more`); converts `to`/`too`→`2` & `for`→`4` only before units/rupees |
| **Bill corrections** | `"remove Parle-G"`, `"make rice 3 kg"`, `"add 1 more Surf Excel"`, `"undo"` | Updates draft quantities cleanly or reverses last action |
| **Unknown items & setup** | `"mango 20 rupees"`, `"2 kg rice, 1 mango, 3 Parle-G"`, `"remember arisy as rice"` | Adds known items right away and queues unknowns / confirms price/alias |
| **Ambiguity & safety** | `"1 surf"`, `"60 kg rice"`, `"40 oil"`, `"Which Deepak?"` | Prompts cleanly for item/customer choice, >50 qty, or >₹5000 order |
| **Checkout** | `"done"` → `"cash"` / `"upi"` (`"payment received"`) / `"Put on Deepak's account"` → `"yes"` | Cash saves immediately; UPI shows QR & waits; Udhaar requires confirmation |
| **Udhaar payment & reminders** | `"Deepak paid 200"`, `"send reminder to Deepak"` | Updates balance after confirmation; builds reminder in app language |
| **Ask Your Shop (Owner)** | `"Aaj kitna bika?"`, `"how many bills today"`, `"kitne bill bane aaj"`, `"Who owes me the most?"`, `"Which items are running low?"`, `"Deepak's balance"` | Answers strictly from local ledger/stock state, or `"I don't have that data."` |

---

## Screens & Key Features

1. **Landing Page (Non-Blocking & Local-Only)**:
   - Choose app language, **Continue as guest**, open **Try Demo Mode**, or save a local **Owner / Shop profile** (`Owner name` + `Shop name` saved only in browser `localStorage` — no passwords or server login).
   - Remembers completion across refreshes (`hasPassedLanding`); a **Home** button in the header lets you return anytime.
2. **Simplified Home Screen & Header Controls**:
   - Home displays **Today's Total**, active Draft pill (if any), the always-focused text box + centered **Speak** button, pending confirmation cards, and **Demo Mode**.
   - Header bar puts **Home**, **Language** selector, and **Role** (`Owner` / `Counter Staff` + Settings menu with `Auto-send pause` & `Undo`) in one row. Counter staff can bill and accept Cash/UPI, while Owner-only actions (`Ledger`, `Udhaar`, item setup, `Undo`, `Ask Your Shop`, reminders) reply `"Please ask the owner"`.
3. **Demo Mode (Interactive Chat Transcript)**:
   - Runs 9 deterministic offline steps (bill, correction, `done`, udhaar, confirmation, 3 Ask Your Shop questions, and 1 deliberate unknown-name failure) showing **Shopkeeper** and **ShopTalk** bubbles (`1.5s` delay) with step counter, **Next** button, and optional **Auto-play**. Works offline with no mic.
4. **Live Draft Bill Screen**:
   - Line-item table (`Item`, `Qty` with `-`/`+`, `Rate`, `Total`, remove `×`), plain-code **Grand Total**, **Done (Save Bill)**, and **Undo**.
   - When the draft is empty, shows two example phrases (`"2 kg rice, 1 surf excel, 3 Parle-G"` and `"Put on Deepak's account"`) plus the centered **Speak** button so the screen is never blank.
5. **Demo UPI Payment Screen (`qrcode.react`)**:
   - Choosing **UPI** renders an offline SVG QR code encoding `upi://pay?pa=shoptalk.demo@upi&pn=<shop>&am=<total>&cu=INR`, displays the exact total, `DEMO PAYMENT: simulated, no real money`, and `Waiting for payment`.
   - The bill, stock reduction, and ledger `UPI` total save **only** after tapping **Simulate customer payment** or typing/saying `"payment received"`; **Cancel** keeps the draft and saves nothing. Both **Owner** and **Counter Staff** roles are recorded on saved bills (`createdByRole`).
6. **Ledger Screen (Owner Only)**:
   - **Daily Report Card**: Total Sales, `Total Bills`, `Owner Bills`, `Staff Bills` (legacy saved bills without `createdByRole` count as Owner), Cash/UPI/Udhaar split, collected udhaar payments, plus **Send report on WhatsApp** and **Send report by SMS** links.
   - **Customer Udhaar Dues**: Shows balance, fake phone, disabled reminder controls when balance is `0`, simulated preview box synchronized to the active **app language**, and `wa.me` / `sms:` links.
   - **Transactions, Stock & Aliases**: Lists **Latest 10 of N** saved transactions, low-stock highlights (`<= 5` units), owner-learned aliases, and **Reset Seed Data**.
7. **6-Language UI & Mobile-First Layout**:
   - Screen labels (bottom nav, Landing, Home, Voice bar, Bill, Ledger, Daily Report, prompts) translate across **English, Hindi, Tamil, Telugu, Kannada, and Malayalam** (`src/data/translations.js`) with automatic English fallback and raw-key protection. Item names, customer names, numbers, `₹`, and `ShopTalk` remain untranslated.
   - Configured with `viewport-fit=cover`, `100dvh` container, `100%` width on screens `<= 600px` (centered `480px` column on desktop), `>= 16px` base/input font sizes, `>= 48px` tap targets, and a fixed equal-height bottom nav bar with `env(safe-area-inset-bottom)` that hides when the phone keyboard opens over the text box.

---

## Starter Seed Data (Placeholder Demo Data)

- **Catalog (`SEED_ITEMS`)**: `15` preloaded grocery items with prices, units, initial stock, and multilingual aliases (`Rice`, `Sugar`, `Parle-G`, `Surf Excel`, `Surf Excel Matic`, `Tea Powder`, `Oil`, `Salt`, `Milk`, `Soap`, `Dal`, `Atta`, `Maggi`, `Coffee`, `Tide`).
- **Customers (`SEED_CUSTOMERS`)**: `Deepak` (`₹312`, `919999900001`), `Aarya` (`₹0`, `919999900002`), `Darshan` (`₹150`, `919999900003`), `Dhruv` (`₹85`, `919999900004`).
- **Owner / UPI Demo Placeholders**: `OWNER_PHONE = '919999900000'`, `DEMO_UPI_ID = 'shoptalk.demo@upi'`, `DEFAULT_SHOP_NAME = 'ShopTalk Demo Shop'`.

---

## Project Structure

```text
ShopTalk/
├── index.html                        # Viewport meta (viewport-fit=cover) & root mount
├── package.json                      # Dependencies: react, react-dom, qrcode.react; dev: vite
├── Dockerfile                        # Multi-stage node:22-alpine build -> nginx:alpine
├── docker-compose.yml                # Runs nginx on port 3000:80 with no env_file
├── nginx.conf                        # Static serving + try_files SPA fallback
├── .github/workflows/docker-check.yml # CI test, Docker build & curl localhost:3000 check
├── src/
│   ├── App.jsx                       # App shell, header controls, screen routing, Demo Chat
│   ├── index.css                     # Palette, fixed bottom nav, 360px/mobile-first rules
│   ├── components/
│   │   ├── LandingScreen.jsx         # Guest / Local Profile / Try Demo Mode landing
│   │   ├── HomeScreen.jsx            # Today's Total, VoiceBar, prompts, Demo Mode chat
│   │   ├── BillScreen.jsx            # Live draft bill table & empty-state examples + mic
│   │   ├── UpiPaymentScreen.jsx      # Demo-only offline UPI QR code & simulated confirmation
│   │   ├── LedgerScreen.jsx          # Owner Daily Report, WhatsApp/SMS links, Latest 10 of N tx, stock
│   │   ├── PendingPrompt.jsx         # Disambiguation & yes/no/payment choice cards
│   │   ├── VoiceBar.jsx              # Auto-focused Wispr text box & shared round Speak MicButton
│   │   └── BottomNav.jsx             # Fixed 3-tab bottom bar (Home, Bill, Ledger)
│   ├── data/
│   │   ├── seedData.js               # 15 starter items, 4 fake customers, fake owner phone & UPI ID
│   │   ├── dictionaries.js           # Multilingual numbers, units, reminder generator
│   │   ├── translations.js           # t(key) + 94 UI keys in en/hi/ta/te/kn/ml w/ EN fallback
│   │   └── demoScript.js             # 9 deterministic Demo Mode steps
│   ├── engine/
│   │   ├── sentenceParser.js         # Rule-based intent & chunk parser
│   │   ├── fuzzyMatch.js             # Homophones, filler stripping, Levenshtein matching
│   │   ├── shopReducer.js            # Pure state transitions, plain-code math, undo snapshots
│   │   ├── askYourShop.js            # Local ledger/stock Q&A + today summary
│   │   └── geminiFallback.js         # Optional Gemini normalizer (OFF by default, never for math)
│   ├── utils/
│   │   ├── storage.js                # Safe localStorage load/save & legacy cleanup
│   │   └── links.js                  # WhatsApp, SMS, daily report, and upi:// link builders
│   └── voice/
│       ├── useVoiceInput.js          # Focus manager, auto-submit debounce, Web Speech mic
│       └── speechReply.js            # Browser speechSynthesis wrapper + 6 template translations
└── tests/
    ├── engine.test.mjs               # Core billing, corrections, staff restrictions, Q&A, Demo Mode
    ├── hardening.test.mjs            # Docker/nginx config, homophones/fillers, queue, localStorage errors
    └── final-update.test.mjs         # Capitalization, links, Daily Report, reminders, landing, J/K/L/M
```

---

## Simulated or Not Built

- **Simulated Demo UPI Payment only**: Uses fake `shoptalk.demo@upi` and an offline QR code; there is no payment gateway, bank API, or real payment verification.
- **No automatic SMS, WhatsApp, or Telegram sending**: Reminder and Daily Report buttons only open prefilled `https://wa.me/...` and `sms:...` URLs addressed to fake placeholder numbers (`919999900000`–`4`).
- **No real authentication or accounts**: The landing **Sign up / Login** option creates a local browser profile (`Local Profile` in `localStorage`) with no passwords or server verification.
- **No backend or multi-device sync**: All state lives strictly in the current browser's `localStorage`.
- **Partial dynamic voice reply translation**: Screen UI labels translate across all 6 languages (excluding the demo UPI screen), whereas `speechReply.js` translates 6 common reply templates and returns other dynamic replies/Ask Your Shop responses in English.

---

## Optional Gemini AI Fallback

Gemini is **optional and OFF by default**. It is **never used for money calculations, totals, stock, or balances** — it is called only when `VITE_GEMINI_KEY` is explicitly set and a command fails rule parsing (`LOW_CONFIDENCE`), to normalize phrasing into simple text for the deterministic parser.

ShopTalk runs all core features cleanly with **no `.env` file and no API key** (displaying `"AI key not set, using basic mode"` when unset).

```bash
cp .env.example .env
# set VITE_GEMINI_KEY=your_key_here
docker compose up --build
```

---

## Verification & CI

- `npm test` executes **26 automated Node tests** across `tests/engine.test.mjs`, `tests/hardening.test.mjs`, and `tests/final-update.test.mjs`.
- `.github/workflows/docker-check.yml` checks out the repo cleanly without `.env`, runs `npm ci && npm test`, builds/starts `docker compose up --build -d`, and verifies `http://localhost:3000` serves `"ShopTalk"` (not `"Welcome to nginx"`).
