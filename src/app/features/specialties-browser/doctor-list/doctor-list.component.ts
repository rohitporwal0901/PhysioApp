import { Component, inject, OnInit, OnDestroy, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { Subject, switchMap, map, takeUntil } from 'rxjs';
import { MockApiService } from '../../../core/services/mock-api.service';

interface FilterOption {
  label: string;
  value: string;
}

@Component({
  selector: 'app-doctor-list',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, LucideAngularModule],
  template: `
    <div class="min-h-screen lg:h-screen lg:flex lg:flex-col lg:overflow-hidden bg-[#F4FAFA] pb-16 lg:pb-0 overflow-x-hidden">
      <!-- Background orbs -->
      <div class="fixed inset-0 pointer-events-none opacity-40">
        <div class="absolute top-[-10%] right-[-5%] w-[40rem] h-[40rem] bg-[#17A5B6]/15 rounded-full blur-[100px]"></div>
        <div class="absolute bottom-[-5%] left-[-10%] w-[35rem] h-[35rem] bg-emerald-100 rounded-full blur-[100px]"></div>
      </div>

      <!-- Sticky App Header -->
      <header class="sticky top-0 z-40 bg-white/95 backdrop-blur-xl border-b border-[#D4EBEF]">
        <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <a routerLink="/specialties" aria-label="Back to Specialties"
               class="w-9 h-9 rounded-xl bg-[#EAF4F5] border border-[#C6E6EB] flex items-center justify-center text-[#0A6073] hover:bg-[#0E93A5] hover:text-white transition-colors flex-shrink-0">
              <i-lucide name="arrow-left" class="w-4 h-4"></i-lucide>
            </a>
            <a routerLink="/" class="flex items-center gap-2 flex-shrink-0">
              <img src="assets/hospital-athome-logo.jpg" alt="HospitalAthome" class="w-8 h-8 rounded-lg object-cover shadow-xs" />
              <span class="text-lg font-extrabold text-slate-900 font-heading tracking-tight">
                Hospital<span class="text-[#0E93A5]">Athome</span>
              </span>
            </a>
          </div>

          <!-- Header Search (Desktop) -->
          <div class="hidden md:flex flex-1 max-w-md mx-4">
            <div class="flex items-center w-full px-3.5 py-2 bg-[#F4FAFA] border border-[#D4EBEF] rounded-full focus-within:border-[#0E93A5] focus-within:bg-white transition-all">
              <i-lucide name="search" class="w-4 h-4 text-slate-400 flex-shrink-0 mr-2.5"></i-lucide>
              <input type="text"
                     [(ngModel)]="searchQuery"
                     (ngModelChange)="applyFilters()"
                     placeholder="Search doctors, qualifications, clinic, city..."
                     class="w-full text-sm bg-transparent text-slate-800 placeholder:text-slate-400 focus:outline-none" />
              <button *ngIf="searchQuery"
                      (click)="searchQuery = ''; applyFilters()"
                      type="button"
                      aria-label="Clear search"
                      class="ml-2 text-slate-400 hover:text-slate-600 flex-shrink-0">
                <i-lucide name="x" class="w-3.5 h-3.5"></i-lucide>
              </button>
            </div>
          </div>

          <a routerLink="/specialties"
             class="px-4 py-2 rounded-full bg-[#EAF4F5] text-[#0A6073] hover:bg-[#D5ECEF] text-xs font-extrabold transition-colors flex items-center gap-1.5 flex-shrink-0">
            <i-lucide name="layout-grid" class="w-3.5 h-3.5"></i-lucide>
            <span>Specialties</span>
          </a>
        </div>
      </header>

      <div class="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-5 md:pt-6 relative z-10 lg:flex-1 lg:min-h-0 lg:flex lg:flex-col">
        <!-- Breadcrumbs -->
        <nav class="flex flex-wrap items-center mb-3 md:mb-5 text-[10px] sm:text-[11px] uppercase tracking-widest font-black text-slate-400 reveal-header">
          <a routerLink="/" class="hover:text-[#0E93A5] transition-colors">Home</a>
          <span class="mx-2 sm:mx-2.5 text-slate-300">/</span>
          <a routerLink="/specialties" class="hover:text-[#0E93A5] transition-colors">Specialties</a>
          <ng-container *ngIf="selectedSpecialty">
            <span class="mx-2 sm:mx-2.5 text-slate-300">/</span>
            <span class="text-[#0A6073] bg-[#EAF4F5] px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-full">{{ selectedSpecialty }}</span>
          </ng-container>
        </nav>

        <!-- Mobile Search Bar -->
        <div class="md:hidden mb-4">
          <div class="relative flex items-center w-full bg-white border border-[#D4EBEF] rounded-2xl px-3.5 py-2.5 shadow-sm focus-within:border-[#0E93A5] transition-colors">
            <i-lucide name="search" class="w-4 h-4 text-slate-400 flex-shrink-0 mr-2.5"></i-lucide>
            <input type="text"
                   [(ngModel)]="searchQuery"
                   (ngModelChange)="applyFilters()"
                   placeholder="Search doctors, clinic, city..."
                   class="w-full text-sm bg-transparent text-slate-800 placeholder:text-slate-400 focus:outline-none" />
            <button *ngIf="searchQuery"
                    (click)="searchQuery = ''; applyFilters()"
                    type="button"
                    class="ml-2 text-slate-400 hover:text-slate-600 flex-shrink-0">
              <i-lucide name="x" class="w-4 h-4"></i-lucide>
            </button>
          </div>
        </div>

        <!-- Main 2-Column Layout: Left Filters Sidebar + Right Doctor Results -->
        <div class="flex flex-col lg:flex-row gap-6 lg:gap-8 items-start lg:items-stretch lg:flex-1 lg:min-h-0 lg:pb-6">

          <!-- LEFT SIDEBAR FILTERS (Desktop lg+) -->
          <aside class="hidden lg:flex lg:flex-col w-72 flex-shrink-0 bg-white rounded-3xl border border-[#D4EBEF] shadow-sm overflow-hidden lg:max-h-full">
            <div class="px-5 py-4 border-b border-[#EAF4F5] flex items-center justify-between">
              <div class="flex items-center gap-2">
                <i-lucide name="filter" class="w-4 h-4 text-[#0E93A5]"></i-lucide>
                <h2 class="text-base font-black text-slate-900 font-heading">Filters</h2>
                <span *ngIf="activeFilterCount > 0"
                      class="px-2 py-0.5 text-[10px] font-extrabold rounded-full bg-[#EAF4F5] text-[#0A6073]">
                  {{ activeFilterCount }}
                </span>
              </div>
              <button *ngIf="activeFilterCount > 0"
                      (click)="clearAllFilters()"
                      type="button"
                      class="text-xs font-extrabold text-[#0E93A5] hover:text-[#0A6073] transition-colors">
                Clear All
              </button>
            </div>

            <div class="p-5 space-y-5 flex-1 overflow-y-auto custom-scrollbar">
              <!-- City / Location Filter -->
              <div *ngIf="availableCities.length > 0" class="pb-4 border-b border-slate-100">
                <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-800 mb-3">Location / City</h3>
                <div class="space-y-2">
                  <label *ngFor="let city of availableCities"
                         class="flex items-center justify-between gap-2 cursor-pointer group">
                    <span class="flex items-center gap-2.5 text-sm text-slate-700 group-hover:text-slate-900">
                      <input type="checkbox"
                             [checked]="selectedCities.includes(city.name)"
                             (change)="toggleSelection(selectedCities, city.name)"
                             class="filter-checkbox" />
                      <span class="font-medium">{{ city.name }}</span>
                    </span>
                    <span class="text-[11px] font-bold text-slate-400">({{ city.count }})</span>
                  </label>
                </div>
              </div>

              <!-- Mode of Consult -->
              <div class="pb-4 border-b border-slate-100">
                <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-800 mb-3">Mode of Consult</h3>
                <div class="space-y-2">
                  <label *ngFor="let mode of modeOptions"
                         class="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer group">
                    <input type="checkbox"
                           [checked]="selectedModes.includes(mode.value)"
                           (change)="toggleSelection(selectedModes, mode.value)"
                           class="filter-checkbox" />
                    <span class="font-medium group-hover:text-slate-900">{{ mode.label }}</span>
                  </label>
                </div>
              </div>

              <!-- Experience (In Years) -->
              <div class="pb-4 border-b border-slate-100">
                <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-800 mb-3">Experience (In Years)</h3>
                <div class="space-y-2">
                  <label *ngFor="let exp of experienceOptions"
                         class="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer group">
                    <input type="checkbox"
                           [checked]="selectedExpRanges.includes(exp.value)"
                           (change)="toggleSelection(selectedExpRanges, exp.value)"
                           class="filter-checkbox" />
                    <span class="font-medium group-hover:text-slate-900">{{ exp.label }}</span>
                  </label>
                </div>
              </div>

              <!-- Fees (In Rupees) -->
              <div class="pb-4 border-b border-slate-100">
                <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-800 mb-3">Fees (In Rupees)</h3>
                <div class="space-y-2">
                  <label *ngFor="let fee of feeOptions"
                         class="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer group">
                    <input type="checkbox"
                           [checked]="selectedFeeRanges.includes(fee.value)"
                           (change)="toggleSelection(selectedFeeRanges, fee.value)"
                           class="filter-checkbox" />
                    <span class="font-medium group-hover:text-slate-900">{{ fee.label }}</span>
                  </label>
                </div>
              </div>

              <!-- Availability & Rating -->
              <div>
                <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-800 mb-3">Availability & Rating</h3>
                <div class="space-y-2.5">
                  <label class="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer group">
                    <input type="checkbox"
                           [(ngModel)]="onlyAvailable"
                           (ngModelChange)="applyFilters()"
                           class="filter-checkbox" />
                    <span class="font-medium group-hover:text-slate-900">Available Today</span>
                  </label>
                  <label class="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer group">
                    <input type="checkbox"
                           [(ngModel)]="onlyTopRated"
                           (ngModelChange)="applyFilters()"
                           class="filter-checkbox" />
                    <span class="font-medium group-hover:text-slate-900 flex items-center gap-1">
                      4.5+ Rated
                      <i-lucide name="star" class="w-3.5 h-3.5 text-amber-400 fill-current"></i-lucide>
                    </span>
                  </label>
                </div>
              </div>
            </div>
          </aside>

          <!-- RIGHT MAIN CONTENT -->
          <main class="flex-1 min-w-0 w-full lg:flex lg:flex-col lg:min-h-0">
            <!-- Title + Sort Row -->
            <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-4 reveal-header">
              <div>
                <h1 class="text-2xl sm:text-3xl lg:text-4xl font-black text-slate-900 font-heading tracking-tight leading-tight">
                  Our <span class="bg-clip-text text-transparent bg-gradient-to-r from-[#0E93A5] to-[#10B981]">{{ selectedSpecialty || 'Medical' }}</span> Specialists
                </h1>
                <p class="text-slate-500 text-xs sm:text-sm font-semibold mt-1" *ngIf="!loading">
                  ({{ filteredDoctors.length }} {{ filteredDoctors.length === 1 ? 'doctor' : 'doctors' }} available)
                </p>
              </div>

              <!-- Mobile Filter Trigger + Sort Dropdown -->
              <div class="flex items-center gap-2.5 self-start sm:self-auto w-full sm:w-auto">
                <button type="button"
                        (click)="mobileFiltersOpen = true"
                        class="lg:hidden flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-[#D4EBEF] text-xs font-extrabold text-[#0A6073] shadow-xs hover:border-[#0E93A5] transition-colors">
                  <i-lucide name="filter" class="w-3.5 h-3.5 text-[#0E93A5]"></i-lucide>
                  <span>Filters</span>
                  <span *ngIf="activeFilterCount > 0"
                        class="px-1.5 py-0.5 text-[10px] rounded-full bg-[#0E93A5] text-white">
                    {{ activeFilterCount }}
                  </span>
                </button>

                <div class="relative flex-1 sm:flex-initial">
                  <select [(ngModel)]="sortBy"
                          (ngModelChange)="applyFilters()"
                          aria-label="Sort doctors"
                          class="w-full sm:w-52 appearance-none bg-white border border-[#D4EBEF] rounded-xl pl-3.5 pr-9 py-2.5 text-xs sm:text-sm font-bold text-slate-700 focus:outline-none focus:border-[#0E93A5] shadow-xs cursor-pointer">
                    <option value="relevance">Sort: Relevance</option>
                    <option value="experience_desc">Experience: High to Low</option>
                    <option value="fee_asc">Fees: Low to High</option>
                    <option value="fee_desc">Fees: High to Low</option>
                    <option value="rating_desc">Rating: High to Low</option>
                  </select>
                  <i-lucide name="chevron-down" class="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"></i-lucide>
                </div>
              </div>
            </div>

            <!-- Active Filter Chips -->
            <div *ngIf="activeChips.length > 0" class="flex flex-wrap items-center gap-2 mb-5">
              <button *ngFor="let chip of activeChips"
                      (click)="removeChip(chip)"
                      type="button"
                      class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EAF4F5] border border-[#C6E6EB] text-xs font-bold text-[#0A6073] hover:bg-[#D5ECEF] transition-colors">
                <span>{{ chip.label }}</span>
                <i-lucide name="x" class="w-3 h-3"></i-lucide>
              </button>
              <button (click)="clearAllFilters()"
                      type="button"
                      class="text-xs font-extrabold text-[#0E93A5] hover:text-[#0A6073] px-2 py-1">
                Clear All
              </button>
            </div>

            <!-- Scrollable Doctor Results Area (Desktop) -->
            <div class="lg:flex-1 lg:overflow-y-auto lg:pr-2 custom-scrollbar lg:pb-4">
            <!-- Loading Skeleton -->
            <div *ngIf="loading" class="space-y-4">
              <div *ngFor="let i of [1,2,3]" class="bg-white rounded-3xl p-5 border border-[#D4EBEF] shadow-xs flex flex-col sm:flex-row gap-4">
                <div class="w-24 h-24 rounded-2xl bg-slate-100 shimmer flex-shrink-0"></div>
                <div class="flex-1 space-y-2.5">
                  <div class="h-5 w-48 rounded-lg bg-slate-100 shimmer"></div>
                  <div class="h-3.5 w-32 rounded bg-emerald-50 shimmer"></div>
                  <div class="h-3.5 w-64 rounded bg-slate-100 shimmer"></div>
                  <div class="h-3.5 w-44 rounded bg-slate-50 shimmer"></div>
                </div>
                <div class="sm:w-44 flex sm:flex-col justify-between sm:items-end gap-3">
                  <div class="h-6 w-16 rounded-lg bg-slate-100 shimmer"></div>
                  <div class="h-11 w-full rounded-full bg-emerald-50 shimmer"></div>
                </div>
              </div>
            </div>

            <!-- Empty State: No doctors in specialty at all -->
            <div *ngIf="!loading && allDoctors.length === 0"
                 class="py-14 md:py-20 text-center bg-white/80 backdrop-blur-xl rounded-3xl border-2 border-dashed border-[#C6E6EB] px-6">
              <div class="w-16 h-16 md:w-20 md:h-20 bg-[#EAF4F5] rounded-full flex items-center justify-center mx-auto mb-4 md:mb-6">
                <i-lucide name="user-search" class="w-8 h-8 md:w-10 md:h-10 text-[#0E93A5]"></i-lucide>
              </div>
              <h3 class="text-lg md:text-xl font-bold text-slate-800 mb-2">No specialists available</h3>
              <p class="text-slate-500 text-sm md:text-base max-w-md mx-auto">
                We're currently updating our roster for {{ selectedSpecialty || 'this specialty' }}. Check back soon!
              </p>
              <button routerLink="/specialties"
                      class="mt-6 btn-book !w-auto px-7 mx-auto">
                Explore Other Specialties
              </button>
            </div>

            <!-- Empty State: Filters matched 0 doctors -->
            <div *ngIf="!loading && allDoctors.length > 0 && filteredDoctors.length === 0"
                 class="py-14 text-center bg-white rounded-3xl border border-[#D4EBEF] px-6 shadow-xs">
              <div class="w-16 h-16 bg-[#EAF4F5] rounded-full flex items-center justify-center mx-auto mb-4">
                <i-lucide name="search-x" class="w-8 h-8 text-[#0E93A5]"></i-lucide>
              </div>
              <h3 class="text-lg font-bold text-slate-800 mb-1.5">No doctors match your filters</h3>
              <p class="text-slate-500 text-sm max-w-md mx-auto">
                Try adjusting or clearing some filters to see all {{ allDoctors.length }} available specialists.
              </p>
              <button (click)="clearAllFilters()"
                      type="button"
                      class="mt-5 btn-book !w-auto px-6 mx-auto">
                Clear All Filters
              </button>
            </div>

            <!-- HORIZONTAL DOCTOR CARDS LIST -->
            <div *ngIf="!loading && filteredDoctors.length > 0" class="space-y-4">
              <div *ngFor="let doc of filteredDoctors; let i = index"
                   (click)="viewProfile(doc)"
                   class="doctor-list-card group"
                   [style.animation-delay]="i * 50 + 'ms'"
                   [class.opacity-75]="!doc.available">

                <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-6">
                  <!-- Left + Middle Info -->
                  <div class="flex-1 min-w-0">
                    <div class="flex items-start gap-3.5 sm:gap-4">
                      <!-- Avatar -->
                      <div class="relative w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden flex-shrink-0 bg-[#EAF4F5] border border-[#D4EBEF]">
                        <img [src]="getDoctorImage(doc, i)"
                             class="w-full h-full object-cover object-top group-hover:scale-105 transition-transform duration-500"
                             [alt]="doc.fullName">
                        <span [class]="doc.available ? 'bg-emerald-500' : 'bg-slate-400'"
                              class="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full ring-2 ring-white shadow-sm"></span>
                      </div>

                      <!-- Top Doctor Identity -->
                      <div class="min-w-0 flex-1">
                        <!-- Badges Row -->
                        <div class="flex flex-wrap items-center gap-1.5 mb-1">
                          <span class="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-[#0A6073] bg-[#EAF4F5] px-2 py-0.5 rounded-full border border-[#C6E6EB]">
                            <i-lucide name="badge-check" class="w-3 h-3 text-[#0E93A5]"></i-lucide>
                            Verified
                          </span>
                          <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold"
                                [ngClass]="doc.available ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-500'">
                            {{ doc.available ? 'Available' : 'Booked' }}
                          </span>
                        </div>

                        <h3 class="text-base sm:text-lg font-black text-slate-900 font-heading leading-snug group-hover:text-[#0E93A5] transition-colors truncate">
                          {{ doc.fullName }}
                        </h3>

                        <p class="text-xs sm:text-sm font-semibold text-slate-600 mt-0.5 truncate">
                          {{ doc.specialization || selectedSpecialty || 'Specialist' }}
                        </p>

                        <!-- Experience & Qualifications -->
                        <p class="text-[11px] sm:text-xs font-extrabold text-[#0A6073] uppercase tracking-wide mt-1 truncate">
                          {{ doc.experience ?? 5 }} Yrs Exp
                          <ng-container *ngIf="doc.degreeFull || doc.qualification">
                            • {{ doc.degreeFull || doc.qualification }}
                          </ng-container>
                        </p>

                        <!-- Desktop Location & Rating/Mode (hidden on mobile, shown sm+) -->
                        <div class="hidden sm:block">
                          <div *ngIf="doc.city || doc.clinicAddress || doc.address"
                               class="flex items-start gap-1.5 text-xs text-slate-500 mt-1.5">
                            <i-lucide name="map-pin" class="w-3.5 h-3.5 text-[#0E93A5] flex-shrink-0 mt-0.5"></i-lucide>
                            <span class="line-clamp-1">
                              {{ doc.clinicAddress || doc.address }}<ng-container *ngIf="(doc.clinicAddress || doc.address) && doc.city">, </ng-container>{{ doc.city }}
                            </span>
                          </div>

                          <div class="flex flex-wrap items-center gap-2.5 mt-2.5">
                            <span class="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-lg border border-emerald-100">
                              <i-lucide name="star" class="w-3.5 h-3.5 text-amber-400 fill-current"></i-lucide>
                              {{ doc.rating || 5 }}
                              <span *ngIf="doc.ratingScore" class="text-emerald-600 font-bold">({{ doc.ratingScore }}%)</span>
                            </span>

                            <span class="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 bg-[#F4FAFA] px-2.5 py-0.5 rounded-lg border border-[#E2F0F2]">
                              <i-lucide [name]="isOnlineOnly(doc) ? 'video' : 'building'" class="w-3 h-3 text-[#0E93A5]"></i-lucide>
                              {{ formatConsultMode(doc) }}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <!-- Mobile Full-Width Meta Strip (< sm) -->
                    <div class="sm:hidden mt-3 pt-2.5 border-t border-slate-100 space-y-2">
                      <div *ngIf="doc.city || doc.clinicAddress || doc.address"
                           class="flex items-center gap-1.5 text-xs text-slate-500">
                        <i-lucide name="map-pin" class="w-3.5 h-3.5 text-[#0E93A5] flex-shrink-0"></i-lucide>
                        <span class="truncate">
                          {{ doc.clinicAddress || doc.address }}<ng-container *ngIf="(doc.clinicAddress || doc.address) && doc.city">, </ng-container>{{ doc.city }}
                        </span>
                      </div>

                      <div class="flex flex-wrap items-center gap-2">
                        <span class="inline-flex items-center gap-1 text-[11px] font-extrabold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-lg border border-emerald-100">
                          <i-lucide name="star" class="w-3 h-3 text-amber-400 fill-current"></i-lucide>
                          {{ doc.rating || 5 }}
                          <span *ngIf="doc.ratingScore" class="text-emerald-600 font-bold">({{ doc.ratingScore }}%)</span>
                        </span>

                        <span class="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 bg-[#F4FAFA] px-2.5 py-0.5 rounded-lg border border-[#E2F0F2]">
                          <i-lucide [name]="isOnlineOnly(doc) ? 'video' : 'building'" class="w-3 h-3 text-[#0E93A5]"></i-lucide>
                          {{ formatConsultMode(doc) }}
                        </span>
                      </div>
                    </div>
                  </div>

                  <!-- Right: Fee + CTA -->
                  <div class="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-3 pt-3 sm:pt-0 border-t sm:border-t-0 border-slate-100 sm:w-48 flex-shrink-0">
                    <div class="text-left sm:text-right">
                      <span class="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Consultation Fee</span>
                      <span class="text-xl sm:text-2xl font-black text-slate-900 font-heading">
                        {{ doc.consultationFee ? ('₹' + doc.consultationFee) : '₹500' }}
                      </span>
                    </div>

                    <button [disabled]="!doc.available"
                            type="button"
                            class="btn-book sm:w-full !w-auto px-5 sm:px-4 py-2.5 sm:py-3 text-xs sm:text-sm group/btn">
                      <span>{{ doc.available ? 'View Profile & Book' : 'Unavailable' }}</span>
                      <i-lucide [name]="doc.available ? 'arrow-right' : 'calendar-x'"
                                class="w-4 h-4 group-hover/btn:translate-x-0.5 transition-transform"></i-lucide>
                    </button>
                  </div>
                </div>
              </div>
            </div>
            </div>
          </main>
        </div>
      </div>

      <!-- MOBILE FILTER DRAWER -->
      <div *ngIf="mobileFiltersOpen"
           class="fixed inset-0 z-50 lg:hidden flex flex-col justify-end bg-slate-900/50 backdrop-blur-xs">
        <div class="bg-white rounded-t-3xl max-h-[85vh] flex flex-col shadow-2xl animate-slide-up">
          <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div class="flex items-center gap-2">
              <i-lucide name="filter" class="w-4 h-4 text-[#0E93A5]"></i-lucide>
              <h2 class="text-base font-black text-slate-900 font-heading">Filter Specialists</h2>
            </div>
            <div class="flex items-center gap-3">
              <button *ngIf="activeFilterCount > 0"
                      (click)="clearAllFilters()"
                      type="button"
                      class="text-xs font-extrabold text-[#0E93A5]">
                Clear All
              </button>
              <button (click)="mobileFiltersOpen = false"
                      type="button"
                      class="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-600">
                <i-lucide name="x" class="w-4 h-4"></i-lucide>
              </button>
            </div>
          </div>

          <div class="p-5 space-y-5 overflow-y-auto flex-1">
            <div *ngIf="availableCities.length > 0" class="pb-4 border-b border-slate-100">
              <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-800 mb-3">Location / City</h3>
              <div class="flex flex-wrap gap-2">
                <button *ngFor="let city of availableCities"
                        type="button"
                        (click)="toggleSelection(selectedCities, city.name)"
                        [class]="selectedCities.includes(city.name) ? 'bg-[#0E93A5] text-white border-[#0E93A5]' : 'bg-[#F4FAFA] text-slate-700 border-[#D4EBEF]'"
                        class="px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors">
                  {{ city.name }} ({{ city.count }})
                </button>
              </div>
            </div>

            <div class="pb-4 border-b border-slate-100">
              <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-800 mb-3">Mode of Consult</h3>
              <div class="flex flex-wrap gap-2">
                <button *ngFor="let mode of modeOptions"
                        type="button"
                        (click)="toggleSelection(selectedModes, mode.value)"
                        [class]="selectedModes.includes(mode.value) ? 'bg-[#0E93A5] text-white border-[#0E93A5]' : 'bg-[#F4FAFA] text-slate-700 border-[#D4EBEF]'"
                        class="px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors">
                  {{ mode.label }}
                </button>
              </div>
            </div>

            <div class="pb-4 border-b border-slate-100">
              <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-800 mb-3">Experience (In Years)</h3>
              <div class="flex flex-wrap gap-2">
                <button *ngFor="let exp of experienceOptions"
                        type="button"
                        (click)="toggleSelection(selectedExpRanges, exp.value)"
                        [class]="selectedExpRanges.includes(exp.value) ? 'bg-[#0E93A5] text-white border-[#0E93A5]' : 'bg-[#F4FAFA] text-slate-700 border-[#D4EBEF]'"
                        class="px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors">
                  {{ exp.label }}
                </button>
              </div>
            </div>

            <div class="pb-4 border-b border-slate-100">
              <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-800 mb-3">Fees (In Rupees)</h3>
              <div class="flex flex-wrap gap-2">
                <button *ngFor="let fee of feeOptions"
                        type="button"
                        (click)="toggleSelection(selectedFeeRanges, fee.value)"
                        [class]="selectedFeeRanges.includes(fee.value) ? 'bg-[#0E93A5] text-white border-[#0E93A5]' : 'bg-[#F4FAFA] text-slate-700 border-[#D4EBEF]'"
                        class="px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors">
                  {{ fee.label }}
                </button>
              </div>
            </div>

            <div>
              <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-800 mb-3">Availability & Rating</h3>
              <div class="flex flex-wrap gap-2">
                <button type="button"
                        (click)="onlyAvailable = !onlyAvailable; applyFilters()"
                        [class]="onlyAvailable ? 'bg-[#0E93A5] text-white border-[#0E93A5]' : 'bg-[#F4FAFA] text-slate-700 border-[#D4EBEF]'"
                        class="px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors">
                  Available Today
                </button>
                <button type="button"
                        (click)="onlyTopRated = !onlyTopRated; applyFilters()"
                        [class]="onlyTopRated ? 'bg-[#0E93A5] text-white border-[#0E93A5]' : 'bg-[#F4FAFA] text-slate-700 border-[#D4EBEF]'"
                        class="px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors">
                  4.5+ Rated
                </button>
              </div>
            </div>
          </div>

          <div class="p-4 border-t border-slate-100 bg-white">
            <button type="button"
                    (click)="mobileFiltersOpen = false"
                    class="btn-book w-full">
              Show {{ filteredDoctors.length }} {{ filteredDoctors.length === 1 ? 'Doctor' : 'Doctors' }}
            </button>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    :host { display: block; }
    header { padding-top: env(safe-area-inset-top, 0px); }
    .font-heading { font-family: 'Outfit', sans-serif; }

    .reveal-header {
      animation: fadeInDown 0.6s cubic-bezier(0.16, 1, 0.3, 1) both;
    }

    .doctor-list-card {
      @apply bg-white rounded-2xl sm:rounded-3xl border border-[#D4EBEF] p-4 sm:p-5
             shadow-sm cursor-pointer transition-all duration-200;
      animation: cardEntrance 0.45s cubic-bezier(0.16, 1, 0.3, 1) both;
    }

    .doctor-list-card:hover {
      @apply border-[#0E93A5] shadow-lg shadow-[#0E93A5]/10 -translate-y-0.5;
    }

    .filter-checkbox {
      @apply w-4 h-4 rounded border-slate-300 text-[#0E93A5] focus:ring-[#0E93A5] cursor-pointer accent-[#0E93A5];
    }

    .btn-book {
      @apply w-full py-3 rounded-full text-white font-extrabold text-sm
             transition-all duration-200 flex items-center justify-center gap-2
             shadow-md shadow-[#0E93A5]/20
             disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none disabled:cursor-not-allowed;
      background: linear-gradient(135deg, #17A5B6, #0A6073);
    }

    .btn-book:hover:not(:disabled) {
      filter: brightness(1.06);
      @apply shadow-lg shadow-[#0E93A5]/30;
    }

    .custom-scrollbar::-webkit-scrollbar { width: 5px; }
    .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
    .custom-scrollbar::-webkit-scrollbar-thumb { background: #D4EBEF; border-radius: 9999px; }

    @keyframes cardEntrance {
      from { opacity: 0; transform: translateY(16px); }
      to { opacity: 1; transform: translateY(0); }
    }

    @keyframes fadeInDown {
      from { opacity: 0; transform: translateY(-12px); }
      to { opacity: 1; transform: translateY(0); }
    }

    @keyframes slideUp {
      from { transform: translateY(100%); }
      to { transform: translateY(0); }
    }

    .animate-slide-up {
      animation: slideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1) both;
    }

    .shimmer {
      background: linear-gradient(90deg, #f1f5f9 25%, #f8fafc 50%, #f1f5f9 75%);
      background-size: 200% 100%;
      animation: shimmerLoop 1.5s infinite linear;
    }

    @keyframes shimmerLoop {
      0% { background-position: -200% 0; }
      100% { background-position: 200% 0; }
    }
  `]
})
export class DoctorListComponent implements OnInit, OnDestroy {
  private api = inject(MockApiService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

  allDoctors: any[] = [];
  filteredDoctors: any[] = [];
  availableCities: { name: string; count: number }[] = [];
  selectedSpecialty = '';
  loading = true;
  mobileFiltersOpen = false;

  // Filter & sort state
  searchQuery = '';
  selectedCities: string[] = [];
  selectedModes: string[] = [];
  selectedExpRanges: string[] = [];
  selectedFeeRanges: string[] = [];
  onlyAvailable = false;
  onlyTopRated = false;
  sortBy = 'relevance';

  readonly modeOptions: FilterOption[] = [
    { label: 'In-person / Clinic Visit', value: 'inperson' },
    { label: 'Online Consult', value: 'online' }
  ];

  readonly experienceOptions: FilterOption[] = [
    { label: '0 - 5 Years', value: '0-5' },
    { label: '6 - 10 Years', value: '6-10' },
    { label: '11 - 16 Years', value: '11-16' },
    { label: '16+ Years', value: '16+' }
  ];

  readonly feeOptions: FilterOption[] = [
    { label: '₹100 - ₹500', value: '100-500' },
    { label: '₹500 - ₹1000', value: '500-1000' },
    { label: '₹1000+', value: '1000+' }
  ];

  private doctorImages = [
    'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1537368910025-700350fe46c7?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1559839734-2b71f1536783?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1594824476967-48c8b964273f?q=80&w=400&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1622253692010-333f2da6031d?q=80&w=400&auto=format&fit=crop'
  ];

  ngOnInit() {
    this.route.queryParams.pipe(
      switchMap(params => {
        this.selectedSpecialty = params['specialty'] || '';
        this.loading = true;
        this.cdr.detectChanges();
        return this.api.getDoctors().pipe(
          map(docs => {
            const activeDocs = docs.filter(d => d.active);
            if (!this.selectedSpecialty) return activeDocs;
            return activeDocs.filter(d =>
              (d.specialization && d.specialization.toLowerCase() === this.selectedSpecialty.toLowerCase()) ||
              (d.specialty && d.specialty.toLowerCase() === this.selectedSpecialty.toLowerCase())
            );
          })
        );
      }),
      takeUntil(this.destroy$)
    ).subscribe(docs => {
      this.allDoctors = docs;
      this.buildCityFacets(docs);
      this.loading = false;
      this.applyFilters();
      this.cdr.detectChanges();
    });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  get activeFilterCount(): number {
    return (
      (this.searchQuery.trim() ? 1 : 0) +
      this.selectedCities.length +
      this.selectedModes.length +
      this.selectedExpRanges.length +
      this.selectedFeeRanges.length +
      (this.onlyAvailable ? 1 : 0) +
      (this.onlyTopRated ? 1 : 0)
    );
  }

  get activeChips(): { type: string; value: string; label: string }[] {
    const chips: { type: string; value: string; label: string }[] = [];
    if (this.searchQuery.trim()) {
      chips.push({ type: 'search', value: this.searchQuery, label: `"${this.searchQuery.trim()}"` });
    }
    this.selectedCities.forEach(c => chips.push({ type: 'city', value: c, label: c }));
    this.selectedModes.forEach(m => {
      const opt = this.modeOptions.find(o => o.value === m);
      chips.push({ type: 'mode', value: m, label: opt?.label || m });
    });
    this.selectedExpRanges.forEach(e => {
      const opt = this.experienceOptions.find(o => o.value === e);
      chips.push({ type: 'exp', value: e, label: `${opt?.label || e} Exp` });
    });
    this.selectedFeeRanges.forEach(f => {
      const opt = this.feeOptions.find(o => o.value === f);
      chips.push({ type: 'fee', value: f, label: opt?.label || f });
    });
    if (this.onlyAvailable) chips.push({ type: 'available', value: 'available', label: 'Available Today' });
    if (this.onlyTopRated) chips.push({ type: 'rating', value: 'rating', label: '4.5+ Rated' });
    return chips;
  }

  private buildCityFacets(docs: any[]) {
    const counts = new Map<string, number>();
    docs.forEach(d => {
      const city = (d.city || '').trim();
      if (city) counts.set(city, (counts.get(city) || 0) + 1);
    });
    this.availableCities = Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }

  toggleSelection(list: string[], value: string) {
    const idx = list.indexOf(value);
    if (idx > -1) list.splice(idx, 1);
    else list.push(value);
    this.applyFilters();
  }

  removeChip(chip: { type: string; value: string }) {
    if (chip.type === 'search') this.searchQuery = '';
    else if (chip.type === 'city') this.selectedCities = this.selectedCities.filter(v => v !== chip.value);
    else if (chip.type === 'mode') this.selectedModes = this.selectedModes.filter(v => v !== chip.value);
    else if (chip.type === 'exp') this.selectedExpRanges = this.selectedExpRanges.filter(v => v !== chip.value);
    else if (chip.type === 'fee') this.selectedFeeRanges = this.selectedFeeRanges.filter(v => v !== chip.value);
    else if (chip.type === 'available') this.onlyAvailable = false;
    else if (chip.type === 'rating') this.onlyTopRated = false;
    this.applyFilters();
  }

  clearAllFilters() {
    this.searchQuery = '';
    this.selectedCities = [];
    this.selectedModes = [];
    this.selectedExpRanges = [];
    this.selectedFeeRanges = [];
    this.onlyAvailable = false;
    this.onlyTopRated = false;
    this.applyFilters();
  }

  applyFilters() {
    const q = this.searchQuery.trim().toLowerCase();

    let result = this.allDoctors.filter(doc => {
      if (q) {
        const haystack = [
          doc.fullName,
          doc.specialization,
          doc.specialty,
          doc.degreeFull,
          doc.qualification,
          doc.city,
          doc.clinicAddress,
          doc.address
        ].filter(Boolean).join(' ').toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      if (this.selectedCities.length > 0) {
        const docCity = (doc.city || '').trim().toLowerCase();
        if (!this.selectedCities.some(c => c.toLowerCase() === docCity)) return false;
      }

      if (this.selectedModes.length > 0) {
        const mode = (doc.consultationType || 'In-person & Online').toLowerCase();
        const matchesMode = this.selectedModes.some(m => {
          if (m === 'online') return mode.includes('online') || mode.includes('both') || mode.includes('video');
          if (m === 'inperson') return mode.includes('in-person') || mode.includes('in person') || mode.includes('clinic') || mode.includes('both') || !mode.includes('online');
          return true;
        });
        if (!matchesMode) return false;
      }

      if (this.selectedExpRanges.length > 0) {
        const exp = Number(doc.experience ?? 5);
        const matchesExp = this.selectedExpRanges.some(range => {
          if (range === '0-5') return exp >= 0 && exp <= 5;
          if (range === '6-10') return exp >= 6 && exp <= 10;
          if (range === '11-16') return exp >= 11 && exp <= 16;
          if (range === '16+') return exp > 16;
          return true;
        });
        if (!matchesExp) return false;
      }

      if (this.selectedFeeRanges.length > 0) {
        const fee = Number(doc.consultationFee ?? 500);
        const matchesFee = this.selectedFeeRanges.some(range => {
          if (range === '100-500') return fee >= 100 && fee <= 500;
          if (range === '500-1000') return fee > 500 && fee <= 1000;
          if (range === '1000+') return fee > 1000;
          return true;
        });
        if (!matchesFee) return false;
      }

      if (this.onlyAvailable && !doc.available) return false;
      if (this.onlyTopRated && Number(doc.rating ?? 5) < 4.5) return false;

      return true;
    });

    if (this.sortBy === 'experience_desc') {
      result = [...result].sort((a, b) => Number(b.experience ?? 0) - Number(a.experience ?? 0));
    } else if (this.sortBy === 'fee_asc') {
      result = [...result].sort((a, b) => Number(a.consultationFee ?? 500) - Number(b.consultationFee ?? 500));
    } else if (this.sortBy === 'fee_desc') {
      result = [...result].sort((a, b) => Number(b.consultationFee ?? 500) - Number(a.consultationFee ?? 500));
    } else if (this.sortBy === 'rating_desc') {
      result = [...result].sort((a, b) => Number(b.rating ?? 5) - Number(a.rating ?? 5));
    }

    this.filteredDoctors = result;
  }

  isOnlineOnly(doc: any): boolean {
    const mode = (doc.consultationType || '').toLowerCase();
    return mode.includes('online') && !mode.includes('in-person') && !mode.includes('in person') && !mode.includes('both');
  }

  formatConsultMode(doc: any): string {
    const raw = (doc.consultationType || '').trim();
    if (!raw || raw.toLowerCase() === 'both') return 'In-person & Online';
    return raw;
  }

  getDoctorImage(doc: any, index: number): string {
    if (doc.image && !doc.image.includes('ui-avatars.com')) return doc.image;
    return this.doctorImages[index % this.doctorImages.length];
  }

  viewProfile(doc: any) {
    if (!doc.available) return;
    this.router.navigate(['/doctor-profile', doc.id], { state: { doctor: doc } });
  }
}
