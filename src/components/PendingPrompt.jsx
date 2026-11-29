import { t } from '../data/translations.js';
import { formatRupees } from '../engine/askYourShop.js';

/**
 * Interactive confirmation and disambiguation prompt card.
 * Every button executes a real voice-equivalent choice and returns focus to the input box.
 */
export default function PendingPrompt({
  pendingAction,
  customers,
  language,
  onCommand,
  onPickCandidate,
  onSelectPayment,
  onOpenUpi,
  onSimulateUpiPayment,
}) {
  if (!pendingAction) return null;

  if (pendingAction.type === 'DISAMBIGUATE_ITEM') {
    return (
      <section className="prompt-card" aria-label="Choose item" data-lang={language}>
        <h3 className="prompt-title">{t('prompt.chooseItem')}</h3>
        <div className="prompt-btn-grid">
          {pendingAction.candidates.map((item) => (
            <button
              key={item.id}
              type="button"
              className="big-choice-btn"
              onClick={() => onPickCandidate(item.id)}
            >
              {item.name} — ₹{formatRupees(item.price)}/{item.unit}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="cancel-choice-btn"
          onClick={() => onCommand('no')}
        >
          {t('common.cancel')}
        </button>
      </section>
    );
  }

  if (pendingAction.type === 'DISAMBIGUATE_CUSTOMER') {
    return (
      <section className="prompt-card" aria-label="Choose customer" data-lang={language}>
        <h3 className="prompt-title">
          {t('prompt.whichCustomer', { name: pendingAction.firstName })}
        </h3>
        <div className="prompt-btn-grid">
          {pendingAction.candidates.map((cust) => (
            <button
              key={cust.id}
              type="button"
              className="big-choice-btn"
              onClick={() => onPickCandidate(cust.id)}
            >
              {cust.name} ({t('prompt.due', { amount: formatRupees(cust.balance) })})
            </button>
          ))}
        </div>
        <button
          type="button"
          className="cancel-choice-btn"
          onClick={() => onCommand('no')}
        >
          {t('common.cancel')}
        </button>
      </section>
    );
  }

  if (pendingAction.type === 'PAYMENT_CHOICE') {
    return (
      <section className="prompt-card" aria-label="Select payment mode" data-lang={language}>
        <h3 className="prompt-title">
          {t('payment.promptTitle', { total: formatRupees(pendingAction.total) })}
        </h3>
        <div className="prompt-btn-grid">
          <button
            type="button"
            className="big-choice-btn"
            onClick={() => onSelectPayment('cash')}
          >
            {t('payment.cash')}
          </button>
          <button
            type="button"
            className="big-choice-btn"
            onClick={() => onSelectPayment('upi')}
          >
            {t('payment.upi')}
          </button>
          <button
            type="button"
            className="big-choice-btn big-choice-warn"
            onClick={() => onCommand('udhaar')}
          >
            {t('payment.udhaar')}
          </button>
        </div>
        <button
          type="button"
          className="cancel-choice-btn"
          onClick={() => onCommand('no')}
        >
          {t('payment.backToDraft')}
        </button>
      </section>
    );
  }

  if (pendingAction.type === 'UDHAAR_CUSTOMER_PROMPT') {
    return (
      <section className="prompt-card" aria-label="Choose udhaar customer" data-lang={language}>
        <h3 className="prompt-title">{t('prompt.sayOrTapCustomer')}</h3>
        <div className="prompt-btn-grid">
          {customers.map((cust) => (
            <button
              key={cust.id}
              type="button"
              className="big-choice-btn"
              onClick={() => onCommand(cust.name)}
            >
              {cust.name} (₹{formatRupees(cust.balance)})
            </button>
          ))}
        </div>
        <button
          type="button"
          className="cancel-choice-btn"
          onClick={() => onCommand('no')}
        >
          {t('common.cancel')}
        </button>
      </section>
    );
  }

  if (pendingAction.type === 'UNKNOWN_ITEM_PRICE') {
    return (
      <section className="prompt-card" aria-label="Unknown item price" data-lang={language}>
        <h3 className="prompt-title">
          {t('prompt.unknownItem', { name: pendingAction.itemName })}
        </h3>
        <p className="prompt-subtext">{t('prompt.unknownItemHint')}</p>
        <button
          type="button"
          className="cancel-choice-btn"
          onClick={() => onCommand('no')}
        >
          {t('common.cancel')}
        </button>
      </section>
    );
  }

  if (pendingAction.type === 'UPI_PAYMENT_PENDING') {
    return (
      <section className="prompt-card" aria-label="Waiting for UPI payment" data-lang={language}>
        <h3 className="prompt-title">
          Waiting for payment — ₹{formatRupees(pendingAction.total)}
        </h3>
        <p className="prompt-subtext">DEMO PAYMENT: simulated, no real money</p>
        <div className="prompt-btn-grid">
          {onOpenUpi && (
            <button
              type="button"
              className="big-choice-btn big-choice-warn"
              onClick={onOpenUpi}
            >
              Show UPI QR
            </button>
          )}
          <button
            type="button"
            className="big-choice-btn"
            onClick={() =>
              onSimulateUpiPayment
                ? onSimulateUpiPayment()
                : onCommand('payment received')
            }
          >
            Simulate customer payment
          </button>
        </div>
        <button
          type="button"
          className="cancel-choice-btn"
          onClick={() => onCommand('no')}
        >
          {t('common.cancel')}
        </button>
      </section>
    );
  }

  // Yes / No confirmations (Udhaar, Payment, Large Order, Alias)
  return (
    <section className="prompt-card" aria-label="Confirmation required" data-lang={language}>
      <h3 className="prompt-title">{t('prompt.confirmTitle')}</h3>
      <div className="prompt-btn-grid">
        <button
          type="button"
          className="big-choice-btn"
          onClick={() => onCommand('yes')}
        >
          {t('prompt.yesConfirm')}
        </button>
        <button
          type="button"
          className="cancel-choice-btn"
          onClick={() => onCommand('no')}
        >
          {t('prompt.noCancel')}
        </button>
      </div>
    </section>
  );
}
