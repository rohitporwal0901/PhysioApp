import { Component, ElementRef, inject, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { MockApiService } from '../../../core/services/mock-api.service';
import { BookingService, getLocalDateString } from '../../../core/services/booking.service';
import { AuthService } from '../../../core/services/auth.service';
import { PaymentService } from '../../../core/services/payment.service';
import { Observable, map, take } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'app-book-appointment',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, LucideAngularModule],
  templateUrl: './book-appointment.component.html',
  styleUrl: './book-appointment.component.scss'
})
export class BookAppointmentComponent implements OnInit, OnDestroy {
  private api = inject(MockApiService);
  private bookingService = inject(BookingService);
  private authService = inject(AuthService);
  private paymentService = inject(PaymentService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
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
  bookingStage: 'date' | 'slot' = 'date';
  profileTab: 'appointment' | 'details' | 'reviews' = 'appointment';
  selectedDoctor: any = null;
  selectedDate: string = getLocalDateString();
  private prevDate: string = this.selectedDate;

  // Month Calendar Grid State (for Image 1 style calendar)
  calendarViewYear: number = new Date().getFullYear();
  calendarViewMonth: number = new Date().getMonth();
  monthGridDays: Array<{ dateStr: string; dayNum: number; isCurrentMonth: boolean; isPast: boolean; isToday: boolean } | null> = [];
  readonly weekDayHeaders = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  selectedTimeSlot: string | null = null;
  bookedSlots: string[] = [];
  bookingError = '';
  notesError = '';
  @ViewChild('notesInput') notesInput?: ElementRef<HTMLTextAreaElement>;
  @ViewChild('specialtyScroll') specialtyScroll?: ElementRef<HTMLDivElement>;
  @ViewChild('customDateInput') customDateInput?: ElementRef<HTMLInputElement>;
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

  // UI Filter & Calendar State
  searchQuery = '';
  selectedSpecialty = 'All';
  calendarOffsetDays = 0;
  calendarDays: Array<{ dateStr: string; dayShort: string; dayNum: number; monthShort: string; isToday: boolean }> = [];
  private _lastOffsetForCalendar = -1;

  private rebuildCalendarDays() {
    if (this._lastOffsetForCalendar === this.calendarOffsetDays && this.calendarDays.length > 0) {
      return;
    }
    this._lastOffsetForCalendar = this.calendarOffsetDays;
    const days: Array<{ dateStr: string; dayShort: string; dayNum: number; monthShort: string; isToday: boolean }> = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = this.formatLocalDate(today);

    for (let i = 0; i < 14; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + this.calendarOffsetDays + i);
      const dateStr = this.formatLocalDate(d);
      days.push({
        dateStr,
        dayShort: d.toLocaleDateString('en-US', { weekday: 'short' }),
        dayNum: d.getDate(),
        monthShort: d.toLocaleDateString('en-US', { month: 'short' }),
        isToday: dateStr === todayStr
      });
    }
    this.calendarDays = days;
  }

  trackByDateStr(_index: number, item: { dateStr: string }): string {
    return item.dateStr;
  }

  trackBySpecName(_index: number, item: { name: string }): string {
    return item.name;
  }

  trackByDoctorId(_index: number, doc: any): string {
    return doc.id || doc.uid || doc.fullName;
  }

  private specialtyIconMap: Record<string, { icon: string; colorClass: string; bgClass: string }> = {
    cardiology: { icon: 'heart-pulse', colorClass: 'text-rose-500 dark:text-rose-400', bgClass: 'bg-rose-500/10 border-rose-500/20' },
    neurology: { icon: 'brain', colorClass: 'text-amber-500 dark:text-amber-400', bgClass: 'bg-amber-500/10 border-amber-500/20' },
    orthopedics: { icon: 'bone', colorClass: 'text-sky-500 dark:text-sky-400', bgClass: 'bg-sky-500/10 border-sky-500/20' },
    physiotherapy: { icon: 'accessibility', colorClass: 'text-emerald-500 dark:text-emerald-400', bgClass: 'bg-emerald-500/10 border-emerald-500/20' },
    dermatology: { icon: 'sparkles', colorClass: 'text-violet-500 dark:text-violet-400', bgClass: 'bg-violet-500/10 border-violet-500/20' },
    pediatrics: { icon: 'baby', colorClass: 'text-pink-500 dark:text-pink-400', bgClass: 'bg-pink-500/10 border-pink-500/20' },
    dental: { icon: 'smile', colorClass: 'text-cyan-500 dark:text-cyan-400', bgClass: 'bg-cyan-500/10 border-cyan-500/20' },
    gynecology: { icon: 'heart', colorClass: 'text-fuchsia-500 dark:text-fuchsia-400', bgClass: 'bg-fuchsia-500/10 border-fuchsia-500/20' },
  };

