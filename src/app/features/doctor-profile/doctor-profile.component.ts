import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule, ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { MockApiService } from '../../core/services/mock-api.service';
import { BookingService, getLocalDateString } from '../../core/services/booking.service';
import { Observable, of } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';

import { ToastService } from '../../core/services/toast.service';
import { PaymentService } from '../../core/services/payment.service';

@Component({
    selector: 'app-doctor-profile',
    standalone: true,
    imports: [CommonModule, RouterModule, FormsModule, LucideAngularModule],
    templateUrl: './doctor-profile.component.html',
    styleUrl: './doctor-profile.component.scss'
})
export class DoctorProfileComponent implements OnInit {
    private router = inject(Router);
    private route = inject(ActivatedRoute);
    private api = inject(MockApiService);
    private bookingService = inject(BookingService);
    private authService = inject(AuthService);
    private toast = inject(ToastService);
    private paymentService = inject(PaymentService);

    doctor: any = null;
    activeTab: 'profile' | 'book' = 'profile';
    profileTab: 'appointment' | 'details' = 'appointment';
    bookingStage: 'date' | 'slot' = 'date';
    isProcessing = false;

    // Month calendar state (matches internal book-appointment flow)
    weekDayHeaders = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    monthViewYear = new Date().getFullYear();
    monthViewMonth = new Date().getMonth();
    monthGridDays: Array<{ dayNum: number; dateStr: string; isPast: boolean; isToday: boolean } | null> = [];

    // Booking form
    selectedDate = getLocalDateString();
    private prevDate: string = this.selectedDate;
    selectedSlot = '';
    bookingConfirmed = false;
    bookedSlots: string[] = [];
    bookingError = '';
    patientNotes = '';

    availableSlots = [
       '09:00 AM', '09:45 AM', '10:30 AM', '11:15 AM',
    '12:00 PM', '02:00 PM', '02:45 PM', '03:30 PM',
    '04:15 PM', '05:00 PM'
    ];

    selectedConsultationType = '';

    // Unsplash doctor profile image collection
    private doctorImages = [
      'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?q=80&w=600&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1537368910025-700350fe46c7?q=80&w=600&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1559839734-2b71f1536783?q=80&w=600&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1594824476967-48c8b964273f?q=80&w=600&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1622253692010-333f2da6031d?q=80&w=600&auto=format&fit=crop'
    ];

    async ngOnInit() {
        this.buildMonthGrid();

        // Try to get doctor from navigation state
        const nav = this.router.getCurrentNavigation();
        const state = nav?.extras?.state as { doctor: any };
        if (state?.doctor) {
            this.doctor = state.doctor;
            this.setDefaultConsultationType();
        } else {
            // Fallback: load from service using route param
            const docId = this.route.snapshot.paramMap.get('id');
            this.api.getDoctors().subscribe(docs => {
                this.doctor = docs.find(d => d.id === docId) || docs[0];
                this.setDefaultConsultationType();
                if (this.doctor && this.selectedDate) {
                    this.onDateChange();
                }
            });
        }

        // Wait for auth to settle so returning from /login?returnUrl=...?tab=book opens the slot step reliably
        await this.authService.waitForAuth();
        this.route.queryParams.subscribe(params => {
            if (params['tab'] === 'book' && this.isPatientRegistered) {
                this.activeTab = 'book';
                this.bookingStage = 'slot';
                this.bookingError = '';
                this.onDateChange();
            }
        });
    }

    get monthViewLabel(): string {
        const d = new Date(this.monthViewYear, this.monthViewMonth, 1);
        return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
    }

    get canGoPrevMonth(): boolean {
        const now = new Date();
        return this.monthViewYear > now.getFullYear() ||
            (this.monthViewYear === now.getFullYear() && this.monthViewMonth > now.getMonth());
    }

    get formattedDate(): string {
        if (!this.selectedDate) return '';
        const d = new Date(this.selectedDate + 'T00:00:00');
        return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    }

    shiftMonth(delta: number) {
        if (delta < 0 && !this.canGoPrevMonth) return;
        const next = new Date(this.monthViewYear, this.monthViewMonth + delta, 1);
        this.monthViewYear = next.getFullYear();
        this.monthViewMonth = next.getMonth();
        this.buildMonthGrid();
    }

