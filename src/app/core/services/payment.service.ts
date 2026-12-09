import { Injectable, inject } from '@angular/core';
import { Functions, httpsCallable } from '@angular/fire/functions';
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

  /**
   * 1. Creates a Razorpay order via Cloud Function.
   * 2. Opens Razorpay Checkout with server-generated order_id.
   * 3. Resolves with Razorpay payment result (for server-side signature verification).
   */
  async openRazorpay(options: OpenRazorpayOptions): Promise<RazorpayPaymentResult> {
    if (!Number.isFinite(options.amount) || options.amount <= 0) {
      throw new Error('Invalid payment amount. Please contact support.');
    }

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

    let order: CreateOrderResponse;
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

    return new Promise((resolve, reject) => {
      let settled = false;
      let paymentError: string | null = null;

      const safeResolve = (val: RazorpayPaymentResult) => {
        if (!settled) { settled = true; resolve(val); }
      };
      const safeReject = (err: Error) => {
        if (!settled) { settled = true; reject(err); }
      };

      const rzpOptions = {
        key: order.keyId,
        order_id: order.orderId,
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
          safeResolve(response);
        }
      };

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
   */
  async verifyAndRecordPayment(payload: VerifyPaymentPayload): Promise<{ verified: boolean; transactionId: string }> {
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
