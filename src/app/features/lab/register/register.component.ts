import { Component, inject } from '@angular/core';
import { CommonModule, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { AuthService } from '../../../core/services/auth.service';
import { ImageUploadService } from '../../../core/services/image-upload.service';
import { PaymentService } from '../../../core/services/payment.service';
import { LegalModalComponent } from '../../../shared/components/legal-modal/legal-modal.component';

@Component({
    selector: 'app-lab-register',
    standalone: true,
    imports: [CommonModule, FormsModule, RouterModule, LucideAngularModule, LegalModalComponent],
    templateUrl: './register.component.html',
    styleUrl: './register.component.scss'
})
export class LabRegisterComponent {
    private router = inject(Router);
    private authService = inject(AuthService);
    private fileUploadService = inject(ImageUploadService);
    private paymentService = inject(PaymentService);

    isLoading = false;
    isPaymentProcessing = false;
    isPaymentSuccess = false;
    showPassword = false;
    currentStep = 1;
    totalSteps = 5;
    errorMessage = '';
    submitAttempted = false;

    // Step 1 - Basic Info
    fullName = '';
    labName = '';
    profilePhotoUrl = '';
    isUploadingPhoto = false;

    // Step 2 - Contact 
    email = '';
    phone = '';
    address = '';
    city = '';
    state = '';

    // Step 3 - Documents
    licenseNumber = '';
    testsPdfName = '';
    testsPdfUrl = '';
    isUploadingDoc = false;

    // Step 4 - Account
    password = '';
    confirmPassword = '';
    agreeTerms = false;

    // Legal Modal
    isLegalModalOpen = false;
    legalModalTab: 'terms' | 'privacy' = 'terms';

    openLegalModal(tab: 'terms' | 'privacy') {
        this.legalModalTab = tab;
        this.isLegalModalOpen = true;
    }

    // Step 5 - Subscription
    selectedPlan: any = null;
    plans = [
        // {
        //     type: 'monthly',
        //     name: 'Monthly Plan',
        //     price: 999, // Labs might have different pricing or same
        //     durationMonths: 1,
        //     features: [
        //         'Digital Lab Records',
        //         'Test Report Management',
        //         'Automated Email Delivery',
        //         'Revenue Tracking',
        //         'Standard Support'
        //     ],
        //     recommended: false
        // },
        {
            type: 'halfYearly',
            name: 'Half-Yearly Plan',
            price: 4999,
            durationMonths: 6,
            features: [
                'Diagnostic Lab Directory Listing',
                'Test Catalog & Home Collection Info',
                'Lab Dashboard & Activity Overview',
                'Transaction & Payment History'
            ],
            recommended: true
        },
        {
            type: 'yearly',
            name: 'Yearly Plan',
            price: 8999,
            durationMonths: 12,
            features: [
                'Diagnostic Lab Directory Listing',
                'Test Catalog & Home Collection Info',
                'Lab Dashboard & Activity Overview',
                'Transaction & Payment History'
            ],
            recommended: false
        }
    ];

    states = [
        'Andhra Pradesh', 'Bihar', 'Delhi', 'Goa', 'Gujarat', 'Karnataka',
        'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Punjab', 'Rajasthan',
        'Tamil Nadu', 'Telangana', 'Uttar Pradesh', 'West Bengal'
    ];

    sidebarSteps = [
        { num: 1, label: 'Subscription', icon: 'credit-card' },
        { num: 2, label: 'Basic Info', icon: 'building' },
        { num: 3, label: 'Contact', icon: 'map-pin' },
        { num: 4, label: 'Documents', icon: 'file-text' },
        { num: 5, label: 'Account', icon: 'lock' }
    ];

    get passwordsMatch(): boolean {
        return this.password === this.confirmPassword;
    }

    get isEmailValid(): boolean {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        return emailRegex.test(this.email);
    }
    get isPhoneValid(): boolean {
        const phoneRegex = /^\+?[0-9]{10,14}$/;
        return phoneRegex.test(this.phone.replace(/\s/g, ''));
    }

    get step1Valid(): boolean {
        return !!this.selectedPlan;
    }
    get step2Valid(): boolean {
        return !!(this.fullName && this.labName);
    }
    get step3Valid(): boolean {
        return !!(this.email && this.isEmailValid && this.phone && this.isPhoneValid && this.address && this.city);
    }
    get step4Valid(): boolean {
        return !!(this.licenseNumber);
    }
    get step5Valid(): boolean {
        return !!(this.password && this.password.length >= 6 && this.passwordsMatch && this.agreeTerms);
    }
    get currentStepValid(): boolean {
        switch (this.currentStep) {
            case 1: return this.step1Valid;
            case 2: return this.step2Valid;
            case 3: return this.step3Valid;
            case 4: return this.step4Valid;
            case 5: return this.step5Valid;
            default: return false;
        }
    }

    togglePassword() {
        this.showPassword = !this.showPassword;
    }

    goToStep(step: number) {
        if (step < this.currentStep) {
            this.currentStep = step;
            this.errorMessage = '';
            this.submitAttempted = false;
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    }

    nextStep() {
        this.submitAttempted = true;
        if (this.currentStep < this.totalSteps && this.currentStepValid) {
            this.currentStep++;
            this.submitAttempted = false;
            this.errorMessage = '';
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    }

    prevStep() {
        if (this.currentStep > 1) {
            this.currentStep--;
            this.submitAttempted = false;
            this.errorMessage = '';
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    }

    async onPhotoSelected(event: any) {
        const file = event.target.files[0];
        if (!file) return;

        const validation = this.fileUploadService.validateFile(file);
        if (!validation.valid) {
            alert(validation.error);
            return;
        }

        this.isUploadingPhoto = true;
        try {
            const path = `profiles/labs/temp_${Date.now()}`;
            this.profilePhotoUrl = await this.fileUploadService.uploadImage(file, path);
        } catch (err: any) {
            alert('Photo upload failed: ' + err.message);
        } finally {
            this.isUploadingPhoto = false;
        }
    }

    async onPdfSelected(event: any) {
        const file = event.target.files[0];
        if (!file) return;

        const validation = this.fileUploadService.validateDocument(file);
        if (!validation.valid) {
            alert(validation.error);
            return;
        }

        this.isUploadingDoc = true;
        try {
            const path = `documents/labs/temp_${Date.now()}_${file.name}`;
            this.testsPdfUrl = await this.fileUploadService.uploadDocument(file, path);
            this.testsPdfName = file.name;
        } catch (err: any) {
            alert('Document upload failed: ' + err.message);
        } finally {
            this.isUploadingDoc = false;
        }
    }

    selectPlan(plan: any) {
        this.selectedPlan = plan;
    }

    async register() {
        this.submitAttempted = true;
        if (!this.step1Valid || !this.step5Valid) return;

        this.isLoading = true;
        this.errorMessage = '';

        try {
            // 1. Open Razorpay checkout popup
            let paymentResponse: any;
            try {
                paymentResponse = await this.paymentService.openRazorpay({
                    amount: this.selectedPlan.price,
                    name: 'HospitalAthome',
                    description: `${this.selectedPlan.name} — Lab Subscription`,
                    bookingType: 'subscription',
                    metadata: {
                        planType: this.selectedPlan.type,
                        userType: 'lab'
                    },
                    prefill: {
                        name: this.fullName,
                        email: this.email,
                        contact: this.phone
                    }
                });
            } catch (payErr: any) {
                // User cancelled or payment failed — stop here
                this.errorMessage = payErr.message ?? 'Payment was cancelled. Please try again.';
                this.isLoading = false;
                return;
            }

            // --- PAYMENT SUCCESSFUL, SHOW PROCESSING OVERLAY ---
            this.isLoading = false;
            this.isPaymentProcessing = true;

            // 2. Register Lab user after payment success
            const result = await this.authService.registerLab({
                email: this.email,
                password: this.password,
                fullName: this.fullName,
                labName: this.labName,
                phone: this.phone,
                address: this.address,
                city: this.city,
                state: this.state,
                testPdfUrl: this.testsPdfUrl,
                licenseNumber: this.licenseNumber,
                subscriptionPlan: this.selectedPlan.type,
                paymentStatus: 'completed'
            });

            if (result.success) {
                const currentUser = this.authService.currentUser;
                if (currentUser) {
                    const expiryDate = this.paymentService.calculateExpiryDate(this.selectedPlan.type);

                    // Verify payment signature & record subscription via Cloud Function
                    await this.paymentService.verifyAndRecordPayment({
                        razorpay_order_id: paymentResponse.razorpay_order_id,
                        razorpay_payment_id: paymentResponse.razorpay_payment_id,
                        razorpay_signature: paymentResponse.razorpay_signature,
                        bookingType: 'subscription',
                        userId: currentUser.uid,
                        userType: 'lab',
                        userName: this.fullName,
                        planType: this.selectedPlan.type,
                        amount: this.selectedPlan.price
                    });

                    // Sync local profile subscription state
                    await this.authService.updateProfile(currentUser.uid, {
                        subscription: {
                            plan: this.selectedPlan.type,
                            startDate: new Date(),
                            expiryDate: expiryDate,
                            status: 'active'
                        }
                    });

                    // --- SHOW SUCCESS ANIMATION ---
                    this.isPaymentProcessing = false;
                    this.isPaymentSuccess = true;

                    // Wait for 2.5 seconds to show the animation, then navigate
                    setTimeout(() => {
                        this.router.navigate(['/lab/dashboard']);
                    }, 2500);
                }
            } else {
                this.isPaymentProcessing = false;
                this.errorMessage = result.error ?? 'Registration failed. Please try again.';
            }
        } catch (err: any) {
            this.isPaymentProcessing = false;
            this.errorMessage = 'An unexpected error occurred: ' + err.message;
        } finally {
            if (this.isLoading) {
                this.isLoading = false;
            }
        }
    }
}