  get calendarMonthLabel(): string {
    if (!this.selectedDate) return '';
    const d = new Date(this.selectedDate + 'T00:00:00');
    return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }

  get patientFirstName(): string {
    return (this.patientName || 'Guest').split(' ')[0];
  }

  get userInitials(): string {
    const parts = (this.patientName || 'P').trim().split(' ').filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return (parts[0]?.[0] || 'P').toUpperCase();
  }

  private formatLocalDate(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  selectCalendarDay(dateStr: string) {
    if (dateStr < this.minDate) return;
    this.selectedDate = dateStr;
    this.onDateChange();
  }

  shiftCalendarWeek(delta: number) {
    const next = this.calendarOffsetDays + delta;
    this.calendarOffsetDays = Math.max(0, next);
    this.rebuildCalendarDays();
  }

  getUniqueSpecialties(doctors: any[]): Array<{ name: string; icon: string; colorClass: string; bgClass: string }> {
    const seen = new Set<string>();
    const list: Array<{ name: string; icon: string; colorClass: string; bgClass: string }> = [
      {
        name: 'All',
        icon: 'layout-grid',
        colorClass: 'text-emerald-600 dark:text-emerald-400',
        bgClass: 'bg-emerald-500/10 border-emerald-500/25'
      }
    ];

    for (const doc of doctors) {
      const raw = (doc.specialization || doc.specialty || '').trim();
      if (!raw) continue;
      const key = raw.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      const matched = Object.entries(this.specialtyIconMap).find(([k]) => key.includes(k))?.[1] || {
        icon: 'stethoscope',
        colorClass: 'text-primary-600 dark:text-primary-400',
        bgClass: 'bg-primary-500/10 border-primary-500/20'
      };
      list.push({ name: raw, ...matched });
    }
    return list;
  }

  filterDoctors(doctors: any[]): any[] {
    const q = this.searchQuery.trim().toLowerCase();
    return doctors.filter(doc => {
      const spec = (doc.specialization || doc.specialty || '').trim();
      const specMatch = this.selectedSpecialty === 'All' || spec.toLowerCase() === this.selectedSpecialty.toLowerCase();
      if (!specMatch) return false;
      if (!q) return true;
      const name = (doc.fullName || doc.name || '').toLowerCase();
      return name.includes(q) || spec.toLowerCase().includes(q);
    });
  }

  resetFilters() {
    this.searchQuery = '';
    this.selectedSpecialty = 'All';
  }

  scrollSpecialties(direction: 'left' | 'right') {
    const el = this.specialtyScroll?.nativeElement;
    if (!el) return;
    const step = 280;
    el.scrollBy({ left: direction === 'right' ? step : -step, behavior: 'smooth' });
  }

  onCategoryWheel(event: WheelEvent) {
    const el = this.specialtyScroll?.nativeElement;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      event.preventDefault();
      el.scrollLeft += event.deltaY;
    }
  }

  ngOnInit() {
    if (!this.authService.isLoggedIn || this.authService.userRole !== 'patient') {
      this.router.navigate(['/login']);
      return;
    }
    this.doctors$ = this.api.getDoctors().pipe(
      map(docs => docs.filter(doc => doc.active))
    );
    this.rebuildCalendarDays();
    this.rebuildMonthGrid();

    // Auto-open doctor profile + month calendar when navigated from Dashboard Specialist card
    const targetDoctorId = this.route.snapshot.queryParams['doctorId'];
    if (targetDoctorId) {
      this.doctors$.pipe(take(1)).subscribe(docs => {
        const match = docs.find(d => d.id === targetDoctorId || d.uid === targetDoctorId);
        if (match && match.available !== false) {
          this.selectDoctor(match);
        }
      });
    }
  }

  private rebuildMonthGrid() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = this.formatLocalDate(today);

    const firstOfMonth = new Date(this.calendarViewYear, this.calendarViewMonth, 1);
    // Monday-first offset: Sun(0) -> 6, Mon(1) -> 0, Tue(2) -> 1 ...
    const startOffset = (firstOfMonth.getDay() + 6) % 7;
    const daysInMonth = new Date(this.calendarViewYear, this.calendarViewMonth + 1, 0).getDate();

