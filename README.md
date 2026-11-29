# ShopTalk — `docker compose up` then open http://localhost:3000

```bash
docker compose up
```

Then open **http://localhost:3000** in your browser (no `.env` file or secret keys required; rebuild with `docker compose up --build`).

**Speak your bills. Track your udhaar.**

ShopTalk is a voice-first billing and credit (`udhaar`) web app for small shops in southern India — built with **React + Vite + plain CSS**, powered by a deterministic rule-based parser, persisted in `localStorage` with **no backend** and **no API keys required**.

- **Live Deployment**: [https://shoptalk-ivory.vercel.app](https://shoptalk-ivory.vercel.app)
- **Repository**: [https://github.com/dpkpaswan/ShopTalk](https://github.com/dpkpaswan/ShopTalk)

---

## Using Voice Input (Wispr Flow & Browser-Mic Backup)

- **Wispr Flow (Primary)**: The large text box on **Home**, **Bill**, and **UPI Payment** stays focused after commands and menu actions. Trigger your Wispr Flow hotkey and speak naturally (mixed languages, capitals, and full stops such as `"Two kilo rice, one Surf Excel, three Parle-G."`). ShopTalk displays the recognised text and runs when you press `Enter`, tap **Go**, or pause for the configurable auto-send delay (`1.5s` default). Incomplete fragments (such as `"2 kg rice,"`) wait rather than submitting early.
- **Browser-Mic Backup**: Tap the large round **Speak** icon button centered **below** the text box to dictate using the browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`). It turns chilli-red with a pulse while listening, stops automatically after **5 seconds of silence**, and shows a clear notice with **Retry** if the browser has no mic or internet.
- **Spoken Replies**: Uses browser `speechSynthesis` in the selected language when a matching voice exists, falling back cleanly to text-only display.

---

## Key Features

- **6-Language Screen Labels (English Fallback)**: Switching language on the Landing Page or header dropdown immediately updates screen labels in **English, Hindi, Tamil, Telugu, Kannada, and Malayalam** (`src/data/translations.js`). Missing keys fall back cleanly to English and raw translation keys are never shown; item names, customer names, numbers, `₹`, and `ShopTalk` are preserved untranslated. *(Note: the Demo UPI payment card remains English-only.)*
- **6-Language Mixed Speech Billing**: Accepts Tamil, Telugu, Kannada, Malayalam, Hindi, and English words together (`rendu kilo arisi`, `do`, `moonu`), context-aware homophones (`to`/`too` → `2` and `for` → `4` only before units or rupees), item aliases (`arisi`, `chawal`, `biyyam`, `akki` → **Rice**), filler stripping (`one more mango`), fuzzy matches, and remembered owner aliases.
- **Local-Only Profile & Non-Blocking Landing Page**: Choose language, **Continue as guest**, open **Try Demo Mode**, or save a local **Owner/Shop profile** stored only in browser `localStorage` (no passwords, no real accounts, and no backend login). Completion persists across refreshes, with a small header **Home** button to return.
- **Mobile Layout**: Configured with `viewport-fit=cover`, `100dvh` app shell, `100%` full width on screens `<= 600px` (centered `480px` column on wider screens), `>= 16px` base/input font size, `>= 48px` tap targets, single-line header controls at `360px`, Bill empty-state example sentences + **Speak** button, and a fixed bottom nav bar (`Home`, `Bill`, `Ledger`) with `env(safe-area-inset-bottom)` padding that hides while the on-screen keyboard is open over the text box.
- **Chat-Style Offline Demo Mode**: Shows each step as a **Shopkeeper** bubble, waits `1.5s`, then shows a **ShopTalk** reply bubble across 9 scripted steps (including a deliberate missing-name failure) with step counter, **Next** button, and optional **Auto-play** — works offline with no mic.
- **Demo UPI Payment (Simulated QR)**: Choosing **UPI** after `done` displays an offline `qrcode.react` SVG QR code for `upi://pay?pa=shoptalk.demo@upi&pn=<shop>&am=<total>&cu=INR` (fake UPI ID), the plain-code bill total, `DEMO PAYMENT: simulated, no real money`, and `Waiting for payment`. Stock and ledger update only after tapping **Simulate customer payment** or speaking/typing `"payment received"`; **Cancel** keeps the draft and saves nothing.
- **Ledger, Links & Daily Report (Owner only)**: Shows Daily Report (total bills, owner vs counter staff split, total sales, Cash/UPI/Udhaar totals), latest 10 transactions (`Latest 10 of N`), customer udhaar dues, simulated reminder previews, prefilled WhatsApp (`https://wa.me/...`) and SMS (`sms:...`) links in the active app language with fake phone numbers (disabled when balance is `0`), and stock tracking.
- **Ask Your Shop & Safety Guards**: Answers `"Aaj kitna bika?"`, `"how many bills today"`, `"kitne bill bane aaj"`, `"Who owes me the most?"`, `"Which items are running low?"`, and `"Deepak's balance"` strictly from local ledger/stock state. Money writes, qty > 50, total > ₹5000, ambiguous items (`"surf"`), and duplicate names (`"Which Deepak?"`) require explicit confirmation.

---

## Simulated or Not Built

- **Simulated Demo UPI Payment only**: No payment gateway, no bank integration, and no real payment detection; uses fake `shoptalk.demo@upi` and manual simulation (**Simulate customer payment** or `"payment received"`).
- **No automatic SMS, WhatsApp, or Telegram sending**: Reminder and Daily Report buttons only open prefilled `https://wa.me/...` and `sms:...` URLs addressed to fake placeholder numbers (`919999900000`–`4`).
- **No real authentication or accounts**: The landing **Sign up / Login** option creates a local browser profile (owner/shop name in `localStorage`) with no passwords or server verification.
- **No backend or cloud sync**: All bills, stock, customers, and profiles stay strictly in the current browser's `localStorage`.

---

## Optional Gemini AI Fallback

Gemini is **optional and OFF by default**. It is **never used for money calculations, totals, stock, or balances** — it only rewrites unclear (`LOW_CONFIDENCE`) phrases into simple command text when `VITE_GEMINI_KEY` is explicitly provided.

ShopTalk starts and runs all core features cleanly with **no `.env` file and no API key** (displaying `"AI key not set, using basic mode"` when unset).

To test optional Gemini phrasing normalization locally:

```bash
cp .env.example .env
# set VITE_GEMINI_KEY=your_key_here
docker compose up --build
```

---

## Local Development & Verification

```bash
npm install
npm test      # Runs automated tests (node --test tests/*.test.mjs)
npm run dev   # Starts Vite dev server
npm run build # Production static build (dist/)
```
