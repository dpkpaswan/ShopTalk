import { buildReminderMessage, LANGUAGE_BY_CODE } from '../data/dictionaries.js';
import { LOW_STOCK_THRESHOLD, OWNER_PHONE } from '../data/seedData.js';
import { t } from '../data/translations.js';
import { computeTodaySummary, formatRupees } from '../engine/askYourShop.js';
import {
  buildDailyReportMessage,
  buildSmsLink,
  buildWhatsAppLink,
  canSendReminder,
  sanitizePhoneNumber,
} from '../utils/links.js';

/**
 * Owner-only Ledger screen showing Daily Report + WhatsApp/SMS share links,
 * customer udhaar balances + app-language reminder links, transactions, stock, and reset.
 */
export default function LedgerScreen({
  state,
  onSendReminder,
  onResetDemo,
}) {
  const summary = computeTodaySummary(state.ledger);
  const aliasEntries = Object.entries(state.learnedAliases || {});
  const dailyReportMsg = buildDailyReportMessage(summary);
  const appLangCode = state.language || 'en';
  const appLangLabel = LANGUAGE_BY_CODE[appLangCode]?.label || 'English';

  // Keep simulated reminder preview synchronized with current app language
  const previewCustomer = state.lastReminder
    ? state.customers.find((c) => c.id === state.lastReminder.customerId)
    : null;
  const previewMessage = previewCustomer
    ? buildReminderMessage(previewCustomer, appLangCode)
    : state.lastReminder?.message || '';

  return (
    <div className="screen-content">
      {/* Daily Report Card (Owner-only) */}
      <section className="ledger-card" aria-label="Daily Report">
        <h2 className="section-heading">{t('ledger.dailyReport')}</h2>
        <div>
          <div className="split-label">{t('ledger.totalSales')}</div>
          <div className="sales-total-big">₹{formatRupees(summary.salesTotal)}</div>
        </div>

        <div className="split-grid">
          <div className="split-box">
            <span className="split-label">{t('ledger.totalBills')}</span>
            <strong className="split-val">{summary.billCount}</strong>
          </div>
          <div className="split-box">
            <span className="split-label">{t('ledger.ownerBills')}</span>
            <strong className="split-val">{summary.ownerBillCount}</strong>
          </div>
          <div className="split-box">
            <span className="split-label">{t('ledger.staffBills')}</span>
            <strong className="split-val">{summary.staffBillCount}</strong>
          </div>
        </div>

        <div className="split-grid">
          <div className="split-box">
            <span className="split-label">{t('payment.cash')}</span>
            <strong className="split-val">₹{formatRupees(summary.cashTotal)}</strong>
          </div>
          <div className="split-box">
            <span className="split-label">{t('payment.upi')}</span>
            <strong className="split-val">₹{formatRupees(summary.upiTotal)}</strong>
          </div>
          <div className="split-box split-box-warn">
            <span className="split-label">{t('payment.udhaar')}</span>
            <strong className="split-val">₹{formatRupees(summary.udhaarTotal)}</strong>
          </div>
        </div>

        {summary.paymentsCollected > 0 && (
          <p className="ledger-subnote">
            {t('ledger.paymentsCollected')} ₹{formatRupees(summary.paymentsCollected)}
          </p>
        )}

        <div className="link-btn-row">
          <a
            className="link-action-btn link-whatsapp-btn"
            href={buildWhatsAppLink(OWNER_PHONE, dailyReportMsg)}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('ledger.sendReportWhatsApp')}
          </a>
          <a
            className="link-action-btn link-sms-btn"
            href={buildSmsLink(OWNER_PHONE, dailyReportMsg)}
          >
            {t('ledger.sendReportSms')}
          </a>
        </div>
      </section>

      {/* Customer Dues & App-Language Reminder Links */}
      <section className="ledger-card" aria-label="Customer dues">
        <h2 className="section-heading">{t('ledger.customerDues')}</h2>
        <div className="customer-list">
          {state.customers.map((cust) => {
            const reminderText = buildReminderMessage(cust, appLangCode);
            const hasPhone = Boolean(sanitizePhoneNumber(cust.phone));
            const hasDue = canSendReminder(cust);

            return (
              <div key={cust.id} className="customer-row-block">
                <div className="customer-top-row">
                  <div className="customer-info">
                    <div className="customer-name">{cust.name}</div>
                    <div className="customer-meta">
                      {t('ledger.balance')}:{' '}
                      <strong>₹{formatRupees(cust.balance)}</strong>
                      {hasPhone ? ` · ${cust.phone}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="reminder-btn"
                    disabled={!hasDue}
                    onClick={() => onSendReminder(cust.id)}
                  >
                    {t('ledger.sendReminderTo', { name: cust.name })}
                  </button>
                </div>

                {hasPhone && (
                  <div className="link-btn-row">
                    {hasDue ? (
                      <>
                        <a
                          className="link-action-btn link-whatsapp-btn"
                          href={buildWhatsAppLink(cust.phone, reminderText)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {t('ledger.sendWhatsApp')}
                        </a>
                        <a
                          className="link-action-btn link-sms-btn"
                          href={buildSmsLink(cust.phone, reminderText)}
                        >
                          {t('ledger.sendSms')}
                        </a>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="link-action-btn link-btn-disabled"
                          disabled
                        >
                          {t('ledger.sendWhatsApp')}
                        </button>
                        <button
                          type="button"
                          className="link-action-btn link-btn-disabled"
                          disabled
                        >
                          {t('ledger.sendSms')}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {state.lastReminder && (
          <div className="simulated-reminder" role="status">
            <div className="reminder-header">
              {t('ledger.messagePreviewHeader', {
                name: state.lastReminder.customerName,
                lang: appLangLabel,
              })}
            </div>
            <p className="reminder-body">{previewMessage}</p>
          </div>
        )}
      </section>

      {/* Recent Ledger Transactions (Latest 10 of N shown) */}
      <section className="ledger-card" aria-label="Recent transactions">
        <h2 className="section-heading">
          {t('ledger.savedTransactions')} (
          {state.ledger.length > 0
            ? t('ledger.latestOf', {
                shown: Math.min(10, state.ledger.length),
                total: state.ledger.length,
              })
            : 0}
          )
        </h2>
        {state.ledger.length === 0 ? (
          <p className="empty-text">{t('ledger.noTransactions')}</p>
        ) : (
          <ul className="tx-list">
            {state.ledger.slice(0, 10).map((entry) => (
              <li key={entry.id} className="tx-item">
                {entry.kind === 'bill' ? (
                  <span>
                    {t('ledger.txBill')} (
                    {entry.createdByRole === 'staff' ? t('role.staff') : t('role.owner')}
                    ) ·{' '}
                    {entry.paymentMode === 'upi'
                      ? t('payment.upi')
                      : entry.paymentMode === 'udhaar'
                        ? t('payment.udhaar')
                        : t('payment.cash')}
                    {entry.customerName ? ` (${entry.customerName})` : ''} —{' '}
                    <strong>₹{formatRupees(entry.total)}</strong>
                  </span>
                ) : (
                  <span>
                    {t('ledger.txPayment')} · {entry.customerName} —{' '}
                    <strong>₹{formatRupees(entry.amount)}</strong>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Inventory & Stock */}
      <section className="ledger-card" aria-label="Inventory stock">
        <h2 className="section-heading">
          {t('ledger.stock', { count: state.items.length })}
        </h2>
        <div className="stock-grid">
          {state.items.map((item) => {
            const isLow = item.stock <= LOW_STOCK_THRESHOLD;
            return (
              <div
                key={item.id}
                className={`stock-chip ${isLow ? 'stock-chip-low' : ''}`}
              >
                <span className="stock-name">{item.name}</span>
                <span>
                  ₹{formatRupees(item.price)}/{item.unit} ·{' '}
                  <strong>
                    {formatRupees(item.stock)} {item.unit}
                  </strong>
                  {isLow ? ` ${t('ledger.low')}` : ''}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {aliasEntries.length > 0 && (
        <section className="ledger-card" aria-label="Remembered aliases">
          <h2 className="section-heading">{t('ledger.rememberedAliases')}</h2>
          <ul className="tx-list">
            {aliasEntries.map(([alias, itemId]) => {
              const target = state.items.find((it) => it.id === itemId);
              return (
                <li key={alias} className="tx-item">
                  &ldquo;{alias}&rdquo; → {target ? target.name : itemId}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <button type="button" className="reset-demo-btn" onClick={onResetDemo}>
        {t('ledger.resetSeed')}
      </button>
    </div>
  );
}