    const grid: Array<{ dateStr: string; dayNum: number; isCurrentMonth: boolean; isPast: boolean; isToday: boolean } | null> = [];
    for (let i = 0; i < startOffset; i++) {
      grid.push(null);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(this.calendarViewYear, this.calendarViewMonth, day);
      d.setHours(0, 0, 0, 0);
      const dateStr = this.formatLocalDate(d);
      grid.push({
        dateStr,
        dayNum: day,
        isCurrentMonth: true,
        isPast: d < today,
        isToday: dateStr === todayStr
      });
    }
    this.monthGridDays = grid;
  }

  get monthViewLabel(): string {
    const d = new Date(this.calendarViewYear, this.calendarViewMonth, 1);
    return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  }

  get canGoPrevMonth(): boolean {
    const today = new Date();
    return (
      this.calendarViewYear > today.getFullYear() ||
      (this.calendarViewYear === today.getFullYear() && this.calendarViewMonth > today.getMonth())
    );
  }

  shiftMonth(delta: number) {
    if (delta < 0 && !this.canGoPrevMonth) return;
    const next = new Date(this.calendarViewYear, this.calendarViewMonth + delta, 1);
    this.calendarViewYear = next.getFullYear();
    this.calendarViewMonth = next.getMonth();
    this.rebuildMonthGrid();
  }

  pickMonthDate(dateStr: string, isPast: boolean) {
    if (isPast) return;
    this.selectedDate = dateStr;
    this.onDateChange(dateStr);
  }

  goToSlotStep() {
    if (!this.selectedDate) return;
    this.bookingStage = 'slot';
    this.refreshBookedSlots();
  }

  backToDateStep() {
    this.bookingStage = 'date';
    this.bookingError = '';
  }

  trackByGridIndex(index: number): number {
    return index;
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
    this.bookingStage = 'date';
    this.profileTab = 'appointment';
    this.selectedTimeSlot = null;
    this.bookingError = '';
    this.notesError = '';
    this.setDefaultConsultationType();
    if (this.selectedDate) {
      const d = new Date(this.selectedDate + 'T00:00:00');
      this.calendarViewYear = d.getFullYear();
      this.calendarViewMonth = d.getMonth();
    }
    this.rebuildMonthGrid();
    this.syncCalendarToSelectedDate();
    this.currentStep = 2;
    this.syncBottomNav();
    this.refreshBookedSlots();
  }

  openCustomDatePicker() {
    const el = this.customDateInput?.nativeElement;
    if (!el) return;
    if (typeof (el as any).showPicker === 'function') {
      try {
        (el as any).showPicker();
        return;
      } catch {
        // Fallback below if browser blocks showPicker
      }
    }
    el.focus();
    el.click();
  }

  onDateChange(newDate?: string) {
    if (typeof newDate === 'string' && newDate) {
      this.selectedDate = newDate;
    }
    // Prevent clearing: if value is emptied (Clear button clicked), restore on next tick
    if (!this.selectedDate) {
      setTimeout(() => { this.selectedDate = this.prevDate; }, 10);
      return;
    }
    this.prevDate = this.selectedDate;
    this.syncCalendarToSelectedDate();
    this.refreshBookedSlots();
    if (this.selectedTimeSlot && this.bookedSlots.includes(this.selectedTimeSlot)) {
      this.selectedTimeSlot = null;
    }
  }

  private syncCalendarToSelectedDate() {
    if (!this.selectedDate) return;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const picked = new Date(this.selectedDate + 'T00:00:00');
    const diffDays = Math.round((picked.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays >= 0) {
      if (diffDays < this.calendarOffsetDays || diffDays >= this.calendarOffsetDays + 14) {
        this.calendarOffsetDays = diffDays;
        this.rebuildCalendarDays();
      }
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

  onNotesChange() {
    if (this.notesError && this.patientNotes.trim().length >= 10) {
      this.notesError = '';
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
      this.notesError = 'Please describe your problem in at least 10 characters.';
      this.bookingError = '';
      this.toast.warning(this.notesError, 'Note Required');
      this.isProcessing = false;
      setTimeout(() => {
        const el = this.notesInput?.nativeElement;
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el.focus({ preventScroll: true });
        }
      }, 60);
      return;
    }
    this.notesError = '';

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
        this.syncBottomNav();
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
    if (this.currentStep === 2 && this.bookingStage === 'slot') {
      this.bookingStage = 'date';
      this.bookingError = '';
      return;
    }
    if (this.currentStep > 1) {
      if (this.currentStep === 2) {
        this.selectedDoctor = null;
        this.selectedTimeSlot = null;
        this.bookingStage = 'date';
      }
      this.currentStep--;
      this.syncBottomNav();
    }
  }


  bookAnotherSlot() {
    this.currentStep = 1;
    this.syncBottomNav();
    this.selectedDoctor = null;
    this.selectedTimeSlot = null;
    this.bookingError = '';
    this.isProcessing = false;
  }

  private syncBottomNav() {
    document.body.classList.toggle('hide-bottom-nav', this.currentStep >= 2);
  }

  ngOnDestroy() {
    document.body.classList.remove('hide-bottom-nav');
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

  get isDarkMode(): boolean {
    return document.documentElement.classList.contains('dark');
  }

  toggleDarkMode() {
    document.documentElement.classList.toggle('dark');
  }
}
