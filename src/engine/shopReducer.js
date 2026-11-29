import {
  LARGE_AMOUNT_THRESHOLD,
  LARGE_QTY_THRESHOLD,
} from '../data/seedData.js';
import { buildReminderMessage } from '../data/dictionaries.js';
import { answerShopQuestion, formatRupees, getTodayKey } from './askYourShop.js';
import { matchCustomer, matchItem, normalizeText } from './fuzzyMatch.js';

/**
 * Pure helpers for Part I local landing page and header profile transitions.
 */
export function enterAppAsGuest(state) {
  return { ...state, hasPassedLanding: true };
}

export function saveLocalProfileState(state, ownerName, shopName) {
  return {
    ...state,
    hasPassedLanding: true,
    profile: {
      ownerName: typeof ownerName === 'string' ? ownerName.trim() : '',
      shopName: typeof shopName === 'string' ? shopName.trim() : '',
    },
  };
}

export function returnToLandingScreen(state) {
  return { ...state, hasPassedLanding: false };
}

/**
 * Computes deterministic grand total of a draft bill.
 */
export function computeDraftTotal(draftBill) {
  const sum = draftBill.reduce(
    (acc, line) => acc + line.qty * line.price,
    0
  );
  return Math.round((sum + Number.EPSILON) * 100) / 100;
}

function roundMoney(val) {
  return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
}

function makeSnapshot(state) {
  return {
    items: state.items.map((it) => ({ ...it, aliases: [...it.aliases] })),
    customers: state.customers.map((c) => ({ ...c })),
    learnedAliases: { ...state.learnedAliases },
    draftBill: state.draftBill.map((line) => ({ ...line })),
    ledger: state.ledger.map((entry) => ({
      ...entry,
      lines: entry.lines ? entry.lines.map((l) => ({ ...l })) : undefined,
    })),
    lastReminder: state.lastReminder ? { ...state.lastReminder } : null,
  };
}

function pushUndo(state) {
  return [...state.undoStack.slice(-19), makeSnapshot(state)];
}

