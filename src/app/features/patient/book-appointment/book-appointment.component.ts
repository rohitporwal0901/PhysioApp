import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { MockApiService } from '../../../core/services/mock-api.service';
import { BookingService, getLocalDateString } from '../../../core/services/booking.service';
import { AuthService } from '../../../core/services/auth.service';
import { PaymentService } from '../../../core/services/payment.service';
import { Observable, map } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'app-book-appointment',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, LucideAngularModule],
  templateUrl: './book-appointment.component.html',
  styleUrl: './book-appointment.component.scss'
})
export class BookAppointmentComponent implements OnInit {
  private api = inject(MockApiService);
  private bookingService = inject(BookingService);
  private authService = inject(AuthService);
  private paymentService = inject(PaymentService);
  private router = inject(Router);
  private toast = inject(ToastService);

  doctors$: Observable<any[]> | null = null;

  private doctorImages = [
    'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1537368910025-700350fe46c7?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1559839734-2b71f1536783?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1594824476967-48c8b964273f?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1622253692010-333f2da6031d?q=80&w=400&auto=format&fit=crop'
  ];

  // Booking State
  currentStep = 1;
  selectedDoctor: any = null;
  selectedDate: string = getLocalDateString();
  private prevDate: string = this.selectedDate;
  selectedTimeSlot: string | null = null;
  bookedSlots: string[] = [];
  bookingError = '';
  isProcessing = false;
  isPaymentProcessing = false;
  isPaymentSuccess = false;
  patientNotes = '';

  // All available slots (Standardized with DoctorProfile)
  availableTimeSlots = [
    '09:00 AM', '09:45 AM', '10:30 AM', '11:15 AM',
    '12:00 PM', '02:00 PM', '02:45 PM', '03:30 PM',
    '04:15 PM', '05:00 PM'
  ];

  selectedConsultationType = '';

  ngOnInit() {
    if (!this.authService.isLoggedIn || this.authService.userRole !== 'patient') {
      this.router.navigate(['/login']);
      return;
    }
    this.doctors$ = this.api.getDoctors().pipe(
      map(docs => docs.filter(doc => doc.active))
    );
  }

  getDoctorImage(doc: any, index?: number): string {
    if (doc?.image && !doc.image.includes('ui-avatars.com')) {
      return doc.image;
    }
    if (typeof index === 'number') {
      return this.doctorImages[index % this.doctorImages.length];
    }
    const seed = (doc?.fullName || doc?.name || '').length;
    return this.doctorImages[seed % this.doctorImages.length];
  }

  onDoctorImgError(event: Event, doc: any, index?: number) {
    const img = event.target as HTMLImageElement;
    const fallbackIdx = typeof index === 'number' ? index : (doc?.fullName || doc?.name || '').length;
    const fallback = this.doctorImages[fallbackIdx % this.doctorImages.length];
    if (img && img.src !== fallback) {
      img.src = fallback;
    }
  }

  getConsultationFee(doc: any): number {
    const fee = parseFloat(doc?.consultationFee ?? '0');
    return isNaN(fee) ? 0 : fee;
  }

  get patientName(): string {
    return this.authService.currentUser?.fullName || '';
  }

  /** Consultation fee from selected doctor profile (fallback: 0) */
  get appointmentFee(): number {
    if (!this.selectedDoctor) return 0;
    const fee = parseFloat(this.selectedDoctor.consultationFee ?? '0');
    return isNaN(fee) ? 0 : fee;
  }

  selectDoctor(doc: any) {
    if (doc.available === false) return;
    this.selectedDoctor = doc;
    this.setDefaultConsultationType();
    this.currentStep = 2;
    this.refreshBookedSlots();
  }

  onDateChange() {
    // Prevent clearing: if value is emptied (Clear button clicked), restore on next tick
    if (!this.selectedDate) {
      setTimeout(() => { this.selectedDate = this.prevDate; }, 10);
      return;
    }
    this.prevDate = this.selectedDate;
    this.refreshBookedSlots();
    if (this.selectedTimeSlot && this.bookedSlots.includes(this.selectedTimeSlot)) {
      this.selectedTimeSlot = null;
    }
  }

  async refreshBookedSlots() {
    if (this.selectedDoctor && this.selectedDate) {
      this.bookedSlots = await this.bookingService.getBookedSlots(this.selectedDoctor.id, this.selectedDate);
    }
  }

  isSlotBooked(slot: string): boolean {
    return this.bookedSlots.includes(slot) || this.isSlotInPast(slot);
  }

  isSlotInPast(slot: string): boolean {
    if (this.selectedDate !== this.minDate) return false;

    const now = new Date();
    const [time, period] = slot.split(' ');
    let [hours, minutes] = time.split(':').map(Number);

    if (period === 'PM' && hours < 12) hours += 12;
    if (period === 'AM' && hours === 12) hours = 0;

    const slotTime = new Date();
    slotTime.setHours(hours, minutes, 0, 0);

    return slotTime < now;
  }

  selectTimeSlot(slot: string) {
    if (!this.isSlotBooked(slot)) {
      this.selectedTimeSlot = slot;
      this.bookingError = '';
    }
  }

