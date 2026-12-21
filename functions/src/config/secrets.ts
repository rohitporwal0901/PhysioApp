import Razorpay from 'razorpay';
import { HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';

// Configure via: firebase functions:secrets:set RAZORPAY_KEY_ID RAZORPAY_KEY_SECRET RAZORPAY_WEBHOOK_SECRET
export const RAZORPAY_KEY_ID = defineSecret('RAZORPAY_KEY_ID');
export const RAZORPAY_KEY_SECRET = defineSecret('RAZORPAY_KEY_SECRET');
export const RAZORPAY_WEBHOOK_SECRET = defineSecret('RAZORPAY_WEBHOOK_SECRET');

export function getRazorpayClient(): Razorpay {
  const keyId = RAZORPAY_KEY_ID.value().trim();
  const keySecret = RAZORPAY_KEY_SECRET.value().trim();
  if (!keyId || !keySecret) {
    throw new HttpsError('failed-precondition', 'Razorpay credentials are not configured on the server.');
  }
  return new Razorpay({ key_id: keyId, key_secret: keySecret });
}
