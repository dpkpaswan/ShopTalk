import {
  AFFIRMATIVE_WORDS,
  CURRENCY_WORDS,
  NEGATIVE_WORDS,
  NUMBER_WORDS,
  SCALE_WORDS,
} from '../data/dictionaries.js';
import {
  extractFirstNumber,
  extractQuantityAndItemText,
  matchCustomer,
  matchItem,
  normalizeText,
  parseNumberAtStart,
  stripLeadingAddFillers,
} from './fuzzyMatch.js';

/**
 * Checks whether an utterance is an affirmative or negative spoken response.
 */
export function classifyYesNo(rawText) {
  const norm = normalizeText(rawText);
  if (!norm) return null;
  const tokens = norm.split(' ');
  const hasYes = tokens.some((t) => AFFIRMATIVE_WORDS.has(t));
  const hasNo = tokens.some((t) => NEGATIVE_WORDS.has(t));
  if (hasYes && !hasNo) return 'yes';
  if (hasNo && !hasYes) return 'no';
  return null;
}

/**
 * Splits a multi-item billing utterance on commas, conjunctions, or numeric boundaries.
 */
export function splitBillingChunks(rawText) {
  const norm = normalizeText(rawText);
  if (!norm) return [];

  // Replace comma/conjunction/sentence-period separators (keep decimal dots like 1.5)
  const primaryParts = rawText
    .split(/[,;\n]+|(?<!\d)\.(?!\d)|\b(?:and|aur|plus|also|matrum|mattu|mariyu|pinne)\b/i)
    .map((p) => p.trim())
    .filter(Boolean);

  const result = [];
  for (const part of primaryParts) {
    const partNorm = normalizeText(part);
    const tokens = partNorm.split(' ').filter(Boolean);
    // If a single part contains multiple items separated only by spaces (e.g. "2 kg rice 1 surf excel")
    let startIdx = 0;
    let i = 0;
    while (i < tokens.length) {
      const parsed = parseNumberAtStart(tokens.slice(i));
      if (parsed && i > startIdx) {
        // Only split if the preceding slice already has at least one non-number item word
        const prevSlice = tokens.slice(startIdx, i).join(' ');
        if (extractQuantityAndItemText(prevSlice)) {
          result.push(prevSlice);
          startIdx = i;
        }
      }
      i += parsed ? parsed.consumed : 1;
    }
    const tail = tokens.slice(startIdx).join(' ').trim();
    if (tail) result.push(tail);
  }

  return result;
}

/**
 * Parses a raw utterance into a structured ShopTalk intent.
 * Returns a pure intent object; state mutations and money math live in shopReducer.js.
 */