    private buildMonthGrid() {
        const firstDay = new Date(this.monthViewYear, this.monthViewMonth, 1).getDay();
        const daysInMonth = new Date(this.monthViewYear, this.monthViewMonth + 1, 0).getDate();
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const todayStr = getLocalDateString(today);

        const cells: Array<{ dayNum: number; dateStr: string; isPast: boolean; isToday: boolean } | null> = [];
        for (let i = 0; i < firstDay; i++) cells.push(null);

        for (let d = 1; d <= daysInMonth; d++) {
            const cellDate = new Date(this.monthViewYear, this.monthViewMonth, d);
            const dateStr = getLocalDateString(cellDate);
            cells.push({
                dayNum: d,
                dateStr,
                isPast: cellDate.getTime() < today.getTime(),
                isToday: dateStr === todayStr
            });
        }
        this.monthGridDays = cells;
    }

    pickMonthDate(dateStr: string, isPast: boolean) {
        if (isPast) return;
        this.selectedDate = dateStr;
        this.prevDate = dateStr;
        this.selectedSlot = '';
        this.onDateChange();
    }

    goToSlotStep() {
        if (!this.isPatientRegistered) {
            this.startBooking();
            return;
        }
        this.bookingError = '';
        this.bookingStage = 'slot';
        this.activeTab = 'book';
        this.onDateChange();
    }

    backToDateStep() {
        this.bookingStage = 'date';
        this.bookingError = '';
    }

    trackByGridIndex(index: number): number {
        return index;
    }

    onBookTabClick() {
        if (this.isPatientRegistered) {
            this.activeTab = 'book';
            this.bookingStage = 'slot';
            this.bookingError = '';
            this.onDateChange();
        } else {
            this.startBooking();
        }
    }

    /** Check if the patient is registered */
    get isPatientRegistered(): boolean {
        return this.authService.isLoggedIn && this.authService.userRole === 'patient';
    }

    /** Get registered patient name */
    get patientName(): string {
        return this.bookingService.currentPatient?.fullName || '';
    }

    // Navigate to patient registration first, pass doctorId so it returns here
    goToPatientRegister() {
        this.router.navigate(['/patient/register'], {
            queryParams: { doctorId: this.doctor?.id }
        });
    }

    startBooking() {
        if (this.isPatientRegistered) {
            this.activeTab = 'book';
            this.bookingError = '';
            this.onDateChange();
        } else {
            // Not registered as a patient in current session
            if (this.authService.isLoggedIn) {
                // Logged in but not as a patient (Doctor or Admin)
                this.bookingError = `You are currently logged in as an ${this.authService.userRole}. Only patients can book appointments.`;
            } else {
                // Not logged in at all - "Already Registered? Book Slot" flow
                // Take them to login and then come back
                const currentUrl = this.router.url.split('?')[0]; // strip existing query params if any
                this.router.navigate(['/login'], { 
                    queryParams: { returnUrl: `${currentUrl}?tab=book` } 
                });
            }
        }
    }

    /** When date changes, reload booked slots for that date */
    async onDateChange() {
        // Prevent clearing: if value is emptied (Clear button clicked), restore on next tick
        if (!this.selectedDate) {
            setTimeout(() => { this.selectedDate = this.prevDate; }, 10);
            return;
        }
        this.prevDate = this.selectedDate;
        if (this.doctor && this.selectedDate) {
            this.bookedSlots = await this.bookingService.getBookedSlotsForDoctor(this.doctor.id, this.selectedDate);
            // If the selected slot is now booked, deselect it
            if (this.bookedSlots.includes(this.selectedSlot)) {
                this.selectedSlot = '';
            }
        }
    }

    /** Check if a slot is already booked or in the past */
    isSlotBooked(slot: string): boolean {
        return this.bookedSlots.includes(slot) || this.isSlotInPast(slot);
    }

