import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { db, fieldValue } from '../init';
import { RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, getRazorpayClient } from '../config/secrets';
import { verifyPaymentSignature } from '../providers/razorpaySignatures';
import {
  BookingType,
  PlanType,
  UserType,
  buildSlotLockId,
  fulfillPayment
} from '../money/fulfill';

/**
 * Creates a Razorpay Order on the server and records a pending paymentOrder in Firestore.
 * For appointments, validates doctor availability and slot lock before order creation.
 */
export const createRazorpayOrder = onCall(
  { secrets: [RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET] },
  async (request) => {
    const data = request.data as {
      amount: number;
      currency?: string;
      bookingType: BookingType;
      description?: string;
      metadata?: {
        doctorId?: string;
        date?: string;
        time?: string;
        planType?: PlanType;
        userType?: UserType;
      };
    };

    const amount = Number(data?.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new HttpsError('invalid-argument', 'Payment amount must be greater than zero.');
    }

    const currency = data?.currency || 'INR';
    const bookingType: BookingType = data?.bookingType === 'subscription' ? 'subscription' : 'appointment';

    // Pre-check doctor & slot availability for appointment orders
    if (bookingType === 'appointment' && data.metadata?.doctorId && data.metadata?.date && data.metadata?.time) {
      const { doctorId, date, time } = data.metadata;
      const doctorSnap = await db.collection('users').doc(doctorId).get();
      if (!doctorSnap.exists) {
        throw new HttpsError('not-found', 'Selected doctor not found.');
      }
      const doctorData = doctorSnap.data() || {};
      if (doctorData['active'] === false || doctorData['available'] === false) {
        throw new HttpsError('failed-precondition', 'Selected doctor is currently unavailable.');
      }

      const lockId = buildSlotLockId(doctorId, date, time);
      const lockSnap = await db.collection('slotLocks').doc(lockId).get();
      if (lockSnap.exists) {
        const lockStatus = lockSnap.data()?.['status'];
        if (lockStatus === 'pending' || lockStatus === 'confirmed') {
          throw new HttpsError('already-exists', 'This time slot is already taken. Please choose another.');
        }
      }
    }

    const razorpay = getRazorpayClient();
    const amountInPaise = Math.round(amount * 100);
    const receipt = `hh_${bookingType}_${Date.now()}`.slice(0, 40);

    const order = await razorpay.orders.create({
      amount: amountInPaise,
      currency,
      receipt,
      notes: {
        bookingType,
        uid: request.auth?.uid || 'guest',
        doctorId: data.metadata?.doctorId || '',
        date: data.metadata?.date || '',
        time: data.metadata?.time || '',
        planType: data.metadata?.planType || '',
        userType: data.metadata?.userType || ''
      }
    });

    await db.collection('paymentOrders').doc(order.id).set({
      orderId: order.id,
      uid: request.auth?.uid || null,
      bookingType,
      amount,
      amountInPaise,
      currency,
      status: 'created',
      metadata: data.metadata || {},
      createdAt: fieldValue.serverTimestamp()
    });

    return {
      orderId: order.id,
      amountInPaise,
      currency,
      keyId: RAZORPAY_KEY_ID.value().trim()
    };
  }
);

/**
 * Verifies Razorpay signature on the server and fulfills the payment idempotently.
 */
export const verifyRazorpayPayment = onCall(
  { secrets: [RAZORPAY_KEY_SECRET] },
  async (request) => {
    const data = request.data as {
      razorpay_order_id: string;
      razorpay_payment_id: string;
      razorpay_signature: string;
      bookingType: BookingType;
      userId: string;
      userType: UserType;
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
    };

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = data;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      throw new HttpsError('invalid-argument', 'Missing Razorpay payment verification fields.');
    }

    const secret = RAZORPAY_KEY_SECRET.value().trim();
    const isValid = verifyPaymentSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature, secret);
    if (!isValid) {
      await db.collection('paymentOrders').doc(razorpay_order_id).set(
        { status: 'signature_failed', updatedAt: fieldValue.serverTimestamp() },
        { merge: true }
      );
      throw new HttpsError('permission-denied', 'Invalid Razorpay payment signature.');
    }

    const result = await fulfillPayment({
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
      bookingType: data.bookingType,
      userId: data.userId,
      userType: data.userType,
      userName: data.userName,
      amount: Number(data.amount),
      planType: data.planType,
      appointmentId: data.appointmentId,
      patientId: data.patientId,
      patientName: data.patientName,
      doctorId: data.doctorId,
      doctorName: data.doctorName,
      appointmentDate: data.appointmentDate,
      appointmentTime: data.appointmentTime,
      consultationType: data.consultationType,
      source: 'verify'
    });

    return {
      verified: true,
      alreadyProcessed: result.alreadyProcessed,
      transactionId: razorpay_payment_id
    };
  }
);