export function parseUtterance(rawText, state) {
  const norm = normalizeText(rawText);
  if (!norm || norm.length < 1) {
    return { type: 'LOW_CONFIDENCE' };
  }

  // 1. Handle active pending interaction states first
  if (state.pendingAction) {
    const pending = state.pendingAction;

    if (
      pending.type === 'CONFIRM_UDHAAR' ||
      pending.type === 'CONFIRM_PAYMENT' ||
      pending.type === 'CONFIRM_LARGE_ORDER' ||
      pending.type === 'CONFIRM_ALIAS' ||
      pending.type === 'CONFIRM_FUZZY_LINE' ||
      pending.type === 'CONFIRM_SETUP_ITEM'
    ) {
      const yn = classifyYesNo(norm);
      if (yn === 'yes') return { type: 'CONFIRM_PENDING' };
      if (yn === 'no') return { type: 'CANCEL_PENDING' };
      return { type: 'LOW_CONFIDENCE_PENDING' };
    }

    if (pending.type === 'DISAMBIGUATE_ITEM') {
      const yn = classifyYesNo(norm);
      if (yn === 'no') return { type: 'CANCEL_PENDING' };
      const chosen = matchOptionFromSpeech(norm, pending.candidates, (c) => c.name);
      if (chosen) {
        return { type: 'PICK_DISAMBIGUATION', candidateId: chosen.id };
      }
      return { type: 'LOW_CONFIDENCE_PENDING' };
    }

    if (pending.type === 'DISAMBIGUATE_CUSTOMER') {
      const yn = classifyYesNo(norm);
      if (yn === 'no') return { type: 'CANCEL_PENDING' };
      const chosen = matchOptionFromSpeech(norm, pending.candidates, (c) => c.name);
      if (chosen) {
        return { type: 'PICK_DISAMBIGUATION', candidateId: chosen.id };
      }
      return { type: 'LOW_CONFIDENCE_PENDING' };
    }

    if (pending.type === 'UNKNOWN_ITEM_PRICE') {
      const yn = classifyYesNo(norm);
      if (yn === 'no') return { type: 'CANCEL_PENDING' };

      const aliasMatch = norm.match(/(?:same as|alias|like|means)\s+(.+)/);
      if (aliasMatch) {
        return { type: 'RESOLVE_UNKNOWN_AS_ALIAS', targetQuery: aliasMatch[1].trim() };
      }

      const price = extractFirstNumber(norm);
      if (price !== null && price > 0) {
        return { type: 'RESOLVE_UNKNOWN_WITH_PRICE', price };
      }
      return { type: 'LOW_CONFIDENCE_PENDING' };
    }

    if (pending.type === 'PAYMENT_CHOICE') {
      const yn = classifyYesNo(norm);
      if (yn === 'no') return { type: 'CANCEL_PENDING' };
      if (/\b(cash|nakad|rokda|panam|dabbu)\b/.test(norm)) {
        return { type: 'SELECT_PAYMENT_MODE', mode: 'cash' };
      }
      if (/\b(upi|gpay|google pay|phonepe|paytm|online|qr|scan)\b/.test(norm)) {
        return { type: 'SELECT_PAYMENT_MODE', mode: 'upi' };
      }
      const udhaarCust = extractUdhaarCustomer(rawText);
      if (udhaarCust) {
        return { type: 'UDHAAR_REQUEST', customerQuery: udhaarCust };
      }
      if (/\b(udhaar|udhar|credit|khata|account|baaki|baki)\b/.test(norm)) {
        return { type: 'UDHAAR_NEEDS_CUSTOMER' };
      }
      return { type: 'LOW_CONFIDENCE_PENDING' };
    }

    if (pending.type === 'UDHAAR_CUSTOMER_PROMPT') {
      const yn = classifyYesNo(norm);
      if (yn === 'no') return { type: 'CANCEL_PENDING' };
      const udhaarCust = extractUdhaarCustomer(rawText) || norm;
      return { type: 'UDHAAR_REQUEST', customerQuery: udhaarCust };
    }

    if (pending.type === 'UPI_PAYMENT_PENDING') {
      const yn = classifyYesNo(norm);
      if (yn === 'no') return { type: 'CANCEL_PENDING' };
      if (
        /^(?:payment received|received|payment done|upi received|simulate customer payment|customer paid|paid)$/.test(
          norm
        ) ||
        /\b(?:payment received|upi received|payment done|simulate customer payment)\b/.test(
          norm
        )
      ) {
        return { type: 'CONFIRM_UPI_PAYMENT' };
      }
      return { type: 'LOW_CONFIDENCE_PENDING' };
    }
  }

  // 2. Undo command
  if (/^(undo|cancel last|reverse|wapas|vapas|revert)$/.test(norm)) {
    return { type: 'UNDO' };
  }

  // 3. Done / finish draft command
  if (/^(done|finish|complete|save bill|bill done|bas|ho gaya|mudinjadhu|ayindi|aayitu)$/.test(norm)) {
    return { type: 'DONE_BILL' };
  }

  // 4. Explicit alias teaching: "remember <alias> as <item>" or "<alias> means <item>"
  const teachMatch = norm.match(
    /^(?:remember|add alias|alias)\s+(.+?)\s+(?:as|for|to|means)\s+(.+)$/
  );
  if (teachMatch) {
    return {
      type: 'TEACH_ALIAS',
      aliasText: teachMatch[1].trim(),
      targetQuery: teachMatch[2].trim(),
    };
  }
  const meansMatch = norm.match(/^(.+?)\s+means\s+(.+)$/);
  if (meansMatch) {
    return {
      type: 'TEACH_ALIAS',
      aliasText: meansMatch[1].trim(),
      targetQuery: meansMatch[2].trim(),
    };
  }

  // 5. Add new customer: "add customer <name>" / "new customer <name>"
  const addCustMatch = norm.match(/^(?:add|new|create)\s+customer\s+(.+)$/);
  if (addCustMatch) {
    return { type: 'ADD_CUSTOMER', name: addCustMatch[1].trim() };
  }

  // 6. Send reminder command: "send reminder to <name>"
  const reminderMatch = norm.match(/^(?:send\s+)?reminder\s+(?:to|for)\s+(.+)$/);
  if (reminderMatch) {
    return { type: 'SEND_REMINDER', customerQuery: reminderMatch[1].trim() };
  }

  // 7. Customer payment received: "<name> paid <amount>" / "<name> gave <amount>"
  const paidMatch = norm.match(
    /^(.+?)\s+(?:paid|gave|diya|diye|kodutha|kottaru|icharu|jama)\s+(.+)$/
  );
  if (paidMatch) {
    const amount = extractFirstNumber(paidMatch[2]);
    if (amount !== null && amount > 0) {
      return {
        type: 'PAYMENT_RECEIVED',
        customerQuery: paidMatch[1].trim(),
        amount,
      };
    }
  }

  // 8. Udhaar request: "Put on Deepak's account" / "add to Deepak udhaar"
  const udhaarCustomer = extractUdhaarCustomer(rawText);
  if (udhaarCustomer) {
    return { type: 'UDHAAR_REQUEST', customerQuery: udhaarCustomer };
  }

  // 9. Draft bill corrections
  // "remove Parle-G" / "Parle-G hatao"
  const removeMatch = norm.match(/^(?:remove|delete|drop|hatao|nikalo|eduthudu|theesey)\s+(.+)$/);
  if (removeMatch) {
    return { type: 'REMOVE_ITEM', itemQuery: removeMatch[1].trim() };
  }
  const suffixRemoveMatch = norm.match(/^(.+?)\s+(?:remove|hatao|nikalo|delete)$/);
  if (suffixRemoveMatch) {
    return { type: 'REMOVE_ITEM', itemQuery: suffixRemoveMatch[1].trim() };
  }

  // "add 1 more Surf Excel"
  const addMoreMatch = norm.match(/^add\s+(.+?)\s+more\s+(.+)$/);
  if (addMoreMatch) {
    const qty = extractFirstNumber(addMoreMatch[1]);
    if (qty !== null && qty > 0) {
      return {
        type: 'ADD_MORE_ITEM',
        qty,
        itemQuery: addMoreMatch[2].trim(),
      };
    }
  }

  // "make rice 3 kg" / "change rice to 3 kg"
  const makeMatch = norm.match(
    /^(?:make|change|update|set)\s+(.+?)\s+(?:to\s+)?(\S+(?:\s+\S+)?)\s*(?:kg|kilo|kilos|pkt|packet|packets|pack|l|litre|liters|pc|pcs|किलो|கிலோ|కిలో|ಕಿಲೋ|കിലോ)?$/
  );
  if (makeMatch) {
    const qty = extractFirstNumber(makeMatch[2]);
    if (qty !== null && qty > 0) {
      return {
        type: 'SET_ITEM_QTY',
        itemQuery: makeMatch[1].trim(),
        qty,
      };
    }
  }

  // 10. Ask Your Shop queries (check BEFORE setup/billing so questions never add items)
  if (isAskYourShopQuery(rawText, norm)) {
    return { type: 'ASK_SHOP', question: rawText };
  }

  // 11. Setup item price: "Parle-G, ten rupees" / "Samosa, 15 rupees"
  const setupIntent = parseSetupIntent(rawText);
  if (setupIntent) {
    return setupIntent;
  }

  // 12. Direct cash / upi payment if draft has items
  if (/^(cash|upi)$/.test(norm) && state.draftBill.length > 0) {
    return { type: 'SELECT_PAYMENT_MODE', mode: norm };
  }

  // 13. Multi-item billing chunks
  const chunks = splitBillingChunks(rawText);
  const parsedLines = [];
  for (const chunk of chunks) {
    const extracted = extractQuantityAndItemText(chunk);
    if (extracted) {
      parsedLines.push(extracted);
    }
  }

  if (parsedLines.length > 0) {
    // Reject pure noise words that do not look like numbers/items when single short unknown token
    if (
      parsedLines.length === 1 &&
      !parsedLines[0].hasExplicitQty &&
      parsedLines[0].itemQuery.split(' ').length === 1
    ) {
      const probe = matchItem(
        parsedLines[0].itemQuery,
        state.items,
        state.learnedAliases
      );
      if (probe.status === 'unknown') {
        // Single unrecognized word like "hello" -> low confidence unless explicitly multi-word or qty given
        const hasKnownQtyOrAction = parsedLines[0].hasExplicitQty;
        if (!hasKnownQtyOrAction && parsedLines[0].itemQuery.length < 4) {
          return { type: 'LOW_CONFIDENCE' };
        }
      }
    }

    return { type: 'BILL_ITEMS', lines: parsedLines };
  }

  // Check if user tried speaking a customer name alone for udhaar/balance context
  const custCheck = matchCustomer(norm, state.customers);
  if (custCheck.status === 'exact' || custCheck.status === 'ambiguous') {
    return { type: 'ASK_SHOP', question: `${norm} balance` };
  }

  return { type: 'LOW_CONFIDENCE' };
}

