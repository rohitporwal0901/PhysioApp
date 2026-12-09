import * as crypto from 'crypto';

function hmacHex(secret: string, data: string | Buffer): string {
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}

/** Constant-time comparison of two hex strings. */
function safeEqualHex(expected: string, received: string | undefined): boolean {
  if (!received || typeof received !== 'string') {
    return false;
  }
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(received, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Checkout signature: HMAC_SHA256(order_id + "|" + payment_id, key_secret). */
export function signPayment(orderId: string, paymentId: string, keySecret: string): string {
  return hmacHex(keySecret, `${orderId}|${paymentId}`);
}

export function verifyPaymentSignature(
  orderId: string,
  paymentId: string,
  signature: string | undefined,
  keySecret: string
): boolean {
  if (!keySecret || !orderId || !paymentId) {
    return false;
  }
  return safeEqualHex(signPayment(orderId, paymentId, keySecret), signature);
}

/** Webhook signature: HMAC_SHA256(raw request body, webhook_secret). */
export function signWebhook(rawBody: string | Buffer, webhookSecret: string): string {
  return hmacHex(webhookSecret, rawBody);
}

export function verifyWebhookSignature(
  rawBody: string | Buffer,
  signature: string | undefined,
  webhookSecret: string
): boolean {
  if (!webhookSecret) {
    return false;
  }
  return safeEqualHex(signWebhook(rawBody, webhookSecret), signature);
}
