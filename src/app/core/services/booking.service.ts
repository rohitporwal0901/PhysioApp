import { Injectable, inject } from '@angular/core';
import {
  Firestore,
  collection,
  addDoc,
  query,
  where,
  getDocs,
  getDoc,
  onSnapshot,
  doc,
  updateDoc,
  runTransaction,
  Timestamp,
  orderBy,
  arrayUnion,
  limit,
  increment
} from '@angular/fire/firestore';
import { Observable, BehaviorSubject, map } from 'rxjs';
import { AuthService, AppUser } from './auth.service';

export interface BookedAppointment {
  id?: string;
  patientId: string;
  patientName: string;
  patientEmail: string;
  patientPhone?: string;
  patientGender?: string;
  patientCondition?: string;
  patientImage?: string;
  doctorId: string;
  doctorName: string;
  doctorSpecialty: string;
  date: string;          // YYYY-MM-DD
  time: string;          // e.g. '09:00 AM'
  status: 'pending' | 'confirmed' | 'cancelled' | 'completed';
  type: string;
  notes: string;          // Patient's complaint/reason for visit
  treatmentNotes?: string; // Doctor's notes after/during session
  prescription?: {
    files: { name: string; url: string; type: string }[];
    uploadedAt: any;
  };
  feedback?: {
    rating: number;
    comment: string;
    createdAt: any;
  };
  createdAt: any;
  confirmedAt?: any;
  completedAt?: any;
  cancelledAt?: any;
  cancellationReason?: string;
}

const ALLOWED_STATUS_TRANSITIONS: Record<BookedAppointment['status'], BookedAppointment['status'][]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'cancelled'],
  completed: [],
  cancelled: []
};

/** Returns YYYY-MM-DD in the user's local timezone (avoids UTC midnight shift). */
export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

@Injectable({
  providedIn: 'root'
})
export class BookingService {
  private firestore = inject(Firestore);
  private auth = inject(AuthService);

  private appointmentsCollection = collection(this.firestore, 'appointments');

  get isPatientRegistered(): boolean {
    const user = this.auth.currentUser;
    return !!user && user.role === 'patient';
  }

  get currentPatient(): AppUser | null {
    const user = this.auth.currentUser;
    return user && user.role === 'patient' ? user : null;
  }

  // ═══════════════════════════════════════
  //  BOOKING LOGIC
  // ═══════════════════════════════════════

  private buildSlotLockId(doctorId: string, date: string, time: string): string {
    const safeTime = time.replace(/[^a-zA-Z0-9]/g, '_');
    return `${doctorId}_${date}_${safeTime}`;
  }

  private isSlotInPast(dateStr: string, timeStr: string): boolean {
    const todayStr = getLocalDateString();
    if (dateStr < todayStr) return true;
    if (dateStr > todayStr) return false;

    const match = timeStr.match(/(\d+):(\d+)\s+(AM|PM)/i);
    if (!match) return false;
    let hours = parseInt(match[1], 10);
    const minutes = parseInt(match[2], 10);
    const period = match[3].toUpperCase();
    if (period === 'PM' && hours < 12) hours += 12;
    if (period === 'AM' && hours === 12) hours = 0;

    const now = new Date();
    const slotTime = new Date();
    slotTime.setHours(hours, minutes, 0, 0);
    return slotTime < now;
  }

  /** Pre-check before payment so we don't charge for an unavailable or past slot. */
  async validateSlotBeforePayment(doctorId: string, date: string, time: string): Promise<{ valid: boolean; error?: string }> {
    if (this.isSlotInPast(date, time)) {
      return { valid: false, error: 'Selected time slot has already passed. Please choose a future slot.' };
    }

    const doctorRef = doc(this.firestore, 'users', doctorId);
    const doctorSnap = await getDoc(doctorRef);
    if (!doctorSnap.exists()) {
      return { valid: false, error: 'Selected doctor was not found.' };
    }
    const doctorData = doctorSnap.data() as any;
    if (doctorData.active === false || doctorData.available === false) {
      return { valid: false, error: 'This doctor is currently unavailable for bookings.' };
    }

    const taken = await this.isSlotTaken(doctorId, date, time);
    if (taken) {
      return { valid: false, error: 'This time slot is already taken. Please choose another.' };
    }

    return { valid: true };
  }