  async confirmBooking() {
    if (!this.selectedTimeSlot || !this.selectedDoctor) return;

    this.isProcessing = true;
    this.bookingError = '';

    if (!this.selectedConsultationType) {
      this.bookingError = 'Please select a consultation type.';
      this.isProcessing = false;
      return;
    }

    if (!this.patientNotes || this.patientNotes.trim().length < 10) {
      this.bookingError = 'Please provide a brief description of your problem (at least 10 characters).';
      this.isProcessing = false;
      return;
    }

    // ── Pre-check slot & doctor availability BEFORE taking payment ──
    const slotCheck = await this.bookingService.validateSlotBeforePayment(
      this.selectedDoctor.id,
      this.selectedDate,
      this.selectedTimeSlot
    );
    if (!slotCheck.valid) {
      this.bookingError = slotCheck.error || 'This slot is no longer available.';
      this.toast.error(this.bookingError, 'Slot Unavailable');
      this.isProcessing = false;
      this.refreshBookedSlots();
      return;
    }

    // ── Step 1: Open Razorpay Payment (skip for free consultations) ──
    let paymentResponse: any = null;
    if (this.appointmentFee > 0) {
      try {
        const currentUser = this.authService.currentUser;
        paymentResponse = await this.paymentService.openRazorpay({
          amount: this.appointmentFee,
          name: 'HospitalAthome',
          description: `Appointment with ${this.selectedDoctor.fullName || this.selectedDoctor.name}`,
          bookingType: 'appointment',
          metadata: {
            doctorId: this.selectedDoctor.id,
            date: this.selectedDate,
            time: this.selectedTimeSlot
          },
          prefill: {
            name: currentUser?.fullName ?? '',
            email: currentUser?.email ?? '',
            contact: (currentUser as any)?.phone ?? ''
          }
        });
      } catch (payErr: any) {
        this.bookingError = payErr.message ?? 'Payment was cancelled. Please try again.';
        this.toast.error(this.bookingError, 'Payment Failed');
        this.isProcessing = false;
        return;
      }
    }

    this.isPaymentProcessing = true;
    await this.finishBooking(paymentResponse);
  }

  /** Books the appointment and saves transaction after payment is confirmed. */
  private async finishBooking(paymentResponse: any) {
    const result = await this.bookingService.bookAppointment({
      doctorId: this.selectedDoctor.id,
      doctorName: this.selectedDoctor.fullName || this.selectedDoctor.name,
      doctorSpecialty: this.selectedDoctor.specialization || 'General Physician',
      doctorImage: this.selectedDoctor.image || `https://ui-avatars.com/api/?name=${encodeURIComponent(this.selectedDoctor.fullName || 'Doctor')}&background=0D8ABC&color=fff`,
      date: this.selectedDate,
      time: this.selectedTimeSlot!,
      type: this.selectedConsultationType || 'Consultation',
      notes: this.patientNotes
    });

    if (result.success) {
      // Verify payment signature & record transaction via Cloud Function
      try {
        const currentUser = this.authService.currentUser;
        if (currentUser && paymentResponse) {
          await this.paymentService.verifyAndRecordPayment({
            razorpay_order_id: paymentResponse.razorpay_order_id,
            razorpay_payment_id: paymentResponse.razorpay_payment_id,
            razorpay_signature: paymentResponse.razorpay_signature,
            bookingType: 'appointment',
            userId: currentUser.uid,
            userType: 'patient',
            userName: currentUser.fullName,
            patientId: currentUser.uid,
            patientName: currentUser.fullName,
            doctorId: this.selectedDoctor.id,
            doctorName: this.selectedDoctor.fullName || this.selectedDoctor.name,
            appointmentId: result.appointmentId!,
            appointmentDate: this.selectedDate,
            appointmentTime: this.selectedTimeSlot!,
            consultationType: this.selectedConsultationType,
            amount: this.appointmentFee
          });
        }
      } catch (txnErr) {
        console.error('Payment verification error:', txnErr);
        this.toast.warning(
          'Appointment booked, but payment verification could not be completed. Please contact support with your payment ID.',
          'Verification Warning'
        );
      }

      this.toast.success('Appointment booked & payment confirmed!', 'Booking Successful');

      this.isPaymentProcessing = false;
      this.isPaymentSuccess = true;

      setTimeout(() => {
        this.isPaymentSuccess = false;
        this.isProcessing = false;
        this.currentStep = 3;
      }, 2500);
    } else {
      this.bookingError = result.error || 'Booking failed.';
      this.toast.error(this.bookingError, 'Booking Failed');
      this.isPaymentProcessing = false;
      this.isProcessing = false;
      this.refreshBookedSlots();
    }
  }

  goBack() {
    if (this.currentStep > 1) {
      if (this.currentStep === 2) {
        this.selectedDoctor = null;
        this.selectedTimeSlot = null;
      }
      this.currentStep--;
    }
  }


  bookAnotherSlot() {
    this.currentStep = 1;
    this.selectedDoctor = null;
    this.selectedTimeSlot = null;
    this.bookingError = '';
    this.isProcessing = false;
  }

  get formattedDate(): string {
    if (!this.selectedDate) return '';
    const d = new Date(this.selectedDate + 'T00:00:00');
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  }

  get minDate(): string {
    return getLocalDateString();
  }

  goToPatientDashboard() {
    this.router.navigate(['/patient/dashboard']);
  }

  goToDoctorDashboard() {
    this.router.navigate(['/doctor/dashboard']);
  }

  encodeURIComponent(str: string): string {
    return encodeURIComponent(str);
  }

  private setDefaultConsultationType() {
    if (!this.selectedDoctor) return;

    const type = (this.selectedDoctor.consultationType || '').toLowerCase();
    if (type === 'online') {
      this.selectedConsultationType = 'Online';
    } else if (type === 'in person' || type === 'in-person') {
      this.selectedConsultationType = 'In Person';
    } else if (type === 'both') {
      this.selectedConsultationType = 'In Person'; // Default to In Person but allows choice
    } else {
      // Fallback for missing or other types
      this.selectedConsultationType = 'In Person';
    }
  }
}
