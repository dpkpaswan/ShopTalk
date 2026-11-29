import { t } from '../data/translations.js';
import { formatRupees } from '../engine/askYourShop.js';
import { computeDraftTotal } from '../engine/shopReducer.js';
import PendingPrompt from './PendingPrompt.jsx';
import VoiceBar, { MicButton } from './VoiceBar.jsx';

/**
 * Live Draft Bill screen showing items, quantities, rates, line totals, grand total,
 * and always-focused Wispr Flow input for voice corrections and confirmation.
 */
export default function BillScreen({
  state,
  voice,
  recognisedText,
  replyText,
  localizedReply,
  geminiEnabled,
  onCommand,
  onPickCandidate,
  onSelectPayment,
  onOpenUpi,
  onSimulateUpiPayment,
}) {
  const grandTotal = computeDraftTotal(state.draftBill);
  const isEmpty = state.draftBill.length === 0;

  return (
    <div className="screen-content">
      <VoiceBar
        language={state.language}
        voice={voice}
        recognisedText={recognisedText}
        replyText={replyText}
        localizedReply={localizedReply}
        geminiEnabled={geminiEnabled}
        onClearError={voice.clearSpeechError}
        hideMicBelow={isEmpty}
      />

      <PendingPrompt
        pendingAction={state.pendingAction}
        customers={state.customers}
        language={state.language}
        onCommand={onCommand}
        onPickCandidate={onPickCandidate}
        onSelectPayment={onSelectPayment}
        onOpenUpi={onOpenUpi}
        onSimulateUpiPayment={onSimulateUpiPayment}
      />

      <section className="bill-card" aria-label="Live draft bill">
        <div className="bill-card-header">
          <h2 className="section-heading">{t('bill.heading')}</h2>
          <span className="bill-role-tag">
            {state.role === 'owner' ? t('role.owner') : t('role.staff')}
          </span>
        </div>

        {isEmpty ? (
          <div className="bill-empty-state">
            <p className="empty-text">{t('bill.empty')}</p>
            <div className="bill-examples-block">
              <div className="bill-examples-title">{t('bill.trySaying')}</div>
              <ul className="bill-examples-list">
                <li className="bill-example-chip">2 kg rice, 1 surf excel, 3 Parle-G</li>
                <li className="bill-example-chip">{"Put on Deepak's account"}</li>
              </ul>
            </div>
            <div className="voice-mic-row">
              <MicButton voice={voice} />
            </div>
          </div>
        ) : (
          <>
            <div className="bill-table" role="table" aria-label="Bill line items">
              <div className="bill-row bill-head" role="row">
                <span role="columnheader">{t('bill.colItem')}</span>
                <span role="columnheader">{t('bill.colQty')}</span>
                <span role="columnheader">{t('bill.colRate')}</span>
                <span role="columnheader">{t('bill.colTotal')}</span>
                <span role="columnheader" aria-label="Remove" />
              </div>

              {state.draftBill.map((line) => (
                <div key={line.itemId} className="bill-row" role="row">
                  <span className="bill-item-name" role="cell">
                    {line.name}
                  </span>
                  <span className="bill-qty-cell" role="cell">
                    <button
                      type="button"
                      className="qty-step-btn"
                      aria-label={`Decrease ${line.name}`}
                      onClick={() =>
                        line.qty > 1
                          ? onCommand(`make ${line.name} ${line.qty - 1}`)
                          : onCommand(`remove ${line.name}`)
                      }
                    >
                      -
                    </button>
                    <span>
                      {formatRupees(line.qty)} {line.unit}
                    </span>
                    <button
                      type="button"
                      className="qty-step-btn"
                      aria-label={`Increase ${line.name}`}
                      onClick={() => onCommand(`add 1 more ${line.name}`)}
                    >
                      +
                    </button>
                  </span>
                  <span role="cell">₹{formatRupees(line.price)}</span>
                  <span className="bill-line-total" role="cell">
                    ₹{formatRupees(line.lineTotal)}
                  </span>
                  <span role="cell">
                    <button
                      type="button"
                      className="remove-line-btn"
                      aria-label={`Remove ${line.name}`}
                      onClick={() => onCommand(`remove ${line.name}`)}
                    >
                      ×
                    </button>
                  </span>
                </div>
              ))}
            </div>

            <div className="grand-total-bar">
              <span>{t('bill.grandTotal')}</span>
              <span className="grand-total-value">₹{formatRupees(grandTotal)}</span>
            </div>

            {!state.pendingAction && (
              <div className="bill-footer-actions">
                <button
                  type="button"
                  className="done-bill-btn"
                  onClick={() => onCommand('done')}
                >
                  {t('bill.doneSave')}
                </button>
                <button
                  type="button"
                  className="undo-btn"
                  onClick={() => onCommand('undo')}
                >
                  {t('bill.undo')}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