  async bookAppointment(data: {
    doctorId: string;
    doctorName: string;
    doctorSpecialty: string;
    doctorImage?: string;
    date: string;
    time: string;
    type?: string;
    notes?: string;
  }): Promise<{ success: boolean; appointmentId?: string; error?: string }> {
    const user = this.auth.currentUser;
    if (!user || user.role !== 'patient') {
      return { success: false, error: 'Only registered patients can book appointments.' };
    }

    if (this.isSlotInPast(data.date, data.time)) {
      return { success: false, error: 'Selected time slot has already passed. Please choose a future slot.' };
    }

    try {
      const patientRef = doc(this.firestore, 'users', user.uid);
      const doctorRef = doc(this.firestore, 'users', data.doctorId);
      const lockId = this.buildSlotLockId(data.doctorId, data.date, data.time);
      const lockRef = doc(this.firestore, 'slotLocks', lockId);
      const newAppointmentRef = doc(this.appointmentsCollection);

      // Query existing active appointments for backward-compatibility with pre-lock bookings
      const existingSlotTaken = await this.isSlotTaken(data.doctorId, data.date, data.time);
      if (existingSlotTaken) {
        return { success: false, error: 'This time slot is already taken. Please choose another.' };
      }

      await runTransaction(this.firestore, async (transaction) => {
        const [patientSnap, doctorSnap, lockSnap] = await Promise.all([
          transaction.get(patientRef),
          transaction.get(doctorRef),
          transaction.get(lockRef)
        ]);

        if (!doctorSnap.exists()) {
          throw new Error('Selected doctor was not found.');
        }
        const doctorData = doctorSnap.data() as any;
        if (doctorData.active === false || doctorData.available === false) {
          throw new Error('This doctor is currently unavailable for bookings.');
        }

        if (lockSnap.exists()) {
          const lockData = lockSnap.data() as any;
          if (lockData.status === 'pending' || lockData.status === 'confirmed') {
            throw new Error('This time slot is already taken. Please choose another.');
          }
        }

        const patientData = patientSnap.data() as any;
        const now = Timestamp.now();

        const appointment: BookedAppointment = {
          patientId: user.uid,
          patientName: user.fullName,
          patientEmail: user.email,
          patientPhone: patientData?.phone || '',
          patientGender: patientData?.gender || '',
          patientCondition: patientData?.condition || data.type || 'General Consultation',
          patientImage: patientData?.image || `https://ui-avatars.com/api/?name=${encodeURIComponent(user.fullName)}&background=random`,
          doctorId: data.doctorId,
          doctorName: data.doctorName,
          doctorSpecialty: data.doctorSpecialty,
          date: data.date,
          time: data.time,
          status: 'pending',
          type: data.type || 'Consultation',
          notes: data.notes || '',
          createdAt: now
        };

        transaction.set(newAppointmentRef, appointment);
        transaction.set(lockRef, {
          appointmentId: newAppointmentRef.id,
          doctorId: data.doctorId,
          date: data.date,
          time: data.time,
          status: 'pending',
          updatedAt: now
        });
      });

      // Non-critical profile link update: isolated so it never fails a succeeded booking
      try {
        await updateDoc(patientRef, {
          assignedDoctors: arrayUnion(data.doctorId)
        });
      } catch (linkErr) {
        console.warn('Could not update assignedDoctors:', linkErr);
      }

      return { success: true, appointmentId: newAppointmentRef.id };
    } catch (err: any) {
      console.error('Booking error:', err);
      const message = err?.message && (
        err.message.includes('already taken') ||
        err.message.includes('unavailable') ||
        err.message.includes('not found')
      )
        ? err.message
        : 'Failed to book appointment. Please try again.';
      return { success: false, error: message };
    }
  }

  private async isSlotTaken(doctorId: string, date: string, time: string): Promise<boolean> {
    const q = query(
      this.appointmentsCollection,
      where('doctorId', '==', doctorId),
      where('date', '==', date),
      where('time', '==', time),
      where('status', 'in', ['pending', 'confirmed'])
    );
    const snap = await getDocs(q);
    return !snap.empty;
  }

  getPatientAppointments(patientId: string): Observable<BookedAppointment[]> {
    const q = query(
      this.appointmentsCollection,
      where('patientId', '==', patientId),
      orderBy('createdAt', 'desc')
    );
    return this.collectionToObservable(q);
  }

  getDoctorAppointments(doctorId: string): Observable<BookedAppointment[]> {
    const q = query(
      this.appointmentsCollection,
      where('doctorId', '==', doctorId),
      orderBy('createdAt', 'desc')
    );
    return this.collectionToObservable(q);
  }

  async getBookedSlots(doctorId: string, date: string): Promise<string[]> {
    const q = query(
      this.appointmentsCollection,
      where('doctorId', '==', doctorId),
      where('date', '==', date),
      where('status', 'in', ['pending', 'confirmed'])
    );
    const snap = await getDocs(q);
    return snap.docs.map(doc => doc.data()['time']);
  }

  /** Alias for existing component usage */
  async getBookedSlotsForDoctor(doctorId: string, date: string): Promise<string[]> {
    return this.getBookedSlots(doctorId, date);
  }

