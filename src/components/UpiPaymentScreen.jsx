import { QRCodeSVG } from 'qrcode.react';
import { DEFAULT_SHOP_NAME, DEMO_UPI_ID } from '../data/seedData.js';
import { formatRupees } from '../engine/askYourShop.js';
import { computeDraftTotal } from '../engine/shopReducer.js';
import { buildUpiPaymentLink } from '../utils/links.js';
import VoiceBar from './VoiceBar.jsx';

/**
 * Demo-only UPI payment QR screen.
 * No payment gateway, no backend, no real money: bill saves ONLY on
 * "Simulate customer payment" or speaking/typing "payment received".
 */
export default function UpiPaymentScreen({
  state,
  voice,
  recognisedText,
  replyText,
  localizedReply,
  geminiEnabled,
  onSimulatePayment,
  onCancel,
}) {
  const total = computeDraftTotal(state.draftBill);
  const shopName = state.profile?.shopName?.trim() || DEFAULT_SHOP_NAME;
  const upiLink = buildUpiPaymentLink(total, shopName, DEMO_UPI_ID);

  return (
    <div className="screen-content">
      <section className="upi-card" aria-label="Demo UPI Payment">
        <div className="upi-demo-banner" role="note">
          DEMO PAYMENT: simulated, no real money
        </div>

        <div className="upi-status-row">
          <span className="upi-status-pill" role="status">
            Waiting for payment
          </span>
          <span className="bill-role-tag">
            {state.role === 'owner' ? 'Owner' : 'Counter Staff'}
          </span>
        </div>

        <div className="upi-amount-block">
          <div className="upi-amount-label">Exact Bill Total</div>
          <div className="upi-amount-value">₹{formatRupees(total)}</div>
          <div className="upi-item-count">
            {state.draftBill.length} item{state.draftBill.length === 1 ? '' : 's'} · Pay to {shopName}
          </div>
        </div>

        <div className="upi-qr-frame" aria-label="UPI QR Code">
          <QRCodeSVG
            value={upiLink}
            size={208}
            level="M"
            marginSize={2}
            bgColor="#ffffff"
            fgColor="#103b14"
            title="Demo UPI QR code"
          />
        </div>

        <div className="upi-meta-box">
          <div className="upi-id-text">
            Demo UPI ID: <strong>{DEMO_UPI_ID}</strong>
          </div>
          <code className="upi-link-code" data-testid="upi-link">
            {upiLink}
          </code>
        </div>

        <div className="upi-actions">
          <button
            type="button"
            className="upi-simulate-btn"
            onClick={onSimulatePayment}
          >
            Simulate customer payment
          </button>
          <button
            type="button"
            className="cancel-choice-btn"
            onClick={onCancel}
          >
            Cancel
          </button>
        </div>

        <p className="upi-voice-hint">
          Or say/type <strong>&ldquo;payment received&rdquo;</strong> below.
        </p>
      </section>

      <VoiceBar
        language={state.language}
        voice={voice}
        recognisedText={recognisedText}
        replyText={replyText}
        localizedReply={localizedReply}
        geminiEnabled={geminiEnabled}
        onClearError={voice.clearSpeechError}
      />
    </div>
  );
}
