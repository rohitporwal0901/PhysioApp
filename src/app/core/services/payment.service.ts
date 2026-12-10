import { Injectable, inject } from '@angular/core';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { Firestore, doc, getDoc, setDoc, updateDoc, serverTimestamp } from '@angular/fire/firestore';
import { PlanType, UserType, BookingType } from '../models/subscription.model';

declare var Razorpay: any;

export interface RazorpayPaymentResult {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface OpenRazorpayOptions {
  amount: number; // in INR (server converts to paise)
  currency?: string;
  name: string;
  description: string;
  bookingType: BookingType;
  metadata?: {
    doctorId?: string;
    date?: string;
    time?: string;
    planType?: PlanType;
    userType?: UserType;
  };
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
}

export interface VerifyPaymentPayload {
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
}

interface CreateOrderResponse {
  orderId: string;
  amountInPaise: number;
  currency: string;
  keyId: string;
}

@Injectable({
  providedIn: 'root'
})
export class PaymentService {
  private functions = inject(Functions);
  private firestore = inject(Firestore);

  private readonly defaultDebugRazorpayKey = 'rzp_test_U9sEXPrHb13c2T';

  /**
   * Reads `app_secrets/gemini` from Firestore to check whether `debugmode` is enabled.
   * When `debugmode === true`, payments run directly on the client without Cloud Functions.
   */
  private async getDebugConfig(): Promise<{ debugmode: boolean; razorpayKey?: string }> {
    try {
      const snap = await getDoc(doc(this.firestore, 'app_secrets', 'gemini'));
      if (snap.exists()) {
        const data = snap.data() as Record<string, any>;
        return {
          debugmode: data['debugmode'] === true,
          razorpayKey: typeof data['razorpayKey'] === 'string' && data['razorpayKey'].trim()
            ? data['razorpayKey'].trim()
            : undefined
        };
      }
    } catch (err) {
      console.warn('Could not read app_secrets/gemini debugmode flag, falling back to Cloud Functions:', err);
    }
    return { debugmode: false };
  }

  /**
   * 1. Checks `app_secrets/gemini.debugmode` in Firestore.
   *    - If `true`: opens Razorpay Checkout directly without calling Cloud Functions.
   *    - Otherwise: creates a Razorpay order via Cloud Function and opens Checkout with `order_id`.
   * 2. Resolves with Razorpay payment result.
   */
  async openRazorpay(options: OpenRazorpayOptions): Promise<RazorpayPaymentResult> {
    if (!Number.isFinite(options.amount) || options.amount <= 0) {
      throw new Error('Invalid payment amount. Please contact support.');
    }

    const debugConfig = await this.getDebugConfig();
    let order: CreateOrderResponse;

        if(debugConfig.debugmode) {
          order = {
            orderId: '',
            amountInPaise: Math.round(options.amount * 100),
            currency: options.currency ?? 'INR',
      keyId: debugConfig.razorpayKey || this.defaultDebugRazorpayKey
    };
  } else {
  const createOrderFn = httpsCallable<
    {
      amount: number;
      currency?: string;
      bookingType: BookingType;
      description: string;
      metadata?: OpenRazorpayOptions['metadata'];
    },
    CreateOrderResponse
  >(this.functions, 'createRazorpayOrder');

  try {
    const result = await createOrderFn({
      amount: options.amount,
      currency: options.currency ?? 'INR',
      bookingType: options.bookingType,
      description: options.description,
      metadata: options.metadata
    });
    order = result.data;
  } catch (err: any) {
    throw new Error(err?.message || 'Could not initialize payment order. Please try again.');
  }
}

return new Promise((resolve, reject) => {
  let settled = false;
  let paymentError: string | null = null;

  const safeResolve = (val: RazorpayPaymentResult) => {
    if (!settled) { settled = true; resolve(val); }
  };
  const safeReject = (err: Error) => {
    if (!settled) { settled = true; reject(err); }
  };

    const rzpOptions: Record<string, any> = {
      key: order.keyId,
      amount: order.amountInPaise,
      currency: order.currency,
      name: options.name || 'HospitalAthome',
        description: options.description,
          image: 'https://ui-avatars.com/api/?name=HospitalAthome&background=0d8abc&color=fff&bold=true',
            prefill: {
    name: options.prefill?.name ?? '',
      email: options.prefill?.email ?? '',
        contact: options.prefill?.contact ?? ''
  },
  theme: {
    color: '#0d8abc'
  },
  modal: {
    ondismiss: () => {
      if (paymentError) {
        safeReject(new Error(paymentError));
      } else {
        safeReject(new Error('Payment cancelled. Please try again.'));
      }
    }
  },
  handler: (response: RazorpayPaymentResult) => {
    safeResolve({
      razorpay_order_id: response.razorpay_order_id || `order_debug_${Date.now()}`,
      razorpay_payment_id: response.razorpay_payment_id || `pay_debug_${Date.now()}`,
      razorpay_signature: response.razorpay_signature || `sig_debug_${Date.now()}`
    });
  }
};

if (order.orderId) {
  rzpOptions['order_id'] = order.orderId;
}

try {
  const rzp = new Razorpay(rzpOptions);
  rzp.on('payment.failed', (response: any) => {
    paymentError = response.error?.description ?? 'Payment failed. Please try again.';
  });
  rzp.open();
} catch (err: any) {
  safeReject(new Error('Could not open payment window: ' + err.message));
}
    });
  }

