import { Component, DestroyRef, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { MockApiService } from '../../../core/services/mock-api.service';
import { BookingService, BookedAppointment, getLocalDateString } from '../../../core/services/booking.service';
import { AuthService } from '../../../core/services/auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { ChatService } from '../../../core/services/chat.service';
import { Observable, of } from 'rxjs';
import { map } from 'rxjs/operators';

@Component({
  selector: 'app-doctor-dashboard',
  standalone: true,
  imports: [CommonModule, RouterModule, LucideAngularModule, FormsModule],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss'
})
export class DashboardComponent implements OnInit {
  private api = inject(MockApiService);
  private bookingService = inject(BookingService);
  private authService = inject(AuthService);
  private toast = inject(ToastService);
  private chatService = inject(ChatService);
  private destroyRef = inject(DestroyRef);

  isAvailable = true;
  isTogglingAvailability = false;
  unreadChatCount = 0;
  private doctorUid = '';

  appointments: BookedAppointment[] = [];
  filteredAppointments: BookedAppointment[] = [];
  selectedDate: string = getLocalDateString();
  private prevDate: string = this.selectedDate;
  patientsCount$: Observable<number> = of(0);
  todayDate = new Date();
  isLoading = true;

  stats = {
    todayPatients: 0,
    pendingConfirmations: 0,
    totalPatients: 0,
    activeSessions: 0
  };

  ngOnInit() {
    this.authService.currentUser$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(u => {
        if (u && u.role === 'doctor') {
          this.doctorUid = u.uid;
          this.isAvailable = u.available ?? (u as any).isAvailable ?? true;
        }
      });

    const user = this.authService.currentUser;
    if (user && user.role === 'doctor') {
      this.bookingService.getDoctorAppointments(user.uid)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(apts => {
          this.appointments = apts;
          this.updateStats(apts);
          this.filterAppointments();
          this.isLoading = false;
        });

      this.chatService.listenUserRooms(user.uid)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: rooms => {
            this.unreadChatCount = rooms.reduce(
              (sum, r) => sum + (r.unreadCounts?.[user.uid] || 0),
              0
            );
          },
          error: () => {
            this.unreadChatCount = 0;
          }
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
    this.filterAppointments();
  }

  private filterAppointments() {
    this.filteredAppointments = this.appointments
      .filter(apt => apt.date === this.selectedDate)
      .sort((a, b) => this.parseTime(a.time) - this.parseTime(b.time));
  }

  private parseTime(timeStr: string) {
    const match = timeStr.match(/(\d+):(\d+)\s+(AM|PM)/i);
    if (!match) return 0;
    let hours = parseInt(match[1]);
    const minutes = parseInt(match[2]);
    if (match[3].toUpperCase() === 'PM' && hours < 12) hours += 12;
    if (match[3].toUpperCase() === 'AM' && hours === 12) hours = 0;
    return hours * 60 + minutes;
  }

  private updateStats(apts: BookedAppointment[]) {
    const todayStr = getLocalDateString();
    
    this.stats.todayPatients = apts.filter(a => a.date === todayStr && a.status === 'confirmed').length;
    this.stats.pendingConfirmations = apts.filter(a => a.status === 'pending').length;
    this.stats.activeSessions = apts.filter(a => a.status === 'confirmed').length;
    
    // Total unique patients
    this.stats.totalPatients = new Set(apts.map(a => a.patientId)).size;
  }

  get doctorFirstName(): string {
    const full = (this.authService.currentUser?.fullName || 'Doctor').trim();
    const cleaned = full.replace(/^dr\.?\s+/i, '');
    return cleaned.split(' ')[0] || 'Doctor';
  }

  get greeting(): string {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good Morning';
    if (hour < 17) return 'Good Afternoon';
    return 'Good Evening';
  }

  trackByAptId(_index: number, apt: BookedAppointment): string {
    return apt.id || `${apt.date}-${apt.time}-${apt.patientId}`;
  }

  getStatusClass(status: string): string {
    switch (status.toLowerCase()) {
      case 'confirmed': return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/25';
      case 'pending': return 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/25';
      case 'cancelled': return 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/25';
      case 'completed': return 'bg-sky-500/15 text-sky-600 dark:text-sky-300 border border-sky-500/25';
      default: return 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border border-slate-500/20';
    }
  }

  get isDarkMode(): boolean {
    return document.documentElement.classList.contains('dark');
  }

  toggleDarkMode() {
    document.documentElement.classList.toggle('dark');
  }

  async toggleAvailability() {
    if (!this.doctorUid || this.isTogglingAvailability) return;
    const prev = this.isAvailable;
    this.isAvailable = !prev;
    this.isTogglingAvailability = true;

    try {
      await this.api.toggleDoctorAvailability(this.doctorUid);
      this.toast.success(
        this.isAvailable
          ? 'You are now Online and available for bookings.'
          : 'You are now Offline. New bookings are paused.',
        this.isAvailable ? 'Online' : 'Offline'
      );
    } catch {
      this.isAvailable = prev;
      this.toast.error('Failed to update availability. Please try again.');
    } finally {
      this.isTogglingAvailability = false;
    }
  }
}
