import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { Observable, map } from 'rxjs';
import { MockApiService } from '../../../core/services/mock-api.service';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

@Component({
    selector: 'app-lab-services',
    standalone: true,
    imports: [CommonModule, RouterModule, FormsModule, LucideAngularModule],
    templateUrl: './lab-services.component.html',
    styleUrl: './lab-services.component.scss'
})
export class LabServicesComponent implements OnInit {
    private api = inject(MockApiService);
    private sanitizer = inject(DomSanitizer);
    labs$: Observable<any[]> | undefined;

    isPdfModalOpen = false;
    selectedPdfUrl: SafeResourceUrl | null = null;
    searchQuery = '';
    selectedCity = 'All';
    private cachedCitiesKey = '';
    private cachedCities: string[] = ['All'];

    private labImages = [
        'https://images.unsplash.com/photo-1579152276503-0852bc239270?q=80&w=400&auto=format&fit=crop',
        'https://images.unsplash.com/photo-1581093458791-9f3c3900df4b?q=80&w=400&auto=format&fit=crop',
        'https://images.unsplash.com/photo-1582719471384-894fbb16e074?q=80&w=400&auto=format&fit=crop',
        'https://images.unsplash.com/photo-1518152006812-edab29b069ac?q=80&w=400&auto=format&fit=crop'
    ];

    ngOnInit() {
        this.labs$ = this.api.getLabTechnicians().pipe(
            map(techs => techs.filter(t => t.active))
        );
    }

    getLabImage(lab: any, index: number): string {
        if (lab?.image && !lab.image.includes('ui-avatars.com')) {
            return lab.image;
        }
        return this.labImages[index % this.labImages.length];
    }

    onLabImgError(event: Event, index: number) {
        const img = event.target as HTMLImageElement;
        const fallback = this.labImages[index % this.labImages.length];
        if (img && img.src !== fallback) {
            img.src = fallback;
        }
    }

    getLabDistance(lab: any): number {
        const str = String(lab?.id || lab?.name || 'lab');
        let hash = 0;
        for (let i = 0; i < str.length; i++) {
            hash = (hash * 31 + str.charCodeAt(i)) | 0;
        }
        return (Math.abs(hash) % 5) + 2;
    }

    callLab(phone: string) {
        if (phone) window.open(`tel:${phone}`, '_self');
        else alert('Phone number not available');
    }

    chatOnWhatsapp(whatsapp: string) {
        if (whatsapp) {
            const formatted = whatsapp.replace(/\D/g, '');
            window.open(`https://wa.me/${formatted}`, '_blank');
        } else {
            alert('WhatsApp number not available');
        }
    }

    openPdfModal(url: string | undefined) {
        if (!url) {
            // fallback dummy pdf
            this.selectedPdfUrl = this.sanitizer.bypassSecurityTrustResourceUrl('https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf');
        } else {
            this.selectedPdfUrl = this.sanitizer.bypassSecurityTrustResourceUrl(url);
        }
        this.isPdfModalOpen = true;
    }

    getCities(labs: any[]): string[] {
        const key = labs.map(l => l.city || '').join('|');
        if (key === this.cachedCitiesKey) return this.cachedCities;
        this.cachedCitiesKey = key;
        const set = new Set<string>();
        for (const l of labs) {
            const c = (l.city || '').trim();
            if (c) set.add(c);
        }
        this.cachedCities = ['All', ...Array.from(set)];
        return this.cachedCities;
    }

    filterLabs(labs: any[]): any[] {
        const q = this.searchQuery.trim().toLowerCase();
        return labs.filter(lab => {
            const city = (lab.city || '').trim();
            const cityOk = this.selectedCity === 'All' || city.toLowerCase() === this.selectedCity.toLowerCase();
            if (!cityOk) return false;
            if (!q) return true;
            const name = (lab.name || '').toLowerCase();
            return name.includes(q) || city.toLowerCase().includes(q);
        });
    }

    resetFilters() {
        this.searchQuery = '';
        this.selectedCity = 'All';
    }

    trackByLabId(_index: number, lab: any): string {
        return lab.id || lab.name;
    }

    trackByCity(_index: number, city: string): string {
        return city;
    }

    closePdfModal() {
        this.isPdfModalOpen = false;
        this.selectedPdfUrl = null;
    }

    get isDarkMode(): boolean {
        return document.documentElement.classList.contains('dark');
    }

    toggleDarkMode() {
        document.documentElement.classList.toggle('dark');
    }
}
