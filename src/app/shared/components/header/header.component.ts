import { Component, DestroyRef, EventEmitter, inject, Input, OnInit, Output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { LucideAngularModule } from 'lucide-angular';
import { AuthService } from '../../../core/services/auth.service';
import { MockApiService } from '../../../core/services/mock-api.service';
import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  templateUrl: './header.component.html',
  styleUrl: './header.component.scss'
})
export class HeaderComponent implements OnInit {
  private authService = inject(AuthService);
  private mockApi = inject(MockApiService);
  private toast = inject(ToastService);
  private destroyRef = inject(DestroyRef);

  @Input() pageTitle: string = 'Dashboard';
  @Input() showMenuButton: boolean = true;
  @Output() toggleMenu = new EventEmitter<void>();

  isDarkMode: boolean = false;
  isDoctor: boolean = false;
  isAvailable: boolean = true;
  isTogglingAvailability: boolean = false;
  private doctorUid: string = '';

  ngOnInit() {
    this.isDarkMode = document.documentElement.classList.contains('dark');
    this.authService.currentUser$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(user => {
        if (user && user.role === 'doctor') {
          this.isDoctor = true;
          this.doctorUid = user.uid;
          this.isAvailable = user.available ?? (user as any).isAvailable ?? true;
        } else {
          this.isDoctor = false;
          this.doctorUid = '';
        }
      });
  }

  toggleDarkMode() {
    this.isDarkMode = !this.isDarkMode;
    if (this.isDarkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  }

  async toggleAvailability() {
    if (!this.doctorUid || this.isTogglingAvailability) return;
    const prev = this.isAvailable;
    this.isAvailable = !prev;
    this.isTogglingAvailability = true;

    try {
      await this.mockApi.toggleDoctorAvailability(this.doctorUid);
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