function toTitleCase(str) {
  return str
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function applyLinesToDraft(currentDraft, resolvedLines) {
  const next = currentDraft.map((l) => ({ ...l }));
  for (const resolved of resolvedLines) {
    const existing = next.find((l) => l.itemId === resolved.item.id);
    if (resolved.replaceQty) {
      if (existing) {
        existing.qty = resolved.qty;
        existing.lineTotal = roundMoney(existing.qty * existing.price);
      } else {
        next.push({
          itemId: resolved.item.id,
          name: resolved.item.name,
          unit: resolved.item.unit,
          price: resolved.item.price,
          qty: resolved.qty,
          lineTotal: roundMoney(resolved.qty * resolved.item.price),
        });
      }
    } else if (existing) {
      existing.qty = roundMoney(existing.qty + resolved.qty);
      existing.lineTotal = roundMoney(existing.qty * existing.price);
    } else {
      next.push({
        itemId: resolved.item.id,
        name: resolved.item.name,
        unit: resolved.item.unit,
        price: resolved.item.price,
        qty: resolved.qty,
        lineTotal: roundMoney(resolved.qty * resolved.item.price),
      });
    }
  }
  return next;
}

function buildPendingPromptForItem(state, itemTask, remainingQueue, addedPrefix = '') {
  if (itemTask.status === 'ambiguous') {
    return {
      nextState: {
        ...state,
        pendingAction: {
          type: 'DISAMBIGUATE_ITEM',
          candidates: itemTask.candidates,
          qty: itemTask.qty,
          remainingQueue,
        },
      },
      reply: `${addedPrefix}Did you mean ${itemTask.candidates.map((c) => c.name).join(' or ')}?`,
    };
  }

  if (itemTask.status === 'unknown') {
    if (state.role !== 'owner') {
      return {
        nextState: { ...state, pendingAction: null },
        reply: addedPrefix ? `${addedPrefix}Please ask the owner` : 'Please ask the owner',
      };
    }
    return {
      nextState: {
        ...state,
        pendingAction: {
          type: 'UNKNOWN_ITEM_PRICE',
          itemName: toTitleCase(itemTask.itemQuery),
          rawAlias: normalizeText(itemTask.itemQuery),
          qty: itemTask.qty,
          remainingQueue,
        },
      },
      reply: `${addedPrefix}I don't know ${toTitleCase(itemTask.itemQuery)}. What is the price in rupees?`,
    };
  }

  // Moderate fuzzy match confirmation
  return {
    nextState: {
      ...state,
      pendingAction: {
        type: 'CONFIRM_FUZZY_LINE',
        aliasKey: normalizeText(itemTask.itemQuery),
        itemId: itemTask.item.id,
        itemName: itemTask.item.name,
        qty: itemTask.qty,
        replaceQty: Boolean(itemTask.replaceQty),
        remainingQueue,
      },
    },
    reply: `${addedPrefix}Did you mean ${itemTask.item.name} for "${normalizeText(itemTask.itemQuery)}"? Say yes to remember and add.`,
  };
}

function processBillingQueue(state, queue) {
  const immediateResolved = [];
  const deferredTasks = [];

  for (const line of queue) {
    const matched = matchItem(line.itemQuery, state.items, state.learnedAliases);

    if (matched.status === 'ambiguous') {
      deferredTasks.push({
        status: 'ambiguous',
        candidates: matched.candidates,
        qty: line.qty,
        itemQuery: line.itemQuery,
      });
      continue;
    }

    if (matched.status === 'unknown') {
      deferredTasks.push({
        status: 'unknown',
        qty: line.qty,
        itemQuery: line.itemQuery,
      });
      continue;
    }

    if (matched.status === 'fuzzy' && matched.score < 0.85 && state.role === 'owner') {
      deferredTasks.push({
        status: 'fuzzy',
        item: matched.item,
        qty: line.qty,
        replaceQty: Boolean(line.replaceQty),
        itemQuery: line.itemQuery,
      });
      continue;
    }

    immediateResolved.push({
      item: matched.item,
      qty: line.qty,
      replaceQty: Boolean(line.replaceQty),
    });
  }

  let workingState = state;
  let addedPrefix = '';

  // Apply all immediately recognized items to draftBill right away
  if (immediateResolved.length > 0) {
    const candidateDraft = applyLinesToDraft(state.draftBill, immediateResolved);
    const newTotal = computeDraftTotal(candidateDraft);
    const maxQty = Math.max(
      ...immediateResolved.map((r) => r.qty),
      ...candidateDraft.map((l) => l.qty)
    );

    if (maxQty > LARGE_QTY_THRESHOLD || newTotal > LARGE_AMOUNT_THRESHOLD) {
      return {
        nextState: {
          ...state,
          pendingAction: {
            type: 'CONFIRM_LARGE_ORDER',
            resolvedLines: immediateResolved,
            newTotal,
            remainingQueue: deferredTasks.map((t) => ({
              itemQuery: t.itemQuery,
              qty: t.qty,
              replaceQty: Boolean(t.replaceQty),
            })),
          },
        },
        reply: `Large order: total ${formatRupees(newTotal)} rupees. Say yes to confirm.`,
      };
    }

    const undoStack = pushUndo(state);
    workingState = {
      ...state,
      draftBill: candidateDraft,
      pendingAction: null,
      undoStack,
    };

    if (deferredTasks.length === 0) {
      return {
        nextState: workingState,
        reply: `Total ${formatRupees(newTotal)} rupees. Say done to confirm.`,
        switchScreen: 'bill',
      };
    }

    const addedNames = immediateResolved.map((r) => r.item.name).join(', ');
    addedPrefix = `Added ${addedNames} (total ${formatRupees(newTotal)} rupees). `;
  }

  // Queue any unknown/ambiguous items one by one while keeping already-added draft items
  if (deferredTasks.length > 0) {
    const [firstTask, ...restTasks] = deferredTasks;
    const remainingQueue = restTasks.map((t) => ({
      itemQuery: t.itemQuery,
      qty: t.qty,
      replaceQty: Boolean(t.replaceQty),
    }));
    const outcome = buildPendingPromptForItem(
      workingState,
      firstTask,
      remainingQueue,
      addedPrefix
    );
    return {
      ...outcome,
      switchScreen: immediateResolved.length > 0 ? 'bill' : undefined,
    };
  }

  return {
    nextState: workingState,
    reply: "I didn't catch that. Please say it again.",
  };
}

function finalizeBillSale(state, paymentMode, customer = null) {
  const total = computeDraftTotal(state.draftBill);
  const undoStack = pushUndo(state);
  const todayKey = getTodayKey();

  const updatedItems = state.items.map((item) => {
    const sold = state.draftBill.find((line) => line.itemId === item.id);
    if (!sold) return item;
    return {
      ...item,
      stock: Math.max(0, roundMoney(item.stock - sold.qty)),
    };
  });

  let updatedCustomers = state.customers;
  let updatedBalance = null;
  if (paymentMode === 'udhaar' && customer) {
    updatedCustomers = state.customers.map((c) => {
      if (c.id !== customer.id) return c;
      updatedBalance = roundMoney(c.balance + total);
      return { ...c, balance: updatedBalance };
    });
  }

  const billEntry = {
    id: `bill_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'bill',
    dateKey: todayKey,
    timestamp: new Date().toISOString(),
    createdByRole: state.role === 'staff' ? 'staff' : 'owner',
    paymentMode,
    customerId: customer ? customer.id : null,
    customerName: customer ? customer.name : null,
    lines: state.draftBill.map((l) => ({ ...l })),
    total,
  };

  const reply =
    paymentMode === 'udhaar' && customer
      ? `Saved ${formatRupees(total)} rupees on ${customer.name}'s account. Balance is ${formatRupees(updatedBalance)} rupees.`
      : `Saved ${formatRupees(total)} rupees by ${paymentMode === 'upi' ? 'UPI' : 'Cash'}.`;

  return {
    nextState: {
      ...state,
      items: updatedItems,
      customers: updatedCustomers,
      draftBill: [],
      pendingAction: null,
      ledger: [billEntry, ...state.ledger],
      undoStack,
    },
    reply,
  };
}

/**
 * Executes a parsed intent against ShopTalk state and returns { nextState, reply, switchScreen? }.
 */
export function executeIntent(intent, state) {
  // Pending confirmation / disambiguation flows
  if (intent.type === 'LOW_CONFIDENCE_PENDING') {
    return {
      nextState: state,
      reply: "I didn't catch that. Please say it again.",
    };
  }

  if (intent.type === 'CANCEL_PENDING') {
    const wasUpiPending = state.pendingAction?.type === 'UPI_PAYMENT_PENDING';
    return {
      nextState: { ...state, pendingAction: null },
      reply: 'Cancelled. Draft kept.',
      ...(wasUpiPending ? { switchScreen: 'bill' } : {}),
    };
  }

  if (intent.type === 'CONFIRM_PENDING' && state.pendingAction) {
    const pending = state.pendingAction;

    if (pending.type === 'CONFIRM_UDHAAR') {
      const cust = state.customers.find((c) => c.id === pending.customerId);
      if (!cust) {
        return { nextState: { ...state, pendingAction: null }, reply: "I don't have that data." };
      }
      return finalizeBillSale(state, 'udhaar', cust);
    }

    if (pending.type === 'CONFIRM_PAYMENT') {
      const undoStack = pushUndo(state);
      let newBalance = 0;
      const updatedCustomers = state.customers.map((c) => {
        if (c.id !== pending.customerId) return c;
        newBalance = Math.max(0, roundMoney(c.balance - pending.amount));
        return { ...c, balance: newBalance };
      });
      const paymentEntry = {
        id: `pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: 'payment',
        dateKey: getTodayKey(),
        timestamp: new Date().toISOString(),
        customerId: pending.customerId,
        customerName: pending.customerName,
        amount: pending.amount,
      };
      return {
        nextState: {
          ...state,
          customers: updatedCustomers,
          pendingAction: null,
          ledger: [paymentEntry, ...state.ledger],
          undoStack,
        },
        reply: `Saved ${formatRupees(pending.amount)} rupees payment from ${pending.customerName}. Balance is ${formatRupees(newBalance)} rupees.`,
      };
    }

    if (pending.type === 'CONFIRM_LARGE_ORDER') {
      const undoStack = pushUndo(state);
      const nextDraft = applyLinesToDraft(state.draftBill, pending.resolvedLines);
      const nextState = {
        ...state,
        draftBill: nextDraft,
        pendingAction: null,
        undoStack,
      };
      if (Array.isArray(pending.remainingQueue) && pending.remainingQueue.length > 0) {
        return processBillingQueue(nextState, pending.remainingQueue);
      }
      const total = computeDraftTotal(nextDraft);
      return {
        nextState,
        reply: `Total ${formatRupees(total)} rupees. Say done to confirm.`,
        switchScreen: 'bill',
      };
    }

    if (pending.type === 'CONFIRM_SETUP_ITEM') {
      const undoStack = pushUndo(state);
      if (pending.itemId) {
        const updatedItems = state.items.map((it) =>
          it.id === pending.itemId ? { ...it, price: pending.price } : it
        );
        return {
          nextState: {
            ...state,
            items: updatedItems,
            pendingAction: null,
            undoStack,
          },
          reply: `${pending.itemName}, ${formatRupees(pending.price)} rupees. Saved.`,
        };
      }
      const newItem = {
        id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        name: pending.itemName,
        price: pending.price,
        unit: 'pc',
        stock: 20,
        aliases: [pending.rawAlias],
      };
      return {
        nextState: {
          ...state,
          items: [...state.items, newItem],
          pendingAction: null,
          undoStack,
        },
        reply: `${pending.itemName}, ${formatRupees(pending.price)} rupees. Saved.`,
      };
    }

    if (pending.type === 'CONFIRM_ALIAS') {
      const undoStack = pushUndo(state);
      return {
        nextState: {
          ...state,
          learnedAliases: {
            ...state.learnedAliases,
            [pending.aliasKey]: pending.itemId,
          },
          pendingAction: null,
          undoStack,
        },
        reply: `Remembered ${pending.aliasKey} as ${pending.itemName}. Saved.`,
      };
    }

    if (pending.type === 'CONFIRM_FUZZY_LINE') {
      const targetItem = state.items.find((it) => it.id === pending.itemId);
      if (!targetItem) {
        return { nextState: { ...state, pendingAction: null }, reply: "I didn't catch that. Please say it again." };
      }
      const nextState = {
        ...state,
        learnedAliases: {
          ...state.learnedAliases,
          [pending.aliasKey]: targetItem.id,
        },
        pendingAction: null,
      };
      return processBillingQueue(nextState, [
        { itemQuery: targetItem.name, qty: pending.qty, replaceQty: pending.replaceQty },
        ...(pending.remainingQueue || []),
      ]);
    }
  }

  if (intent.type === 'PICK_DISAMBIGUATION' && state.pendingAction) {
    const pending = state.pendingAction;
    if (pending.type === 'DISAMBIGUATE_ITEM') {
      const chosen = state.items.find((i) => i.id === intent.candidateId);
      if (!chosen) return { nextState: state, reply: "I didn't catch that. Please say it again." };
      const cleared = { ...state, pendingAction: null };
      return processBillingQueue(cleared, [
        { itemQuery: chosen.name, qty: pending.qty, replaceQty: false },
        ...(pending.remainingQueue || []),
      ]);
    }

    if (pending.type === 'DISAMBIGUATE_CUSTOMER') {
      const cust = state.customers.find((c) => c.id === intent.candidateId);
      if (!cust) return { nextState: state, reply: "I don't have that data." };
      const cleared = { ...state, pendingAction: null };
      if (pending.purpose === 'udhaar') {
        const total = computeDraftTotal(state.draftBill);
        return {
          nextState: {
            ...cleared,
            pendingAction: {
              type: 'CONFIRM_UDHAAR',
              customerId: cust.id,
              customerName: cust.name,
              amount: total,
            },
          },
          reply: `Put ${formatRupees(total)} rupees on ${cust.name}'s account? Say yes to confirm.`,
        };
      }
      if (pending.purpose === 'payment') {
        return {
          nextState: {
            ...cleared,
            pendingAction: {
              type: 'CONFIRM_PAYMENT',
              customerId: cust.id,
              customerName: cust.name,
              amount: pending.amount,
            },
          },
          reply: `Record ${formatRupees(pending.amount)} rupees payment from ${cust.name}? Say yes to confirm.`,
        };
      }
      if (pending.purpose === 'balance') {
        return {
          nextState: cleared,
          reply: `${cust.name}'s balance is ${formatRupees(cust.balance)} rupees.`,
        };
      }
      if (pending.purpose === 'reminder') {
        if (cust.balance <= 0) {
          return {
            nextState: cleared,
            reply: `${cust.name} has no pending balance (0 rupees).`,
          };
        }
        const msg = buildReminderMessage(cust, state.language);
        return {
          nextState: {
            ...cleared,
            lastReminder: {
              customerId: cust.id,
              customerName: cust.name,
              lang: state.language,
              message: msg,
            },
          },
          reply: `Reminder ready for ${cust.name} for ${formatRupees(cust.balance)} rupees.`,
          switchScreen: 'ledger',
        };
      }
    }
  }

  if (intent.type === 'RESOLVE_UNKNOWN_WITH_PRICE' && state.pendingAction?.type === 'UNKNOWN_ITEM_PRICE') {
    if (state.role !== 'owner') {
      return { nextState: { ...state, pendingAction: null }, reply: 'Please ask the owner' };
    }
    const pending = state.pendingAction;
    const undoStack = pushUndo(state);
    const newItem = {
      id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: pending.itemName,
      price: roundMoney(intent.price),
      unit: 'pc',
      stock: 20,
      aliases: [pending.rawAlias],
    };
    const nextState = {
      ...state,
      items: [...state.items, newItem],
      learnedAliases: {
        ...state.learnedAliases,
        [pending.rawAlias]: newItem.id,
      },
      pendingAction: null,
      undoStack,
    };
    return processBillingQueue(nextState, [
      { itemQuery: newItem.name, qty: pending.qty, replaceQty: false },
      ...(pending.remainingQueue || []),
    ]);
  }

  if (intent.type === 'RESOLVE_UNKNOWN_AS_ALIAS' && state.pendingAction?.type === 'UNKNOWN_ITEM_PRICE') {
    if (state.role !== 'owner') {
      return { nextState: { ...state, pendingAction: null }, reply: 'Please ask the owner' };
    }
    const pending = state.pendingAction;
    const targetMatch = matchItem(intent.targetQuery, state.items, state.learnedAliases);
    if (targetMatch.status !== 'exact' && targetMatch.status !== 'fuzzy') {
      return {
        nextState: state,
        reply: `Could not find ${intent.targetQuery}. Please say the price in rupees.`,
      };
    }
    const undoStack = pushUndo(state);
    const nextState = {
      ...state,
      learnedAliases: {
        ...state.learnedAliases,
        [pending.rawAlias]: targetMatch.item.id,
      },
      pendingAction: null,
      undoStack,
    };
    return processBillingQueue(nextState, [
      { itemQuery: targetMatch.item.name, qty: pending.qty, replaceQty: false },
      ...(pending.remainingQueue || []),
    ]);
  }

  if (intent.type === 'CONFIRM_UPI_PAYMENT') {
    if (state.pendingAction?.type !== 'UPI_PAYMENT_PENDING') {
      return {
        nextState: state,
        reply: 'No UPI payment is waiting.',
      };
    }
    if (state.draftBill.length === 0) {
      return {
        nextState: { ...state, pendingAction: null },
        reply: 'Draft bill is empty.',
        switchScreen: 'bill',
      };
    }
    const outcome = finalizeBillSale(state, 'upi');
    return {
      ...outcome,
      switchScreen: 'bill',
    };
  }

  if (intent.type === 'SELECT_PAYMENT_MODE') {
    if (state.draftBill.length === 0) {
      return {
        nextState: { ...state, pendingAction: null },
        reply: 'Draft bill is empty.',
      };
    }
    if (intent.mode === 'upi') {
      const total = computeDraftTotal(state.draftBill);
      return {
        nextState: {
          ...state,
          pendingAction: {
            type: 'UPI_PAYMENT_PENDING',
            total,
          },
        },
        reply: `UPI QR ready for ${formatRupees(total)} rupees. Waiting for payment.`,
        switchScreen: 'upi',
      };
    }
    return finalizeBillSale(state, intent.mode);
  }

  if (intent.type === 'UDHAAR_NEEDS_CUSTOMER') {
    if (state.role !== 'owner') {
      return { nextState: state, reply: 'Please ask the owner' };
    }
    return {
      nextState: {
        ...state,
        pendingAction: { type: 'UDHAAR_CUSTOMER_PROMPT' },
      },
      reply: 'Which customer account?',
    };
  }

  // Standard intents
  switch (intent.type) {
    case 'LOW_CONFIDENCE':
      return {
        nextState: state,
        reply: "I didn't catch that. Please say it again.",
      };

    case 'UNDO': {
      if (state.role !== 'owner') {
        return { nextState: state, reply: 'Please ask the owner' };
      }
      if (state.undoStack.length === 0) {
        return { nextState: state, reply: 'Nothing to undo.' };
      }
      const prev = state.undoStack[state.undoStack.length - 1];
      return {
        nextState: {
          ...state,
          ...prev,
          pendingAction: null,
          undoStack: state.undoStack.slice(0, -1),
        },
        reply: 'Undone. Last action reversed.',
      };
    }

    case 'SETUP_ITEM': {
      if (state.role !== 'owner') {
        return { nextState: state, reply: 'Please ask the owner' };
      }
      const matched = matchItem(intent.itemQuery, state.items, state.learnedAliases);
      const existing =
        matched.status === 'exact' || matched.status === 'fuzzy' ? matched.item : null;
      const itemName = existing ? existing.name : toTitleCase(intent.itemQuery);
      const price = roundMoney(intent.price);
      return {
        nextState: {
          ...state,
          pendingAction: {
            type: 'CONFIRM_SETUP_ITEM',
            itemId: existing ? existing.id : null,
            itemName,
            rawAlias: normalizeText(intent.itemQuery),
            price,
          },
        },
        reply: `Set ${itemName} price to ${formatRupees(price)} rupees? Say yes to confirm.`,
      };
    }

    case 'TEACH_ALIAS': {
      if (state.role !== 'owner') {
        return { nextState: state, reply: 'Please ask the owner' };
      }
      const target = matchItem(intent.targetQuery, state.items, state.learnedAliases);
      if (target.status !== 'exact' && target.status !== 'fuzzy') {
        return { nextState: state, reply: `Could not find item ${intent.targetQuery}.` };
      }
      const aliasKey = normalizeText(intent.aliasText);
      return {
        nextState: {
          ...state,
          pendingAction: {
            type: 'CONFIRM_ALIAS',
            aliasKey,
            itemId: target.item.id,
            itemName: target.item.name,
          },
        },
        reply: `Remember ${aliasKey} as ${target.item.name}? Say yes to confirm.`,
      };
    }

    case 'ADD_CUSTOMER': {
      if (state.role !== 'owner') {
        return { nextState: state, reply: 'Please ask the owner' };
      }
      const cleanName = toTitleCase(intent.name);
      const undoStack = pushUndo(state);
      const newCust = {
        id: `cust_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        name: cleanName,
        balance: 0,
        preferredLang: state.language || 'en',
        phone: '',
      };
      return {
        nextState: {
          ...state,
          customers: [...state.customers, newCust],
          undoStack,
        },
        reply: `Customer ${cleanName} added with 0 rupees balance. Saved.`,
      };
    }

    case 'BILL_ITEMS':
      return processBillingQueue(state, intent.lines);

    case 'REMOVE_ITEM': {
      if (state.draftBill.length === 0) {
        return { nextState: state, reply: 'Draft bill is empty.' };
      }
      const matched = matchItem(intent.itemQuery, state.items, state.learnedAliases);
      if (matched.status !== 'exact' && matched.status !== 'fuzzy') {
        return { nextState: state, reply: `Could not find ${intent.itemQuery} in bill.` };
      }
      const inDraft = state.draftBill.find((l) => l.itemId === matched.item.id);
      if (!inDraft) {
        return { nextState: state, reply: `${matched.item.name} is not in the bill.` };
      }
      const undoStack = pushUndo(state);
      const nextDraft = state.draftBill.filter((l) => l.itemId !== matched.item.id);
      const total = computeDraftTotal(nextDraft);
      return {
        nextState: { ...state, draftBill: nextDraft, undoStack },
        reply: `Removed ${matched.item.name}. Total ${formatRupees(total)} rupees.`,
      };
    }

    case 'SET_ITEM_QTY': {
      const matched = matchItem(intent.itemQuery, state.items, state.learnedAliases);
      if (matched.status === 'ambiguous') {
        return {
          nextState: {
            ...state,
            pendingAction: {
              type: 'DISAMBIGUATE_ITEM',
              candidates: matched.candidates,
              qty: intent.qty,
              remainingQueue: [],
            },
          },
          reply: `Did you mean ${matched.candidates.map((c) => c.name).join(' or ')}?`,
        };
      }
      if (matched.status !== 'exact' && matched.status !== 'fuzzy') {
        return { nextState: state, reply: `Could not find ${intent.itemQuery}.` };
      }
      return processBillingQueue(
        state,
        [{ itemQuery: matched.item.name, qty: intent.qty, replaceQty: true }]
      );
    }

    case 'ADD_MORE_ITEM': {
      return processBillingQueue(
        state,
        [{ itemQuery: intent.itemQuery, qty: intent.qty, replaceQty: false }]
      );
    }

    case 'DONE_BILL': {
      if (state.draftBill.length === 0) {
        return {
          nextState: state,
          reply: 'Draft bill is empty. Speak items first.',
        };
      }
      const total = computeDraftTotal(state.draftBill);
      return {
        nextState: {
          ...state,
          pendingAction: { type: 'PAYMENT_CHOICE', total },
        },
        reply: `Total ${formatRupees(total)} rupees. Cash, UPI, or udhaar?`,
        switchScreen: 'bill',
      };
    }

    case 'UDHAAR_REQUEST': {
      if (state.role !== 'owner') {
        return { nextState: state, reply: 'Please ask the owner' };
      }
      if (state.draftBill.length === 0) {
        return { nextState: state, reply: 'Draft bill is empty. Speak items first.' };
      }
      const custMatch = matchCustomer(intent.customerQuery, state.customers);
      if (custMatch.status === 'ambiguous') {
        return {
          nextState: {
            ...state,
            pendingAction: {
              type: 'DISAMBIGUATE_CUSTOMER',
              candidates: custMatch.candidates,
              firstName: custMatch.firstName,
              purpose: 'udhaar',
            },
          },
          reply: `Which ${custMatch.firstName}?`,
        };
      }
      if (custMatch.status === 'unknown') {
        return {
          nextState: state,
          reply: `No customer named ${intent.customerQuery} found. Say add customer ${intent.customerQuery} first.`,
        };
      }
      const total = computeDraftTotal(state.draftBill);
      return {
        nextState: {
          ...state,
          pendingAction: {
            type: 'CONFIRM_UDHAAR',
            customerId: custMatch.customer.id,
            customerName: custMatch.customer.name,
            amount: total,
          },
        },
        reply: `Put ${formatRupees(total)} rupees on ${custMatch.customer.name}'s account? Say yes to confirm.`,
      };
    }

    case 'PAYMENT_RECEIVED': {
      const custMatch = matchCustomer(intent.customerQuery, state.customers);
      if (custMatch.status === 'ambiguous') {
        return {
          nextState: {
            ...state,
            pendingAction: {
              type: 'DISAMBIGUATE_CUSTOMER',
              candidates: custMatch.candidates,
              firstName: custMatch.firstName,
              purpose: 'payment',
              amount: intent.amount,
            },
          },
          reply: `Which ${custMatch.firstName}?`,
        };
      }
      if (custMatch.status === 'unknown') {
        return {
          nextState: state,
          reply: `No customer named ${intent.customerQuery} in the ledger.`,
        };
      }
      return {
        nextState: {
          ...state,
          pendingAction: {
            type: 'CONFIRM_PAYMENT',
            customerId: custMatch.customer.id,
            customerName: custMatch.customer.name,
            amount: roundMoney(intent.amount),
          },
        },
        reply: `Record ${formatRupees(intent.amount)} rupees payment from ${custMatch.customer.name}? Say yes to confirm.`,
      };
    }

    case 'SEND_REMINDER': {
      if (state.role !== 'owner') {
        return { nextState: state, reply: 'Please ask the owner' };
      }
      const custMatch = matchCustomer(intent.customerQuery, state.customers);
      if (custMatch.status === 'ambiguous') {
        return {
          nextState: {
            ...state,
            pendingAction: {
              type: 'DISAMBIGUATE_CUSTOMER',
              candidates: custMatch.candidates,
              firstName: custMatch.firstName,
              purpose: 'reminder',
            },
          },
          reply: `Which ${custMatch.firstName}?`,
        };
      }
      if (custMatch.status === 'unknown') {
        return {
          nextState: state,
          reply: `No customer named ${intent.customerQuery} in the ledger.`,
        };
      }
      if (custMatch.customer.balance <= 0) {
        return {
          nextState: state,
          reply: `${custMatch.customer.name} has no pending balance (0 rupees).`,
        };
      }
      const msg = buildReminderMessage(custMatch.customer, state.language);
      return {
        nextState: {
          ...state,
          lastReminder: {
            customerId: custMatch.customer.id,
            customerName: custMatch.customer.name,
            lang: state.language,
            message: msg,
          },
        },
        reply: `Reminder ready for ${custMatch.customer.name} for ${formatRupees(custMatch.customer.balance)} rupees.`,
        switchScreen: 'ledger',
      };
    }

    case 'ASK_SHOP': {
      if (state.role !== 'owner') {
        return { nextState: state, reply: 'Please ask the owner' };
      }
      const result = answerShopQuestion(intent.question, state);
      if (result.status === 'ambiguous_customer') {
        return {
          nextState: {
            ...state,
            pendingAction: {
              type: 'DISAMBIGUATE_CUSTOMER',
              candidates: result.candidates,
              firstName: result.firstName,
              purpose: 'balance',
            },
          },
          reply: `Which ${result.firstName}?`,
        };
      }
      return {
        nextState: state,
        reply: result.reply,
      };
    }

    default:
      return {
        nextState: state,
        reply: "I didn't catch that. Please say it again.",
      };
  }
}