function extractUdhaarCustomer(rawText) {
  const norm = normalizeText(rawText);
  // "Put on Deepak's account" / "put it to Deepak's account" / "add to Deepak khata"
  const pattern1 = norm.match(
    /(?:put|add|write|charge|credit|save)\s+(?:it\s+)?(?:on|in|to|under)\s+(.+?)\s*(?:s\s+)?(?:account|khata|udhaar|udhar|credit)/
  );
  if (pattern1) return pattern1[1].trim();

  // "udhaar Deepak" / "credit to Deepak" / "Deepak udhaar"
  const pattern2 = norm.match(/^(?:udhaar|udhar|credit|khata)\s+(?:to|for|on)?\s*(.+)$/);
  if (pattern2) return pattern2[1].trim();

  const pattern3 = norm.match(/^(.+?)\s+(?:account|khata|udhaar|udhar)$/);
  if (pattern3 && !/(how|what|who|check|show|balance)/.test(pattern3[1])) {
    return pattern3[1].trim();
  }

  return null;
}

function parseSetupIntent(rawText) {
  const norm = normalizeText(rawText);
  const rawTokens = norm.split(' ').filter(Boolean);
  const { tokens } = stripLeadingAddFillers(rawTokens);
  const hasCurrencySymbol = /₹/.test(rawText);
  const hasCurrencyWord = hasCurrencySymbol || tokens.some((t) => CURRENCY_WORDS.has(t));
  if (!hasCurrencyWord) return null;

  // Must not be a multi-item comma-separated bill with quantities on multiple parts
  const parts = rawText.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length > 2) return null;

  let priceIdx = -1;
  let priceVal = null;

  // Case A: "<item> <number> rupees"
  for (let i = 0; i < tokens.length; i += 1) {
    if (CURRENCY_WORDS.has(tokens[i])) {
      for (let start = Math.max(0, i - 3); start < i; start += 1) {
        const parsed = parseNumberAtStart(tokens.slice(start, i));
        if (parsed && start + parsed.consumed === i) {
          priceIdx = start;
          priceVal = parsed.value;
          break;
        }
      }
      if (priceVal !== null) break;

      // Case B: "<item> Rs <number>" (currency word before number)
      const after = parseNumberAtStart(tokens.slice(i + 1));
      if (after && i + 1 + after.consumed === tokens.length) {
        priceIdx = i;
        priceVal = after.value;
        break;
      }
    }
  }

  // Case C: "<item> ₹<number>" or "<item> 2 ₹" (trailing number when ₹ present)
  if (priceVal === null && hasCurrencySymbol && tokens.length >= 2) {
    for (let start = Math.max(1, tokens.length - 3); start < tokens.length; start += 1) {
      const parsed = parseNumberAtStart(tokens.slice(start));
      if (parsed && start + parsed.consumed === tokens.length) {
        priceIdx = start;
        priceVal = parsed.value;
        break;
      }
    }
  }

  if (priceVal === null || priceVal <= 0 || priceIdx <= 0) return null;

  const itemTokens = tokens
    .slice(0, priceIdx)
    .filter((t) => !['price', 'rate', 'cost', 'is', 'of', 'for', 'set', 'add', 'rupees', 'rs'].includes(t));

  // Avoid confusing "2 kg rice 120 rupees" with setup
  if (
    itemTokens.length > 1 &&
    (/^\d+$/.test(itemTokens[0]) ||
      Object.prototype.hasOwnProperty.call(NUMBER_WORDS, itemTokens[0]) ||
      Object.prototype.hasOwnProperty.call(SCALE_WORDS, itemTokens[0]))
  ) {
    return null;
  }

  const itemName = itemTokens.join(' ').trim();
  if (!itemName) return null;

  return {
    type: 'SETUP_ITEM',
    itemQuery: itemName,
    price: priceVal,
  };
}