  async updateAppointmentStatus(
    appointmentId: string,
    status: 'confirmed' | 'cancelled' | 'completed',
    cancellationReason?: string
  ): Promise<void> {
    const docRef = doc(this.firestore, 'appointments', appointmentId);

    await runTransaction(this.firestore, async (transaction) => {
      const snap = await transaction.get(docRef);
      if (!snap.exists()) {
        throw new Error('Appointment not found.');
      }

      const aptData = snap.data() as BookedAppointment;
      const allowedNext = ALLOWED_STATUS_TRANSITIONS[aptData.status] || [];
      if (!allowedNext.includes(status)) {
        throw new Error(`Cannot change appointment from "${aptData.status}" to "${status}".`);
      }

      // Firestore requires ALL reads before ALL writes inside a transaction
      const lockId = this.buildSlotLockId(aptData.doctorId, aptData.date, aptData.time);
      const lockRef = doc(this.firestore, 'slotLocks', lockId);
      const lockSnap = await transaction.get(lockRef);

      const now = Timestamp.now();
      const updates: Record<string, any> = { status };
      if (status === 'confirmed') updates['confirmedAt'] = now;
      if (status === 'completed') updates['completedAt'] = now;
      if (status === 'cancelled') {
        updates['cancelledAt'] = now;
        if (cancellationReason) updates['cancellationReason'] = cancellationReason;
      }

      transaction.update(docRef, updates);

      // Keep slot lock in sync so cancelled/completed slots don't stay locked
      if (lockSnap.exists()) {
        transaction.update(lockRef, { status, updatedAt: now });
      }
    });
  }

  /** Atomically saves notes, optional prescription files, and marks the session completed. */
  async completeAppointmentSession(
    appointmentId: string,
    payload: {
      treatmentNotes?: string;
      prescriptionFiles?: { name: string; url: string; type: string }[];
    }
  ): Promise<void> {
    const docRef = doc(this.firestore, 'appointments', appointmentId);

    await runTransaction(this.firestore, async (transaction) => {
      const snap = await transaction.get(docRef);
      if (!snap.exists()) {
        throw new Error('Appointment not found.');
      }

      const aptData = snap.data() as BookedAppointment;
      const allowedNext = ALLOWED_STATUS_TRANSITIONS[aptData.status] || [];
      if (!allowedNext.includes('completed')) {
        throw new Error(`Cannot complete an appointment with status "${aptData.status}".`);
      }

      // Firestore requires ALL reads before ALL writes inside a transaction
      const lockId = this.buildSlotLockId(aptData.doctorId, aptData.date, aptData.time);
      const lockRef = doc(this.firestore, 'slotLocks', lockId);
      const lockSnap = await transaction.get(lockRef);

      const now = Timestamp.now();
      const updates: Record<string, any> = {
        status: 'completed',
        completedAt: now
      };

      if (payload.treatmentNotes !== undefined) {
        updates['treatmentNotes'] = payload.treatmentNotes;
      }
      if (payload.prescriptionFiles && payload.prescriptionFiles.length > 0) {
        updates['prescription'] = {
          files: payload.prescriptionFiles,
          uploadedAt: now
        };
      }

      transaction.update(docRef, updates);

      if (lockSnap.exists()) {
        transaction.update(lockRef, { status: 'completed', updatedAt: now });
      }
    });
  }

  async updateTreatmentNotes(appointmentId: string, treatmentNotes: string): Promise<void> {
    const docRef = doc(this.firestore, 'appointments', appointmentId);
    await updateDoc(docRef, { treatmentNotes });
  }

  async updatePrescription(appointmentId: string, files: { name: string; url: string; type: string }[]): Promise<void> {
    const docRef = doc(this.firestore, 'appointments', appointmentId);
    await updateDoc(docRef, {
      prescription: {
        files,
        uploadedAt: Timestamp.now()
      }
    });
  }

  async updateFeedback(appointmentId: string, feedback: { rating: number; comment: string }): Promise<void> {
    const docRef = doc(this.firestore, 'appointments', appointmentId);

    await runTransaction(this.firestore, async (transaction) => {
      const snap = await transaction.get(docRef);
      if (!snap.exists()) {
        throw new Error('Appointment not found.');
      }

      const aptData = snap.data() as BookedAppointment;
      if (aptData.status !== 'completed') {
        throw new Error('Feedback can only be submitted for completed sessions.');
      }
      if (aptData.feedback) {
        throw new Error('Feedback has already been submitted for this session.');
      }

      transaction.update(docRef, {
        feedback: {
          ...feedback,
          createdAt: Timestamp.now()
        }
      });

      if (aptData.doctorId) {
        const doctorRef = doc(this.firestore, 'users', aptData.doctorId);
        transaction.update(doctorRef, {
          ratingScore: increment(5)
        });
      }
    });
  }

  getLatestFeedbacks(limitCount: number = 6): Observable<BookedAppointment[]> {
    const q = query(
      this.appointmentsCollection,
      where('feedback', '!=', null),
      orderBy('feedback.createdAt', 'desc'),
      limit(limitCount)
    );
    return this.collectionToObservable(q);
  }

  private collectionToObservable(q: any): Observable<BookedAppointment[]> {
    return new Observable<BookedAppointment[]>(subscriber => {
      return onSnapshot(q, (snapshot: any) => {
        const data = snapshot.docs.map((d: any) => ({
          id: d.id,
          ...d.data()
        })) as BookedAppointment[];
        subscriber.next(data);
      }, (error: any) => subscriber.error(error));
    });
  }
}
