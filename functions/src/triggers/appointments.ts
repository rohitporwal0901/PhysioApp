import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import { db, fieldValue } from '../init';
import { RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, getRazorpayClient } from '../config/secrets';
import { buildSlotLockId } from '../money/fulfill';

/**
 * When an appointment is cancelled after being paid, automatically initiate a Razorpay refund
 * and keep slotLocks synced.
 */
export const onAppointmentStatusChanged = onDocumentUpdated(
  {
    document: 'appointments/{appointmentId}',
    secrets: [RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET]
  },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;

    const appointmentId = event.params.appointmentId;

    // Keep slotLocks synced when appointment status changes
    if (before['status'] !== after['status'] && after['doctorId'] && after['date'] && after['time']) {
      const lockId = buildSlotLockId(after['doctorId'], after['date'], after['time']);
      await db.collection('slotLocks').doc(lockId).set(
        {
          appointmentId,
          doctorId: after['doctorId'],
          date: after['date'],
          time: after['time'],
          status: after['status'],
          updatedAt: fieldValue.serverTimestamp()
        },
        { merge: true }
      );
    }

    // Auto-refund if a paid appointment transitions to cancelled
    const transitionedToCancelled = before['status'] !== 'cancelled' && after['status'] === 'cancelled';
    const isPaid = after['paymentStatus'] === 'paid' && !!after['razorpayPaymentId'];
    const notAlreadyRefunded = !after['refundStatus'];

    if (transitionedToCancelled && isPaid && notAlreadyRefunded) {
      const paymentId = after['razorpayPaymentId'];
      try {
        const razorpay = getRazorpayClient();
        const refund = await razorpay.payments.refund(paymentId, {
          notes: {
            appointmentId,
            reason: after['cancellationReason'] || 'Appointment cancelled'
          }
        });

        await event.data?.after.ref.set(
          {
            refundStatus: 'processed',
            refundId: refund.id,
            refundedAt: fieldValue.serverTimestamp()
          },
          { merge: true }
        );

        await db.collection('transactions').doc(paymentId).set(
          {
            refundStatus: 'processed',
            refundId: refund.id,
            refundedAt: fieldValue.serverTimestamp()
          },
          { merge: true }
        );
      } catch (err: any) {
        logger.error(`Auto-refund failed for appointment ${appointmentId}`, err);
        await event.data?.after.ref.set(
          {
            refundStatus: 'failed',
            refundError: err?.message || 'Refund failed'
          },
          { merge: true }
        );
      }
    }
  }
);

/**
 * Reconcile appointment paymentStatus when a transaction is created.
 */
export const onTransactionCreated = onDocumentCreated('transactions/{txnId}', async (event) => {
  const txn = event.data?.data();
  if (!txn) return;

  if (txn['bookingType'] === 'appointment' && txn['paymentStatus'] === 'success' && txn['appointmentId']) {
    const appointmentRef = db.collection('appointments').doc(txn['appointmentId']);
    const snap = await appointmentRef.get();
    if (snap.exists && snap.data()?.['paymentStatus'] !== 'paid') {
      await appointmentRef.set(
        {
          paymentStatus: 'paid',
          transactionId: event.params.txnId,
          razorpayPaymentId: txn['razorpayPaymentId'] || event.params.txnId,
          razorpayOrderId: txn['razorpayOrderId'] || null
        },
        { merge: true }
      );
    }
  }
});