  /**
   * Verifies Razorpay HMAC signature via Cloud Function and records the transaction in Firestore.
   * When `app_secrets/gemini.debugmode === true`, records the transaction directly in Firestore without Cloud Functions.
   */
  async verifyAndRecordPayment(payload: VerifyPaymentPayload): Promise < { verified: boolean; transactionId: string } > {
  const debugConfig = await this.getDebugConfig();

  if(debugConfig.debugmode) {
  const txnId = payload.razorpay_payment_id || `pay_debug_${Date.now()}`;
  const txnData: Record<string, any> = {
    id: txnId,
    txnId,
    bookingType: payload.bookingType,
    userId: payload.userId || '',
    userType: payload.userType || 'patient',
    userName: payload.userName || '',
    amount: Number(payload.amount),
    currency: 'INR',
    paymentStatus: 'success',
    paymentGateway: 'razorpay',
    verifiedOnServer: false,
    debugMode: true,
    razorpayOrderId: payload.razorpay_order_id || '',
    razorpayPaymentId: txnId,
    razorpaySignature: payload.razorpay_signature || '',
    createdAt: serverTimestamp()
  };

  if (payload.planType) txnData['planType'] = payload.planType;
  if (payload.appointmentId) txnData['appointmentId'] = payload.appointmentId;
  if (payload.patientId) txnData['patientId'] = payload.patientId;
  if (payload.patientName) txnData['patientName'] = payload.patientName;
  if (payload.doctorId) txnData['doctorId'] = payload.doctorId;
  if (payload.doctorName) txnData['doctorName'] = payload.doctorName;
  if (payload.appointmentDate) txnData['appointmentDate'] = payload.appointmentDate;
  if (payload.appointmentTime) txnData['appointmentTime'] = payload.appointmentTime;
  if (payload.consultationType) txnData['consultationType'] = payload.consultationType;

  await setDoc(doc(this.firestore, 'transactions', txnId), txnData, { merge: true });

  if (payload.bookingType === 'appointment' && payload.appointmentId) {
    await updateDoc(doc(this.firestore, 'appointments', payload.appointmentId), {
      paymentStatus: 'paid',
      paymentId: txnId
    });
  }

  return { verified: true, transactionId: txnId };
}

const verifyFn = httpsCallable<VerifyPaymentPayload, { verified: boolean; transactionId: string }>(
  this.functions,
  'verifyRazorpayPayment'
);
const result = await verifyFn(payload);
return result.data;
  }

calculateExpiryDate(plan: PlanType, startDate: Date = new Date()): Date {
  const date = new Date(startDate);
  if (plan === 'monthly') date.setMonth(date.getMonth() + 1);
  else if (plan === 'halfYearly') date.setMonth(date.getMonth() + 6);
  else if (plan === 'yearly') date.setFullYear(date.getFullYear() + 1);
  return date;
}
}
