import { Component, DestroyRef, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { FormsModule } from '@angular/forms';
import { BookingService, BookedAppointment } from '../../../core/services/booking.service';
import { AuthService } from '../../../core/services/auth.service';

import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'app-my-sessions',
  standalone: true,
  imports: [CommonModule, RouterModule, LucideAngularModule, FormsModule],
  templateUrl: './my-sessions.component.html',
  styleUrl: './my-sessions.component.scss'
})
export class MySessionsComponent implements OnInit {
  private bookingService = inject(BookingService);
  private authService = inject(AuthService);
  private toast = inject(ToastService);
  private destroyRef = inject(DestroyRef);

  upcomingSessions: BookedAppointment[] = [];
  pastSessions: BookedAppointment[] = [];
  activeTab: 'upcoming' | 'past' = 'upcoming';
  isLoading = true;

  // Feedback Modal State
  isFeedbackModalOpen = false;
  selectedSessionForFeedback: BookedAppointment | null = null;
  feedbackRating = 5;
  feedbackComment = '';
  isSubmittingFeedback = false;

  // Prescription Modal State
  selectedPrescriptionSession: BookedAppointment | null = null;
  activePreviewFile: { name: string; url: string; type: string } | null = null;
  isPrescriptionModalOpen = false;

  private doctorImages = [
    'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1537368910025-700350fe46c7?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1559839734-2b71f1536783?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1594824476967-48c8b964273f?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1622253692010-333f2da6031d?q=80&w=400&auto=format&fit=crop'
  ];

  ngOnInit() {
    const user = this.authService.currentUser;
    if (user && user.role === 'patient') {
      this.bookingService.getPatientAppointments(user.uid)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(appointments => {
          this.upcomingSessions = appointments
            .filter(apt => apt.status === 'pending' || apt.status === 'confirmed')
            .sort((a, b) => this.compareDateTime(a, b));

          this.pastSessions = appointments
            .filter(apt => apt.status === 'completed' || apt.status === 'cancelled')
            .sort((a, b) => this.compareDateTime(b, a));

          this.isLoading = false;
        });
    }
  }

  private compareDateTime(a: BookedAppointment, b: BookedAppointment): number {
    const dateA = new Date(a.date + 'T00:00:00');
    const dateB = new Date(b.date + 'T00:00:00');
    if (dateA.getTime() !== dateB.getTime()) return dateA.getTime() - dateB.getTime();
    return this.parseTime(a.time) - this.parseTime(b.time);
  }

  private parseTime(timeStr: string): number {
    if (!timeStr) return 0;
    const match = timeStr.match(/(\d+):(\d+)\s*(AM|PM)/i);
    if (!match) return 0;
    let hours = parseInt(match[1], 10);
    const minutes = parseInt(match[2], 10);
    const period = match[3].toUpperCase();
    if (period === 'PM' && hours < 12) hours += 12;
    if (period === 'AM' && hours === 12) hours = 0;
    return hours * 60 + minutes;
  }

  isSessionExpired(session: BookedAppointment): boolean {
    if (session.status !== 'pending' && session.status !== 'confirmed') return false;
    if (!session.date) return false;
    const sessionDate = new Date(session.date + 'T00:00:00');
    if (isNaN(sessionDate.getTime())) return false;
    if (session.time) {
      const totalMinutes = this.parseTime(session.time);
      sessionDate.setHours(Math.floor(totalMinutes / 60), totalMinutes % 60, 0, 0);
    }
    return sessionDate.getTime() < Date.now();
  }

  getDoctorImage(session: any, index: number): string {
    if (session.doctorImage && !session.doctorImage.includes('ui-avatars.com')) return session.doctorImage;
    return this.doctorImages[index % this.doctorImages.length];
  }

  onDoctorImgError(event: Event, index: number) {
    const img = event.target as HTMLImageElement;
    const fallback = this.doctorImages[index % this.doctorImages.length];
    if (img && img.src !== fallback) {
      img.src = fallback;
    }
  }

  formatDoctorName(name?: string): string {
    const clean = (name || 'Doctor').trim();
    return /^dr\.?\s/i.test(clean) ? clean : `Dr. ${clean}`;
  }

  trackBySessionId(_index: number, session: BookedAppointment): string {
    return session.id || `${session.date}-${session.time}-${session.doctorId}`;
  }

  // ═══════════════════════════════════════
  //  FEEDBACK MANAGEMENT
  // ═══════════════════════════════════════

  openFeedbackModal(session: BookedAppointment) {
    this.selectedSessionForFeedback = session;
    this.isFeedbackModalOpen = true;
    this.feedbackRating = 5;
    this.feedbackComment = '';
  }

  closeFeedbackModal() {
    this.isFeedbackModalOpen = false;
    this.selectedSessionForFeedback = null;
  }

  async submitFeedback() {
    if (!this.selectedSessionForFeedback?.id) return;
    this.isSubmittingFeedback = true;
    try {
      await this.bookingService.updateFeedback(this.selectedSessionForFeedback.id, {
        rating: this.feedbackRating,
        comment: this.feedbackComment
      });
      this.selectedSessionForFeedback.feedback = {
        rating: this.feedbackRating,
        comment: this.feedbackComment,
        createdAt: new Date()
      };
      this.toast.success('Thank you for your valuable feedback!', 'Feedback Submitted');
      this.closeFeedbackModal();
    } catch (error) {
      console.error('Feedback error:', error);
      this.toast.error('Failed to submit feedback. Please try again.', 'Error');
    } finally {
      this.isSubmittingFeedback = false;
    }
  }

  // ═══════════════════════════════════════
  //  PRESCRIPTION VIEW & DOWNLOAD
  // ═══════════════════════════════════════

  openPrescriptionModal(session: BookedAppointment, fileToPreview?: { name: string; url: string; type: string }) {
    if (session.prescription?.files && session.prescription.files.length > 0) {
      this.selectedPrescriptionSession = session;
      this.activePreviewFile = fileToPreview || session.prescription.files[0];
      this.isPrescriptionModalOpen = true;
    }
  }

  closePrescriptionModal() {
    this.isPrescriptionModalOpen = false;
    this.selectedPrescriptionSession = null;
    this.activePreviewFile = null;
  }

  selectPreviewFile(file: { name: string; url: string; type: string }) {
    this.activePreviewFile = file;
  }

  async downloadPrescriptionFile(file: { name: string; url: string; type: string }, event?: Event) {
    if (event) event.stopPropagation();
    try {
      this.toast.info('Downloading file...', 'Prescription');
      const response = await fetch(file.url);
      const blob = await response.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = file.name || 'Prescription';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
      this.toast.success('Download completed.', 'Success');
    } catch (e) {
      console.warn('Direct fetch download failed, fallback to direct open:', e);
      window.open(file.url, '_blank');
    }
  }

  get isDarkMode(): boolean {
    return document.documentElement.classList.contains('dark');
  }

  toggleDarkMode() {
    document.documentElement.classList.toggle('dark');
  }
}
