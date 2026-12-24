import { Component, DestroyRef, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { MockApiService } from '../../../core/services/mock-api.service';
import { BookingService, BookedAppointment } from '../../../core/services/booking.service';
import { AuthService } from '../../../core/services/auth.service';
import { ChatService } from '../../../core/services/chat.service';
import { Observable, combineLatest, map, of } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';

@Component({
  selector: 'app-patient-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, LucideAngularModule],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss'
})
export class DashboardComponent implements OnInit {
  private api = inject(MockApiService);
  private bookingService = inject(BookingService);
  private authService = inject(AuthService);
  private chatService = inject(ChatService);
  private destroyRef = inject(DestroyRef);

  doctors$: Observable<any[]> | null = null;
  upcomingAppointments: BookedAppointment[] = [];
  recentAppointments: BookedAppointment[] = [];
  unreadChatCount = 0;
  private doctorPhoneMap = new Map<string, string>();
  private doctorImageMap = new Map<string, string>();
  patientName = 'Guest';
  userFullName = 'Guest';
  userLocation = '';
  isLoading = true;

  // Search & specialty filter state
  searchQuery = '';
  selectedSpecialty = 'All';
  private cachedSpecKey = '';
  private cachedSpecs: string[] = ['All'];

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
      this.userFullName = user.fullName || 'Guest';
      this.patientName = this.userFullName.split(' ')[0];
      this.userLocation = (user as any)?.city || '';

      const appointments$ = this.bookingService.getPatientAppointments(user.uid);

      // Listen for unread chat count badge on dashboard header icon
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

      // Show only doctors with whom the patient has booked an appointment (same data as before)
      this.doctors$ = combineLatest([this.api.getDoctors(), appointments$]).pipe(
        map(([doctors, appointments]) => {
          this.doctorPhoneMap.clear();
          this.doctorImageMap.clear();
          for (const doc of doctors) {
            const phone = (doc.phone || '').toString().trim();
            const image = (doc.image || '').toString().trim();
            if (doc.id) {
              if (phone) this.doctorPhoneMap.set(doc.id, phone);
              if (image) this.doctorImageMap.set(doc.id, image);
            }
            if (doc.uid) {
              if (phone) this.doctorPhoneMap.set(doc.uid, phone);
              if (image) this.doctorImageMap.set(doc.uid, image);
            }
          }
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
          // Pending & confirmed upcoming sessions whose date & time have not passed yet
          this.upcomingAppointments = appointments
            .filter(apt => (apt.status === 'pending' || apt.status === 'confirmed') && !this.isAppointmentInPast(apt))
            .sort((a, b) => this.parseAppointmentDateTime(a.date, a.time) - this.parseAppointmentDateTime(b.date, b.time));

          // Past completed / cancelled appointments for "Recent appointment" list
          this.recentAppointments = appointments
            .filter(apt => apt.status === 'completed' || apt.status === 'cancelled')
            .sort((a, b) => this.parseAppointmentDateTime(b.date, b.time) - this.parseAppointmentDateTime(a.date, a.time));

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

  get userInitials(): string {
    const parts = (this.userFullName || 'G').trim().split(' ').filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return (parts[0]?.[0] || 'G').toUpperCase();
  }

  get nextAppointment(): BookedAppointment | null {
    return this.upcomingAppointments.length > 0 ? this.upcomingAppointments[0] : null;
  }

  get otherUpcomingAppointments(): BookedAppointment[] {
    return this.upcomingAppointments.length > 1 ? this.upcomingAppointments.slice(1) : [];
  }

  getDoctorImage(doc: any, index: number): string {
    if (doc?.image && !doc.image.includes('ui-avatars.com')) {
      return doc.image;
    }
    return this.doctorImages[index % this.doctorImages.length];
  }

  getAppointmentImage(apt: any, index: number): string {
    if (apt?.doctorImage && !apt.doctorImage.includes('ui-avatars.com')) {
      return apt.doctorImage;
    }
    const mapped = apt?.doctorId ? this.doctorImageMap.get(apt.doctorId) : '';
    if (mapped && !mapped.includes('ui-avatars.com')) {
      return mapped;
    }
    return this.doctorImages[index % this.doctorImages.length];
  }

  getDoctorPhone(apt: BookedAppointment): string {
    return (apt as any)?.doctorPhone || (apt?.doctorId ? this.doctorPhoneMap.get(apt.doctorId) : '') || '';
  }

  private parseAppointmentDateTime(dateStr: string, timeStr?: string): number {
    if (!dateStr) return 0;
    const base = new Date(dateStr + 'T00:00:00');
    if (isNaN(base.getTime())) return 0;
    if (timeStr) {
      const match = timeStr.match(/(\d+):(\d+)\s*(AM|PM)/i);
      if (match) {
        let hours = parseInt(match[1], 10);
        const minutes = parseInt(match[2], 10);
        const period = match[3].toUpperCase();
        if (period === 'PM' && hours < 12) hours += 12;
        if (period === 'AM' && hours === 12) hours = 0;
        base.setHours(hours, minutes, 0, 0);
      }
    }
    return base.getTime();
  }

  private isAppointmentInPast(apt: BookedAppointment): boolean {
    const aptTime = this.parseAppointmentDateTime(apt.date, apt.time);
    if (!aptTime) return false;
    return aptTime < Date.now();
  }

  onDoctorImgError(event: Event, index: number) {
    const img = event.target as HTMLImageElement;
    if (!img) return;
    const fallback = this.doctorImages[index % this.doctorImages.length];
      if (img.src !== fallback && !img.dataset['triedFallback']) {
        img.dataset['triedFallback'] = '1';
        img.src = fallback;
      } else if (!img.dataset['triedAvatar']) {
        img.dataset['triedAvatar'] = '1';
        const label = encodeURIComponent(img.alt || 'Doctor');
        img.src = `https://ui-avatars.com/api/?name=${label}&background=0E93A5&color=fff&size=256`;
      }
    }

    getConsultationFee(doc: any): number {
      const fee = parseFloat(doc?.consultationFee ?? '0');
      return isNaN(fee) ? 0 : fee;
    }

    formatDoctorName(name ?: string): string {
      const clean = (name || 'Doctor').trim();
      return /^dr\.?\s/i.test(clean) ? clean : `Dr. ${clean}`;
    }

    getRelativeDayLabel(dateStr: string): string {
      if (!dateStr) return '';
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const target = new Date(dateStr + 'T00:00:00');
      const diff = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      if (diff === 0) return 'Today';
      if (diff === 1) return 'Tomorrow';
      if (diff > 1) return `In ${diff} days`;
      if (diff === -1) return 'Yesterday';
      return '';
    }

    getUniqueSpecialties(doctors: any[]): string[] {
      const key = doctors.map(d => (d.specialization || '').trim()).join('|');
      if (key === this.cachedSpecKey) return this.cachedSpecs;
      this.cachedSpecKey = key;
      const set = new Set<string>();
      for (const d of doctors) {
        const s = (d.specialization || '').trim();
        if (s) set.add(s);
      }
      this.cachedSpecs = ['All', ...Array.from(set)];
      return this.cachedSpecs;
    }

    filterDoctors(doctors: any[]): any[] {
      const q = this.searchQuery.trim().toLowerCase();
      return doctors.filter(doc => {
        const spec = (doc.specialization || '').trim();
        const specOk = this.selectedSpecialty === 'All' || spec.toLowerCase() === this.selectedSpecialty.toLowerCase();
        if (!specOk) return false;
        if (!q) return true;
        return (doc.fullName || '').toLowerCase().includes(q) || spec.toLowerCase().includes(q);
      });
    }

    trackBySpec(_index: number, spec: string): string {
      return spec;
    }

    trackByDocId(_index: number, doc: any): string {
      return doc.id || doc.uid || doc.fullName;
    }

    trackByAptId(_index: number, apt: BookedAppointment): string {
      return apt.id || `${apt.date}-${apt.time}-${apt.doctorId}`;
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
