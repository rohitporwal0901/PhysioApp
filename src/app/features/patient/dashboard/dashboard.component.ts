import { Component, DestroyRef, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { MockApiService } from '../../../core/services/mock-api.service';
import { BookingService, BookedAppointment } from '../../../core/services/booking.service';
import { AuthService } from '../../../core/services/auth.service';
import { Observable, combineLatest, map, of } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';

@Component({
  selector: 'app-patient-dashboard',
  standalone: true,
  imports: [CommonModule, RouterModule, LucideAngularModule],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss'
})
export class DashboardComponent implements OnInit {
  private api = inject(MockApiService);
  private bookingService = inject(BookingService);
  private authService = inject(AuthService);
  private destroyRef = inject(DestroyRef);

  doctors$: Observable<any[]> | null = null;
  upcomingAppointments: BookedAppointment[] = [];
  patientName = 'Guest';
  isLoading = true;

  // Unsplash doctor profile image collection
  private doctorImages = [
    'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1537368910025-700350fe46c7?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1559839734-2b71f1536783?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1594824476967-48c8b964273f?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1622253692010-333f2da6031d?q=80&w=400&auto=format&fit=crop'
  ];

  ngOnInit() {
    const user = this.authService.currentUser;
    if (user) {
      this.patientName = user.fullName.split(' ')[0];

      const appointments$ = this.bookingService.getPatientAppointments(user.uid);

      // Show only doctors with whom the patient has booked an appointment
      this.doctors$ = combineLatest([this.api.getDoctors(), appointments$]).pipe(
        map(([doctors, appointments]) => {
          const bookedDoctorIds = new Set(
            appointments
              .map(apt => apt.doctorId)
              .filter((id): id is string => !!id)
          );
          return doctors.filter(doc => bookedDoctorIds.has(doc.id) || bookedDoctorIds.has(doc.uid));
        })
      );

      // Get real-time appointments from Firestore
      appointments$
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(appointments => {
          // Show both pending (awaiting doctor confirmation) and confirmed upcoming sessions
          this.upcomingAppointments = appointments
            .filter(apt => apt.status === 'pending' || apt.status === 'confirmed')
            .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
          this.isLoading = false;
        });
    } else {
      this.doctors$ = of([]);
      this.isLoading = false;
    }
  }

  get greeting(): string {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good Morning';
    if (hour < 17) return 'Good Afternoon';
    return 'Good Evening';
  }

  get confirmedCount(): number {
    return this.upcomingAppointments.filter(apt => apt.status === 'confirmed').length;
  }

  get pendingCount(): number {
    return this.upcomingAppointments.filter(apt => apt.status === 'pending').length;
  }

  getStatusClass(status: string): string {
    switch (status) {
      case 'confirmed': return 'bg-emerald-500/15 text-emerald-700 border border-emerald-500/25 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-400/25';
      case 'pending': return 'bg-amber-500/15 text-amber-700 border border-amber-500/25 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-400/25';
      case 'cancelled': return 'bg-red-500/15 text-red-700 border border-red-500/25 dark:bg-red-500/15 dark:text-red-300 dark:border-red-400/25';
      case 'completed': return 'bg-sky-500/15 text-sky-700 border border-sky-500/25 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-400/25';
      default: return 'bg-slate-500/15 text-slate-700 border border-slate-500/20 dark:bg-slate-500/20 dark:text-slate-300 dark:border-slate-500/25';
    }
  }

  getDoctorImage(doc: any, index: number): string {
    if (doc.image && !doc.image.includes('ui-avatars.com')) {
      return doc.image;
    }
    return this.doctorImages[index % this.doctorImages.length];
  }

  encodeURIComponent(str: string): string {
    return encodeURIComponent(str);
  }
}
