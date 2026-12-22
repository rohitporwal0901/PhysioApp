import { Component, DestroyRef, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BookingService, BookedAppointment, getLocalDateString } from '../../../core/services/booking.service';
import { AuthService } from '../../../core/services/auth.service';
import { ImageUploadService } from '../../../core/services/image-upload.service';
import { ToastService } from '../../../core/services/toast.service';
import { Observable, of } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';

import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';

@Component({
  selector: 'app-agenda',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, ConfirmDialogComponent],
  templateUrl: './agenda.component.html',
  styleUrl: './agenda.component.scss'
})
export class AgendaComponent implements OnInit {
  private bookingService = inject(BookingService);
  private authService = inject(AuthService);
  private imageUploadService = inject(ImageUploadService);
  private toast = inject(ToastService);
  private destroyRef = inject(DestroyRef);

  allAppointments: BookedAppointment[] = [];
  filteredAgenda: BookedAppointment[] = [];
  selectedDate: string = getLocalDateString();
  private prevDate: string = this.selectedDate;
  selectedAppointment: BookedAppointment | null = null;
  isLoading = true;
  actionLoading = false;
  clinicalNotes: string = '';

  // Confirmation dialog state
  confirmConfig = {
    isOpen: false,
    title: '',
    message: '',
    confirmText: '',
    confirmBtnClass: '',
    icon: '',
    action: () => { }
  };

  // Complete Session Modal with Prescription Upload
  isCompleteModalOpen = false;
  completeModalAppointment: BookedAppointment | null = null;
  prescriptionFiles: { file: File; preview: string; name: string; type: string }[] = [];
  isUploadingPrescription = false;
  prescriptionUploadError = '';

  // Unsplash profile image collections for patients
  private patientImages = [
    'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1544005313-94ddf0286df2?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1494790108377-be9c29b29330?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?q=80&w=400&auto=format&fit=crop'
  ];

  ngOnInit() {
    const user = this.authService.currentUser;
    if (user && user.role === 'doctor') {
      this.bookingService.getDoctorAppointments(user.uid)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(data => {
          this.allAppointments = data;
          this.filterAgenda();
          this.isLoading = false;
        });
    }
  }

  onDateChange() {
    // Prevent clearing: if value is emptied (Clear button clicked), restore on next tick
    if (!this.selectedDate) {
      setTimeout(() => { this.selectedDate = this.prevDate; }, 10);
      return;
    }
    this.prevDate = this.selectedDate;
    this.filterAgenda();
    this.selectedAppointment = null;
  }

  get isTodaySelected(): boolean {
    return this.selectedDate === getLocalDateString();
  }

  goToToday() {
    this.selectedDate = getLocalDateString();
    this.prevDate = this.selectedDate;
    this.filterAgenda();
    this.selectedAppointment = null;
  }

  filterAgenda() {
    const parseTime = (timeStr: string) => {
      const match = timeStr.match(/(\d+):(\d+)\s+(AM|PM)/i);
      if (!match) return 0;
      let hours = parseInt(match[1]);
      const minutes = parseInt(match[2]);
      if (match[3].toUpperCase() === 'PM' && hours < 12) hours += 12;
      if (match[3].toUpperCase() === 'AM' && hours === 12) hours = 0;
      return hours * 60 + minutes;
    };

    this.filteredAgenda = this.allAppointments
      .filter(apt => apt.date === this.selectedDate)
      .sort((a, b) => parseTime(a.time) - parseTime(b.time));
  }

  selectAppointment(apt: BookedAppointment) {
    this.selectedAppointment = apt;
    this.clinicalNotes = apt.treatmentNotes || '';
  }

  async confirmAppointment(apt: BookedAppointment) {
    if (!apt.id || this.actionLoading) return;

    this.confirmConfig = {
      isOpen: true,
      title: 'Confirm Appointment',
      message: `Are you sure you want to confirm this session with ${apt.patientName}?`,
      confirmText: 'Confirm',
      confirmBtnClass: 'bg-gradient-to-r from-green-500 to-green-600 shadow-green-500/25',
      icon: 'check-circle',
      action: async () => {
        this.actionLoading = true;
        try {
          if (apt.id) {
            await this.bookingService.updateAppointmentStatus(apt.id, 'confirmed');
            if (this.selectedAppointment?.id === apt.id) {
              this.selectedAppointment.status = 'confirmed';
            }
            this.toast.success('Appointment confirmed.', 'Confirmed');
          }
        } catch (error: any) {
          console.error('Error confirming appointment', error);
          this.toast.error(error?.message || 'Failed to confirm appointment.', 'Error');
        } finally {
          this.actionLoading = false;
        }
      }
    };
  }

  async rejectAppointment(apt: BookedAppointment) {
    if (!apt.id || this.actionLoading) return;

    this.confirmConfig = {
      isOpen: true,
      title: 'Reject Appointment',
      message: `Do you want to decline this request from ${apt.patientName}?`,
      confirmText: 'Decline',
      confirmBtnClass: 'bg-gradient-to-r from-red-500 to-red-600 shadow-red-500/25',
      icon: 'alert-circle',
      action: async () => {
        this.actionLoading = true;
        try {
          if (apt.id) {
            // Rejection cancels the appointment, opening the slot back up
            await this.bookingService.updateAppointmentStatus(apt.id, 'cancelled', 'Declined by doctor');
            if (this.selectedAppointment?.id === apt.id) {
              this.selectedAppointment.status = 'cancelled';
            }
            this.toast.info('Appointment declined.', 'Declined');
          }
        } catch (error: any) {
          console.error('Error rejecting appointment', error);
          this.toast.error(error?.message || 'Failed to decline appointment.', 'Error');
        } finally {
          this.actionLoading = false;
        }
      }
    };
  }

