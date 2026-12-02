import { HttpError } from './security.js';

/**
 * PG-agnostic payment adapter boundary.
 * To connect Toss Payments, PortOne, or Stripe later:
 * implement createCheckout, confirmPayment, verifyWebhook, cancelPayment
 * and route `env.BILLING_PROVIDER` to that adapter in getPaymentAdapter().
 *
 * @typedef {{
 *   provider: string,
 *   createCheckout: (opts: { orderId: string, sku: string, amount: number, currency: string, returnUrl: string|null, userId: string }) => Promise<Record<string, unknown>>,
 *   confirmPayment: (opts: { orderId: string, paymentKey: string, amount: number }) => Promise<{ paymentKey: string, amount: number }>,
 *   verifyWebhook: (opts: { headers: Headers, rawBody: string, provider: string }) => Promise<{ eventId: string, orderId?: string, eventType: string, paymentKey?: string, amount?: number }>,
 *   cancelPayment: (opts: { orderId: string, paymentKey: string, reason: string, amount?: number }) => Promise<Record<string, unknown>>
 * }} PaymentAdapter
 */

/** @type {PaymentAdapter} */
export const StubPaymentAdapter = Object.freeze({
  provider: 'none',
  async createCheckout(_opts) {
    throw new HttpError(503, 'billing_provider_not_configured');
  },
  async confirmPayment(_opts) {
    throw new HttpError(503, 'billing_provider_not_configured');
  },
  async verifyWebhook(_opts) {
    throw new HttpError(503, 'billing_provider_not_configured');
  },
  async cancelPayment(_opts) {
    throw new HttpError(503, 'billing_provider_not_configured');
  },
});

/** @param {{ BILLING_PROVIDER?: string }} env @returns {PaymentAdapter} */
export function getPaymentAdapter(env) {
  const name = String(env?.BILLING_PROVIDER || 'none').trim().toLowerCase();
  if (name === 'none' || !name) return StubPaymentAdapter;
  return StubPaymentAdapter;
}