function isAskYourShopQuery(rawText, norm) {
  if (rawText.trim().endsWith('?')) return true;
  if (
    /^(what|who|which|how|aaj|kitna|kitne|show|check|tell|sabse|yesterday|last|profit|business)/.test(
      norm
    )
  ) {
    return true;
  }
  if (
    /(kitna bika|kitne bill|bill bane|bills today|today bills|who owes|running low|low stock|balance|sales today|today sales)/.test(
      norm
    )
  ) {
    return true;
  }
  return false;
}

function matchOptionFromSpeech(norm, candidates, getLabel) {
  if (!candidates || candidates.length === 0) return null;
  if (/^(1|first|one|ek|onnu|ondhu|okati)$/.test(norm)) return candidates[0];
  if (/^(2|second|two|do|rendu|eradu|rondu)$/.test(norm) && candidates[1]) {
    return candidates[1];
  }

  let best = null;
  let bestOverlap = 0;
  for (const cand of candidates) {
    const labelNorm = normalizeText(getLabel(cand));
    if (labelNorm === norm) return cand;
    const candTokens = labelNorm.split(' ');
    const normTokens = norm.split(' ');
    const overlap = normTokens.filter((t) => candTokens.includes(t)).length;
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      best = cand;
    }
  }
  return bestOverlap > 0 ? best : null;
}