  async completeAppointment(apt: BookedAppointment) {
    if (!apt.id || this.actionLoading) return;
    this.completeModalAppointment = apt;
    this.isCompleteModalOpen = true;
    this.prescriptionFiles = [];
    this.prescriptionUploadError = '';
  }

  closeCompleteModal() {
    this.isCompleteModalOpen = false;
    this.completeModalAppointment = null;
    this.prescriptionFiles = [];
    this.prescriptionUploadError = '';
  }

  onPrescriptionFileSelected(event: any) {
    const files: FileList = event.target.files;
    if (!files || files.length === 0) return;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const validation = this.imageUploadService.validatePrescriptionFile(file);
      if (!validation.valid) {
        this.prescriptionUploadError = validation.error || 'Invalid file';
        continue;
      }

      // Max 5 files
      if (this.prescriptionFiles.length >= 5) {
        this.prescriptionUploadError = 'Maximum 5 files allowed.';
        break;
      }

      const preview = file.type.startsWith('image/') ? URL.createObjectURL(file) : '';
      this.prescriptionFiles.push({
        file,
        preview,
        name: file.name,
        type: file.type
      });
      this.prescriptionUploadError = '';
    }

    // Reset file input
    event.target.value = '';
  }

  removePrescriptionFile(index: number) {
    const removed = this.prescriptionFiles.splice(index, 1);
    if (removed[0]?.preview) {
      URL.revokeObjectURL(removed[0].preview);
    }
  }

  async confirmComplete() {
    const apt = this.completeModalAppointment;
    if (!apt?.id || this.actionLoading) return;

    this.actionLoading = true;
    this.isUploadingPrescription = true;

    try {
      // Upload prescription files first (if any) before atomic Firestore update
      let uploadedFiles: { name: string; url: string; type: string }[] = [];
      if (this.prescriptionFiles.length > 0) {
        for (const pf of this.prescriptionFiles) {
          const path = `prescriptions/${apt.id}/${Date.now()}_${pf.name}`;
          const url = await this.imageUploadService.uploadFile(pf.file, path);
          uploadedFiles.push({
            name: pf.name,
            url,
            type: pf.type
          });
        }
      }

      // Atomically save notes, prescriptions, and mark session as completed
      await this.bookingService.completeAppointmentSession(apt.id, {
        treatmentNotes: this.clinicalNotes,
        prescriptionFiles: uploadedFiles.length > 0 ? uploadedFiles : undefined
      });

      if (this.selectedAppointment?.id === apt.id) {
        this.selectedAppointment.status = 'completed';
        this.selectedAppointment.treatmentNotes = this.clinicalNotes;
        if (uploadedFiles.length > 0) {
          this.selectedAppointment.prescription = {
            files: uploadedFiles,
            uploadedAt: new Date()
          };
        }
      }

      this.toast.success('Session marked as completed.', 'Completed');
      this.closeCompleteModal();
    } catch (error: any) {
      console.error('Error completing appointment', error);
      this.prescriptionUploadError = error?.message || 'Failed to complete. Please try again.';
      this.toast.error(this.prescriptionUploadError, 'Error');
    } finally {
      this.actionLoading = false;
      this.isUploadingPrescription = false;
    }
  }

  trackByAptId(_index: number, apt: BookedAppointment): string {
    return apt.id || `${apt.date}-${apt.time}-${apt.patientId}`;
  }

  onPatientImgError(event: Event, index: number) {
    const img = event.target as HTMLImageElement;
    const fallback = this.patientImages[index % this.patientImages.length];
    if (img && img.src !== fallback) {
      img.src = fallback;
    }
  }

  getStatusClass(status: string): string {
    switch (status) {
      case 'confirmed': return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/25';
      case 'pending': return 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/25';
      case 'cancelled': return 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/25';
      case 'completed': return 'bg-sky-500/15 text-sky-600 dark:text-sky-300 border border-sky-500/25';
      default: return 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border border-slate-500/20';
    }
  }

  sendWhatsApp(apt: BookedAppointment, type: 'reminder' | 'chat' = 'chat') {
    if (!apt || !apt.patientPhone) {
      console.error('Patient phone number not available');
      return;
    }

    let message = '';
    if (type === 'reminder') {
      message = `Hello ${apt.patientName}, this is a reminder for your HospitalAthome appointment today at ${apt.time}. Please be on time.`;
    }

    // Clean phone number (remove any non-numeric characters except +)
    const phone = apt.patientPhone.replace(/[^\d+]/g, '');
    const baseUrl = `https://wa.me/${phone}`;
    const url = message ? `${baseUrl}?text=${this.encodeURIComponent(message)}` : baseUrl;
    window.open(url, '_blank');
  }

  getPatientImage(apt: any, index: number): string {
    if (apt.patientImage && !apt.patientImage.includes('ui-avatars.com')) {
      return apt.patientImage;
    }
    return this.patientImages[index % this.patientImages.length];
  }

  encodeURIComponent(str: string): string {
    return encodeURIComponent(str);
  }

  get isDarkMode(): boolean {
    return document.documentElement.classList.contains('dark');
  }

  toggleDarkMode() {
    document.documentElement.classList.toggle('dark');
  }
}
