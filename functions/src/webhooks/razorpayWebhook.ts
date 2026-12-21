import { onRequest } from 'firebase-functions/v2/https';
import * as logger from 'firebase-functions/logger';
import { db, fieldValue } from '../init';
import { RAZORPAY_WEBHOOK_SECRET } from '../config/secrets';
import { verifyWebhookSignature } from '../providers/razorpaySignatures';
import { BookingType, fulfillPayment } from '../money/fulfill';

/**
 * Razorpay Webhook endpoint.
 * - Verifies `x-razorpay-signature` against rawBody.
 * - Deduplicates deliveries via `webhookEvents/{eventId}`.
 * - Applies `payment.captured` / `payment.authorized` through the same idempotent `fulfillPayment`
 *   used by client verification, so whichever arrives first fulfills the payment once.
 * - Handles `payment.failed` without overwriting already-completed orders.
 * - Handles `refund.processed`.
 */
export const razorpayWebhook = onRequest(
  {
    maxInstances: 10,
    timeoutSeconds: 60,
    secrets: [RAZORPAY_WEBHOOK_SECRET]
  },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).send('Method Not Allowed');
      return;
    }

    const signature = req.header('x-razorpay-signature') || '';
    const rawBody = req.rawBody ? req.rawBody : Buffer.from(JSON.stringify(req.body || {}));
    const webhookSecret = RAZORPAY_WEBHOOK_SECRET.value().trim();

    if (!verifyWebhookSignature(rawBody, signature, webhookSecret)) {
      logger.warn('Invalid Razorpay webhook signature');
      res.status(400).send('Invalid signature');
      return;
    }

    let event: any;
    try {
      event = req.rawBody ? JSON.parse(req.rawBody.toString('utf8')) : req.body;
    } catch {
      res.status(400).send('Invalid JSON');
      return;
    }

    const eventType: string = event?.event || '';
    const paymentEntity = event?.payload?.payment?.entity;
    const refundEntity = event?.payload?.refund?.entity;

    if (!paymentEntity && !refundEntity) {
      res.status(200).send('Ignored');
      return;
    }

    // Razorpay retries deliveries; process each event once.
    const entityId = paymentEntity?.id || refundEntity?.id || 'unknown';
    const rawEventId = req.header('x-razorpay-event-id') || `${eventType}:${entityId}:${event?.created_at || ''}`;
    const eventRef = db.collection('webhookEvents').doc(rawEventId.replace(/\//g, '_'));

    try {
      await eventRef.create({
        event: eventType,
        entityId,
        receivedAt: fieldValue.serverTimestamp()
      });
    } catch {
      res.status(200).send('Already processed');
      return;
    }

    try {
      if ((eventType === 'payment.captured' || eventType === 'payment.authorized') && paymentEntity?.id) {
        const paymentId: string = paymentEntity.id;
        const orderId: string = paymentEntity.order_id || '';

        // Razorpay does not copy order notes onto the payment entity; read paymentOrders first.
        let orderData: Record<string, any> = {};
        if (orderId) {
          const orderSnap = await db.collection('paymentOrders').doc(orderId).get();
          if (orderSnap.exists) {
            orderData = orderSnap.data() || {};
          }
        }

        const notes: Record<string, any> = {
          ...(paymentEntity.notes || {}),
          ...(orderData['metadata'] || {})
        };

        const bookingType: BookingType =
          orderData['bookingType'] === 'subscription' || notes['bookingType'] === 'subscription'
            ? 'subscription'
            : 'appointment';

        const amountRupees =
          typeof orderData['amount'] === 'number'
            ? orderData['amount']
            : Math.round(Number(paymentEntity.amount || 0)) / 100;

        const userId = orderData['uid'] || (notes['uid'] !== 'guest' ? notes['uid'] : '') || '';

        const result = await fulfillPayment({
          orderId,
          paymentId,
          bookingType,
          userId,
          userType: notes['userType'] || 'patient',
          amount: amountRupees,
          planType: notes['planType'] || undefined,
          doctorId: notes['doctorId'] || undefined,
          appointmentDate: notes['date'] || undefined,
          appointmentTime: notes['time'] || undefined,
          source: 'webhook'
        });

        await eventRef.update({
          result: result.alreadyProcessed ? 'already-processed' : 'applied'
        });
      } else if (eventType === 'payment.failed' && paymentEntity?.order_id) {
        const orderId: string = paymentEntity.order_id;
        const orderRef = db.collection('paymentOrders').doc(orderId);
        const reason = paymentEntity.error_description || paymentEntity.error_code || 'Payment failed';

        await db.runTransaction(async (tx) => {
          const orderSnap = await tx.get(orderRef);
          const currentStatus = orderSnap.data()?.['status'];
          // Never overwrite an already-verified/completed order.
          if (currentStatus === 'verified') return;

          tx.set(
            orderRef,
            {
              status: 'failed',
              errorDescription: reason,
              razorpayPaymentId: paymentEntity.id || '',
              updatedAt: fieldValue.serverTimestamp()
            },
            { merge: true }
          );
        });

        await eventRef.update({ result: 'failure-recorded' });
      } else if (eventType === 'refund.processed' && refundEntity?.payment_id) {
        await db.collection('transactions').doc(refundEntity.payment_id).set(
          {
            refundStatus: 'processed',
            refundId: refundEntity.id,
            refundedAt: fieldValue.serverTimestamp()
          },
          { merge: true }
        );
        await eventRef.update({ result: 'refund-recorded' });
      } else {
        await eventRef.update({ result: 'ignored' });
      }

      res.status(200).json({ received: true });
    } catch (err) {
      logger.error('Webhook processing error', err);
      // Let Razorpay retry: forget this event so the retry is processed.
      await eventRef.delete().catch(() => undefined);
      res.status(500).send('Webhook error');
    }
  }
);
