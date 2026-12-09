import { Timestamp, db, fieldValue } from '../init';

export type PlanType = 'monthly' | 'halfYearly' | 'yearly';
export type BookingType = 'appointment' | 'subscription';
export type UserType = 'doctor' | 'lab' | 'patient';

const PLAN_DURATIONS_MONTHS: Record<PlanType, number> = {
  monthly: 1,
  halfYearly: 6,
  yearly: 12
};

export function buildSlotLockId(doctorId: string, date: string, time: string): string {
  const safeTime = time.replace(/[^a-zA-Z0-9]/g, '_');
  return `${doctorId}_${date}_${safeTime}`;
}

export function calculateExpiryTimestamp(plan: PlanType, startDate = new Date()): Timestamp {
  const expiry = new Date(startDate);
  const months = PLAN_DURATIONS_MONTHS[plan] ?? 6;
  expiry.setMonth(expiry.getMonth() + months);
  return Timestamp.fromDate(expiry);
}

export interface FulfillPaymentInput {
  orderId: string;
  paymentId: string;
  signature?: string;
  bookingType: BookingType;
  userId?: string;
  userType?: UserType;
  userName?: string;
  amount: number;
  planType?: PlanType;
  appointmentId?: string;
  patientId?: string;
  patientName?: string;
  doctorId?: string;
  doctorName?: string;
  appointmentDate?: string;
  appointmentTime?: string;
  consultationType?: string;
  source: 'verify' | 'webhook';
}

/**
 * Shared idempotent payment fulfilment.
 * Both `verifyRazorpayPayment` and `razorpayWebhook` call this, so a payment is applied
 * exactly once whichever arrives first.
 */
export async function fulfillPayment(input: FulfillPaymentInput): Promise<{ alreadyProcessed: boolean }> {
  const txnRef = db.collection('transactions').doc(input.paymentId);
  const orderRef = input.orderId ? db.collection('paymentOrders').doc(input.orderId) : null;

  const alreadyProcessed = await db.runTransaction(async (tx) => {
    const existingTxn = await tx.get(txnRef);
    if (existingTxn.exists && existingTxn.data()?.['paymentStatus'] === 'success') {
      if (input.source === 'webhook' && !existingTxn.data()?.['webhookCapturedAt']) {
        tx.set(txnRef, { webhookCapturedAt: fieldValue.serverTimestamp() }, { merge: true });
      }
      if (orderRef) {
        tx.set(
          orderRef,
          {
            status: 'verified',
            razorpayPaymentId: input.paymentId,
            ...(input.source === 'webhook' ? { webhookCapturedAt: fieldValue.serverTimestamp() } : {})
          },
          { merge: true }
        );
      }
      return true;
    }

    const now = fieldValue.serverTimestamp();
    const txnPayload: Record<string, any> = {
      id: input.paymentId,
      txnId: input.paymentId,
      bookingType: input.bookingType,
      userId: input.userId || '',
      userType: input.userType || 'patient',
      userName: input.userName || '',
      amount: Number(input.amount),
      currency: 'INR',
      paymentStatus: 'success',
      paymentGateway: 'razorpay',
      verifiedOnServer: true,
      fulfilledBy: input.source,
      razorpayOrderId: input.orderId || '',
      razorpayPaymentId: input.paymentId,
      ...(input.signature ? { razorpaySignature: input.signature } : {}),
      ...(input.source === 'webhook' ? { webhookCapturedAt: now } : {}),
      createdAt: now
    };

    if (input.bookingType === 'subscription' && input.planType) {
      const expiryDate = calculateExpiryTimestamp(input.planType);
      txnPayload['planType'] = input.planType;
      txnPayload['expiryDate'] = expiryDate;

      if (input.userId) {
        tx.set(
          db.collection('users').doc(input.userId),
          {
            subscription: {
              plan: input.planType,
              startDate: now,
              expiryDate,
              status: 'active'
            }
          },
          { merge: true }
        );
      }
    }

    if (input.bookingType === 'appointment') {
      txnPayload['patientId'] = input.patientId || input.userId || '';
      txnPayload['patientName'] = input.patientName || input.userName || '';
      txnPayload['doctorId'] = input.doctorId || '';
      txnPayload['doctorName'] = input.doctorName || '';
      txnPayload['appointmentId'] = input.appointmentId || '';
      txnPayload['appointmentDate'] = input.appointmentDate || '';
      txnPayload['appointmentTime'] = input.appointmentTime || '';
      txnPayload['consultationType'] = input.consultationType || '';

      if (input.appointmentId) {
        tx.set(
          db.collection('appointments').doc(input.appointmentId),
          {
            paymentStatus: 'paid',
            razorpayOrderId: input.orderId || '',
            razorpayPaymentId: input.paymentId,
            paidAmount: Number(input.amount)
          },
          { merge: true }
        );
      }
    }

    tx.set(txnRef, txnPayload, { merge: true });

    if (orderRef) {
      tx.set(
        orderRef,
        {
          status: 'verified',
          razorpayPaymentId: input.paymentId,
          verifiedAt: now,
          fulfilledBy: input.source
        },
        { merge: true }
      );
    }

    return false;
  });

  return { alreadyProcessed };
}