    isSlotInPast(slot: string): boolean {
        // Only disable past slots if the selected date is today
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

    selectSlot(slot: string) {
        if (!this.isSlotBooked(slot)) {
            this.selectedSlot = slot;
        }
    }

    get appointmentFee(): number {
        if (!this.doctor) return 0;
        const fee = parseFloat(this.doctor.consultationFee ?? '0');
        return isNaN(fee) ? 0 : fee;
    }

    async confirmBooking() {
        if (!this.selectedDate || !this.selectedSlot || !this.doctor) return;

        if (!this.isPatientRegistered) {
            this.bookingError = 'Please log in as a registered patient to book an appointment.';
            this.toast.error(this.bookingError, 'Login Required');
            return;
        }

        if (!this.selectedConsultationType) {
            this.bookingError = 'Please select a consultation type.';
            return;
        }

        const notes = this.patientNotes?.trim() || 'General Consultation';

        this.isProcessing = true;
        this.bookingError = '';

        // Pre-check slot & doctor availability BEFORE taking payment
        const slotCheck = await this.bookingService.validateSlotBeforePayment(
            this.doctor.id,
            this.selectedDate,
            this.selectedSlot
        );
        if (!slotCheck.valid) {
            this.bookingError = slotCheck.error || 'This slot is no longer available.';
            this.toast.error(this.bookingError, 'Slot Unavailable');
            this.isProcessing = false;
            this.bookedSlots = await this.bookingService.getBookedSlotsForDoctor(this.doctor.id, this.selectedDate);
            return;
        }

        // Step 1: Open Razorpay Payment (skip for free consultations)
        let paymentResponse: any = null;
        if (this.appointmentFee > 0) {
            try {
                const currentUser = this.authService.currentUser;
                paymentResponse = await this.paymentService.openRazorpay({
                    amount: this.appointmentFee,
                    name: 'HospitalAthome',
                    description: `Appointment with ${this.doctor.fullName || this.doctor.name}`,
                    bookingType: 'appointment',
                    metadata: {
                        doctorId: this.doctor.id,
                        date: this.selectedDate,
                        time: this.selectedSlot
                    },
                    prefill: {
                        name: currentUser?.fullName ?? '',
                        email: currentUser?.email ?? '',
                        contact: currentUser?.phone ?? ''
                    }
                });
            } catch (payErr: any) {
                this.bookingError = payErr.message ?? 'Payment was cancelled. Please try again.';
                this.toast.error(this.bookingError, 'Payment Failed');
                this.isProcessing = false;
                return;
            }
        }

        // Step 2: Book the appointment
        const result = await this.bookingService.bookAppointment({
            doctorId: this.doctor.id,
            doctorName: this.doctor.fullName || this.doctor.name || 'Doctor',
            doctorSpecialty: this.doctor.specialization || this.doctor.specialty || 'General Physician',
            doctorImage: this.doctor.image || `https://ui-avatars.com/api/?name=${encodeURIComponent(this.doctor.fullName || 'Doctor')}&background=0D8ABC&color=fff`,
            date: this.selectedDate,
            time: this.selectedSlot,
            type: this.selectedConsultationType || 'Consultation',
            notes: notes
        });

        if (result.success) {
            // Step 3: Verify payment signature & record transaction via Cloud Function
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
                        doctorId: this.doctor.id,
                        doctorName: this.doctor.fullName || this.doctor.name,
                        appointmentId: result.appointmentId!,
                        appointmentDate: this.selectedDate,
                        appointmentTime: this.selectedSlot,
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

            this.toast.success('Your appointment has been booked & payment confirmed!', 'Success');
            this.bookingConfirmed = true;
            this.bookingError = '';
            // Refresh booked slots
            this.bookedSlots = await this.bookingService.getBookedSlotsForDoctor(this.doctor.id, this.selectedDate);
        } else {
            this.bookingError = result.error || 'This slot is already booked or you are not registered.';
            this.toast.error(this.bookingError, 'Booking Failed');
        }

        this.isProcessing = false;
    }

    bookAnotherSlot() {
        this.bookingConfirmed = false;
        this.selectedSlot = '';
        this.bookingError = '';
        this.setDefaultConsultationType();
        this.onDateChange();
    }

    goToDashboard() {
        this.router.navigate(['/patient/dashboard']);
    }

    goToDoctorDashboard() {
        this.router.navigate(['/doctor/dashboard']);
    }

    goBack() {
        this.router.navigate(['/']);
    }

    get minDate(): string {
        return getLocalDateString();
    }

    getDoctorImage(): string {
        if (!this.doctor) return '';
        if (this.doctor.image && !this.doctor.image.includes('ui-avatars.com')) {
            return this.doctor.image;
        }
        // Use a stable image based on the doctor's name length for consistency on this page
        const index = (this.doctor.fullName || this.doctor.name || '').length;
        return this.doctorImages[index % this.doctorImages.length];
    }

    encodeURIComponent(str: string): string {
        return encodeURIComponent(str);
    }

    private setDefaultConsultationType() {
        if (!this.doctor) return;
        
        const type = (this.doctor.consultationType || '').toLowerCase();
        if (type === 'online') {
            this.selectedConsultationType = 'Online';
        } else if (type === 'in person' || type === 'in-person') {
            this.selectedConsultationType = 'In Person';
        } else if (type === 'both') {
            this.selectedConsultationType = 'In Person';
        } else {
            // Fallback for missing or other types
            this.selectedConsultationType = 'In Person';
        }
    }
}
