// script.js

    // --- GA4 / POPIA Consent-Aware Event Tracking Helper ---
    function trackEvent(eventName, params = {}) {
        try {
            let consent = null;
            try {
                consent = localStorage.getItem('metrics3d_cookie_consent');
            } catch (err) {
                consent = null;
            }
            if (consent === 'essential') return;
            if (typeof window.gtag === 'function') {
                window.gtag('event', eventName, params);
            }
        } catch (err) {
            // Never throw or block user actions
        }
    }

    // Delegated conversion & CTA click tracking (phone, email, CTA buttons)
    document.addEventListener('click', (e) => {
        try {
            const target = e.target;
            if (!target || typeof target.closest !== 'function') return;

            const pagePath = window.location.pathname || '/';

            const linkEl = target.closest('a[href]');
            if (linkEl) {
                const rawHref = (linkEl.getAttribute('href') || '').trim();
                const lowerHref = rawHref.toLowerCase();
                if (lowerHref.startsWith('tel:')) {
                    trackEvent('click_phone', {
                        phone_number: rawHref.slice(4).trim(),
                        page_path: pagePath
                    });
                } else if (lowerHref.startsWith('mailto:')) {
                    trackEvent('click_email', {
                        page_path: pagePath
                    });
                }
            }

            const ctaEl = target.closest('.cta-btn, .cta-btn-secondary');
            if (ctaEl) {
                const ctaText = (ctaEl.textContent || '').replace(/\s+/g, ' ').trim();
                const destination = (ctaEl.getAttribute('href') || '').trim();
                trackEvent('cta_click', {
                    cta_text: ctaText,
                    destination: destination,
                    page_path: pagePath
                });
            }
        } catch (err) {
            // Never block navigation or click behavior
        }
    });

    // Smooth scrolling for anchor links
    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', function (e) {
            e.preventDefault();
            const targetId = this.getAttribute('href');
            if (targetId === '#') return;
            
            const targetElement = document.querySelector(targetId);
            if (targetElement) {
                targetElement.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start'
                });
            }
        });
    });

    // Navbar background blur effect on scroll
    const nav = document.querySelector('nav');
    if (nav) {
        window.addEventListener('scroll', () => {
            if (window.scrollY > 50) {
                nav.style.background = 'rgba(255, 255, 255, 0.98)';
                nav.style.boxShadow = '0 4px 20px -2px rgba(15, 23, 42, 0.08)';
            } else {
                nav.style.background = 'rgba(255, 255, 255, 0.92)';
                nav.style.boxShadow = 'none';
            }
        });
    }

    // Intersection Observer for scroll animations (fade in)
    const observerOptions = {
        root: null,
        rootMargin: '0px',
        threshold: 0.1
    };

    const observer = new IntersectionObserver((entries, observer) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.style.opacity = '1';
                entry.target.style.transform = 'translateY(0)';
                observer.unobserve(entry.target);
            }
        });
    }, observerOptions);

    // Apply animation starting state to elements
    const elementsToAnimate = document.querySelectorAll('.feature-card, .service-item, .tech-box');
    elementsToAnimate.forEach(el => {
        el.style.opacity = '0';
        el.style.transform = 'translateY(30px)';
        el.style.transition = 'opacity 0.6s ease-out, transform 0.6s ease-out';
        observer.observe(el);
    });

    // --- Advanced Calculator Logic ---
    const calcGrid = document.querySelector('.calc-grid');
    if (calcGrid) {
        const calcInitTimestamp = Date.now();
        const fmt = n => 'R ' + Math.round(n).toLocaleString('en-ZA');
        const editState = {
            active: false,
            leadId: '',
            token: '',
            previousEstimate: '',
            justSaved: false
        };
        let freshSubmitted = false;
        let freshSubmittedMode = '';

        // Deliverables
        const deliverables = [
            { id: 'raw', tag: 'Base', label: 'Raw Point Cloud', add: 0.0 },
            { id: 'viewer', tag: '+10%', label: 'Web-based Viewer (TruView)', add: 0.1 },
            { id: 'cad', tag: '+50%', label: '2D CAD Drawings', add: 0.5 },
            { id: 'topo', tag: '+40%', label: 'Topographical Survey/Mesh', add: 0.4 },
            { id: 'bim', tag: 'LOD', label: '3D BIM Model', add: 0.0 } // Value calculated dynamically based on LOD
        ];
        let selectedDelivs = new Set(['raw']);
        const delivGrid = document.getElementById('calc-deliv-grid');

        function syncBimRowsVisibility() {
            const showBim = selectedDelivs.has('bim');
            const bimRow = document.getElementById('bim-level-row');
            const bimSystemsRow = document.getElementById('bim-systems-row');
            if (bimRow) bimRow.style.display = showBim ? 'block' : 'none';
            if (bimSystemsRow) bimSystemsRow.style.display = showBim ? 'block' : 'none';
        }

        function markEditDirty() {
            if (!editState.active || !editState.justSaved) return;
            editState.justSaved = false;
            if (nextBtn) {
                nextBtn.disabled = false;
                nextBtn.style.opacity = '1';
                nextBtn.textContent = (currentStep === totalSteps) ? 'Save & Update Estimate' : 'Next Step';
            }
            const totalDisplay = document.getElementById('calc-total-display');
            if (totalDisplay) {
                totalDisplay.style.color = '';
                if (currentStep === totalSteps) {
                    totalDisplay.textContent = 'Ready to save your updated scope';
                }
            }
            renderEditBanner('active', { previousEstimate: editState.previousEstimate });
        }
        
        deliverables.forEach(d => {
            const card = document.createElement('div');
            card.className = 'calc-deliv-card' + (selectedDelivs.has(d.id) ? ' selected' : '');
            card.dataset.id = d.id;
            card.innerHTML = `
                <div class="calc-deliv-tag">${d.tag}</div>
                <div class="calc-deliv-label">${d.label}</div>
                <div style="margin-top: 5px; font-size: 0.8rem; color: var(--text-muted);">${d.id === 'bim' ? 'Based on LOD Level' : (d.add > 0 ? '+' + (d.add*100) + '% Effort' : 'Included')}</div>
            `;
            card.addEventListener('click', () => {
                if (selectedDelivs.has(d.id)) {
                    if (selectedDelivs.size > 1) { // Prevent unselecting the last option
                        selectedDelivs.delete(d.id);
                        card.classList.remove('selected');
                    }
                } else {
                    selectedDelivs.add(d.id);
                    card.classList.add('selected');
                }
                
                syncBimRowsVisibility();
                markEditDirty();
                recalc();
            });
            delivGrid.appendChild(card);
        });

        // Systems / Elements Multi-Select Cards Logic
        const systemCards = document.querySelectorAll('.calc-system-card');
        systemCards.forEach(card => {
            card.addEventListener('click', (e) => {
                e.preventDefault();
                const cb = card.querySelector('.q-system-checkbox');
                if (cb) {
                    cb.checked = !cb.checked;
                    if (cb.checked) {
                        card.classList.add('selected');
                    } else {
                        card.classList.remove('selected');
                    }
                }
                markEditDirty();
                recalc();
            });
        });

        // Wizard Navigation Logic
        let currentStep = 1;
        const totalSteps = 5;
        const nextBtn = document.getElementById('wizard-next');
        const prevBtn = document.getElementById('wizard-prev');
        const wizardStepNames = {
            1: 'Scope',
            2: 'Logistics',
            3: 'Accuracy',
            4: 'Deliverables',
            5: 'Details'
        };
        const trackedWizardSteps = new Set();

        function trackCalculatorStep(stepNumber) {
            if (stepNumber < 2 || stepNumber > totalSteps) return;
            if (trackedWizardSteps.has(stepNumber)) return;
            trackedWizardSteps.add(stepNumber);
            trackEvent('calculator_step', {
                step_number: stepNumber,
                step_name: wizardStepNames[stepNumber] || `Step ${stepNumber}`
            });
        }

        function syncStepTabInteractivity() {
            document.querySelectorAll('.wizard-step').forEach(stepEl => {
                const s = parseInt(stepEl.dataset.step, 10);
                if (editState.active) {
                    stepEl.classList.add('is-clickable');
                    stepEl.setAttribute('role', 'button');
                    stepEl.setAttribute('tabindex', '0');
                    if (s === currentStep) {
                        stepEl.setAttribute('aria-current', 'step');
                    } else {
                        stepEl.removeAttribute('aria-current');
                    }
                } else {
                    stepEl.classList.remove('is-clickable');
                    stepEl.removeAttribute('role');
                    stepEl.removeAttribute('tabindex');
                    stepEl.removeAttribute('aria-current');
                }
            });
        }

        // Direct step-tab jumping when in Edit Mode
        document.querySelectorAll('.wizard-step').forEach(stepEl => {
            const jumpToStep = () => {
                if (!editState.active) return;
                const targetStep = parseInt(stepEl.dataset.step, 10);
                if (!Number.isNaN(targetStep) && targetStep >= 1 && targetStep <= totalSteps) {
                    const prevStep = currentStep;
                    currentStep = targetStep;
                    updateWizardUI();
                    if (currentStep > prevStep) {
                        trackCalculatorStep(currentStep);
                    }
                }
            };
            stepEl.addEventListener('click', jumpToStep);
            stepEl.addEventListener('keydown', (e) => {
                if (!editState.active) return;
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    jumpToStep();
                }
            });
        });
        
        function updateWizardUI() {
            // Update panels
            document.querySelectorAll('.wizard-panel').forEach(p => p.classList.remove('active'));
            const activePanel = document.getElementById('wizard-step-' + currentStep);
            if(activePanel) activePanel.classList.add('active');
            
            // Update progress indicators
            document.querySelectorAll('.wizard-step').forEach(step => {
                const s = parseInt(step.dataset.step, 10);
                step.classList.remove('active', 'completed');
                if (s === currentStep) step.classList.add('active');
                if (s < currentStep) step.classList.add('completed');
            });
            syncStepTabInteractivity();
            
            // Update buttons
            if (prevBtn) prevBtn.style.display = (currentStep === 1) ? 'none' : 'inline-block';
            if (nextBtn) {
                nextBtn.style.display = 'inline-block';
                nextBtn.style.opacity = '1';
                if (currentStep === totalSteps) {
                    if (editState.active) {
                        nextBtn.textContent = editState.justSaved ? 'Updated — Sent to Inbox' : 'Save & Update Estimate';
                        nextBtn.disabled = editState.justSaved;
                    } else {
                        nextBtn.textContent = freshSubmitted
                            ? (freshSubmittedMode === 'manual_review' ? 'Submitted for Review' : 'Sent to Inbox')
                            : 'Get Instant Estimate';
                        nextBtn.disabled = freshSubmitted;
                    }
                } else {
                    nextBtn.textContent = 'Next Step';
                    nextBtn.disabled = false;
                }
            }

            // Update humanized status in the right panel
            const statusLabel = document.querySelector('.calc-readout-label');
            const totalDisplay = document.getElementById('calc-total-display');
            if (statusLabel && totalDisplay) {
                if (!(editState.active && editState.justSaved && currentStep === totalSteps) && !(freshSubmitted && currentStep === totalSteps)) {
                    totalDisplay.style.color = '';
                }
                if (currentStep === 1) {
                    statusLabel.textContent = "Step 1 of 5";
                    totalDisplay.textContent = "Analyzing project scope & environment...";
                } else if (currentStep === 2) {
                    statusLabel.textContent = "Step 2 of 5";
                    totalDisplay.textContent = "Assessing site logistics & safety...";
                } else if (currentStep === 3) {
                    statusLabel.textContent = "Step 3 of 5";
                    totalDisplay.textContent = "Evaluating accuracy requirements...";
                } else if (currentStep === 4) {
                    statusLabel.textContent = "Step 4 of 5";
                    totalDisplay.textContent = "Configuring technical deliverables...";
                } else if (currentStep === 5) {
                    statusLabel.textContent = editState.active ? "Final Step · Edit Mode" : "Final Step";
                    if (editState.active && editState.justSaved) {
                        totalDisplay.textContent = editState.previousEstimate
                            ? `Estimate Updated! Check your inbox for your revised scoping breakdown (${editState.previousEstimate}).`
                            : 'Estimate Updated! Check your inbox for your revised scoping breakdown.';
                        totalDisplay.style.color = '#047857';
                    } else if (freshSubmitted) {
                        totalDisplay.textContent = freshSubmittedMode === 'manual_review'
                            ? 'Request Received! Your scoping details have been sent to our lead engineer for manual review.'
                            : 'Estimate Sent! Please check your email inbox for your detailed scoping breakdown.';
                        totalDisplay.style.color = '#047857';
                    } else {
                        totalDisplay.textContent = editState.active ? "Ready to save your updated scope" : "Your estimation is ready";
                    }
                }
            }
        }

        // Edit Mode Banner Renderer (safe DOM construction only — never innerHTML with user/server data)
        function removeEditBanner() {
            const existing = calcGrid.querySelector('.edit-mode-banner');
            if (existing) existing.remove();
        }

        function ensureEditBanner() {
            const calcPanel = calcGrid.querySelector('.calc-panel');
            if (!calcPanel) return null;
            let banner = calcPanel.querySelector('.edit-mode-banner');
            if (!banner) {
                banner = document.createElement('div');
                banner.className = 'edit-mode-banner';
                banner.setAttribute('role', 'status');
                banner.setAttribute('aria-live', 'polite');
                const wizardProgress = calcPanel.querySelector('.wizard-progress');
                if (wizardProgress) {
                    calcPanel.insertBefore(banner, wizardProgress);
                } else {
                    calcPanel.prepend(banner);
                }
            }
            return banner;
        }

        function renderEditBanner(mode, opts = {}) {
            const banner = ensureEditBanner();
            if (!banner) return;

            banner.className = `edit-mode-banner edit-mode-banner--${mode}`;
            banner.replaceChildren();

            const header = document.createElement('div');
            header.className = 'edit-mode-banner-header';

            const badge = document.createElement('span');
            badge.className = 'edit-mode-badge';

            const title = document.createElement('p');
            title.className = 'edit-mode-title';

            const copy = document.createElement('p');
            copy.className = 'edit-mode-copy';

            if (mode === 'loading') {
                const spinner = document.createElement('span');
                spinner.className = 'edit-mode-spinner';
                spinner.setAttribute('aria-hidden', 'true');
                badge.appendChild(spinner);
                badge.appendChild(document.createTextNode('Loading'));

                title.textContent = 'Loading your saved scoping questionnaire...';
                copy.textContent = 'Retrieving your saved project details securely.';

                header.appendChild(badge);
                header.appendChild(title);
                banner.appendChild(header);
                banner.appendChild(copy);
                return;
            }

            if (mode === 'active') {
                badge.textContent = 'Edit Mode';
                title.textContent = 'Editing Saved Scoping Questionnaire';

                if (opts.previousEstimate) {
                    copy.appendChild(document.createTextNode('Current indicative range: '));
                    const estStrong = document.createElement('strong');
                    estStrong.textContent = opts.previousEstimate;
                    copy.appendChild(estStrong);
                    copy.appendChild(document.createTextNode('. Update any step below, then click '));
                } else {
                    copy.appendChild(document.createTextNode('Update any step below, then click '));
                }
                const ctaStrong = document.createElement('strong');
                ctaStrong.textContent = 'Save & Update Estimate';
                copy.appendChild(ctaStrong);
                copy.appendChild(document.createTextNode(' on Step 5.'));

                const hint = document.createElement('p');
                hint.className = 'edit-mode-hint';
                const hintIcon = document.createElement('i');
                hintIcon.className = 'ph ph-cursor-click';
                hintIcon.setAttribute('aria-hidden', 'true');
                hint.appendChild(hintIcon);
                hint.appendChild(document.createTextNode('Tip: Click any step tab below to jump straight to that section.'));

                header.appendChild(badge);
                header.appendChild(title);
                banner.appendChild(header);
                banner.appendChild(copy);
                banner.appendChild(hint);
                return;
            }

            if (mode === 'success') {
                badge.textContent = 'Estimate Updated';
                title.textContent = 'Scoping Questionnaire Updated';

                if (opts.estimate) {
                    copy.appendChild(document.createTextNode('Your revised indicative range ('));
                    const estStrong = document.createElement('strong');
                    estStrong.textContent = opts.estimate;
                    copy.appendChild(estStrong);
                    copy.appendChild(document.createTextNode(') has been emailed to you. Need further changes? Edit any step below and save again.'));
                } else {
                    copy.textContent = 'Your revised scoping breakdown has been emailed to you. Need further changes? Edit any step below and save again.';
                }

                header.appendChild(badge);
                header.appendChild(title);
                banner.appendChild(header);
                banner.appendChild(copy);
                return;
            }

            // Warning / Locked / Error state
            badge.textContent = opts.badge || (opts.locked ? 'Locked for Quoting' : 'Link Unavailable');
            title.textContent = opts.title || (opts.locked ? 'This Scoping Questionnaire Is Locked' : 'Unable to Load Saved Questionnaire');
            copy.textContent = opts.message || (opts.locked
                ? 'Our engineering team is already reviewing or preparing a formal quotation for this project, so online edits are closed.'
                : 'This edit link is invalid or has expired. You can start a fresh estimate below or email our engineering team directly.');

            header.appendChild(badge);
            header.appendChild(title);
            banner.appendChild(header);
            banner.appendChild(copy);

            if (opts.project || opts.estimate) {
                const meta = document.createElement('p');
                meta.className = 'edit-mode-hint';
                const parts = [];
                if (opts.project) parts.push(`Project: ${opts.project}`);
                if (opts.estimate) parts.push(`Last indicative range: ${opts.estimate}`);
                meta.textContent = parts.join(' • ');
                banner.appendChild(meta);
            }

            const actions = document.createElement('div');
            actions.className = 'edit-mode-actions';

            const mailLink = document.createElement('a');
            mailLink.className = 'edit-banner-btn-primary';
            mailLink.href = 'mailto:isaiah@3dscanmetrics.co.za';
            const mailIcon = document.createElement('i');
            mailIcon.className = 'ph ph-envelope-simple';
            mailIcon.setAttribute('aria-hidden', 'true');
            mailLink.appendChild(mailIcon);
            mailLink.appendChild(document.createTextNode('Email Our Engineer'));

            const dismissBtn = document.createElement('button');
            dismissBtn.type = 'button';
            dismissBtn.className = 'edit-banner-btn-secondary';
            dismissBtn.textContent = 'Dismiss & Start Fresh';
            dismissBtn.addEventListener('click', () => {
                editState.active = false;
                editState.leadId = '';
                editState.token = '';
                editState.previousEstimate = '';
                editState.justSaved = false;
                freshSubmitted = false;
                freshSubmittedMode = '';
                removeEditBanner();
                updateWizardUI();
            });

            actions.appendChild(mailLink);
            actions.appendChild(dismissBtn);
            banner.appendChild(actions);
        }

        // Field Format & Mandatory Validation Logic
        const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
        const phoneRegex = /^(\+27|0)\s?\d{2}\s?\d{3}\s?\d{4}$|^\+?[0-9\s\-\(\)]{9,15}$/;

        function showFieldError(fieldId, msg) {
            const el = document.getElementById(fieldId);
            if (el) {
                el.classList.remove('is-valid');
                el.classList.add('is-invalid');
            }
            const errSpan = document.getElementById('err-' + fieldId);
            if (errSpan) {
                errSpan.textContent = msg;
                errSpan.style.display = 'block';
            }
        }

        function clearFieldError(fieldId) {
            const el = document.getElementById(fieldId);
            if (el) {
                el.classList.remove('is-invalid');
                el.classList.add('is-valid');
            }
            const errSpan = document.getElementById('err-' + fieldId);
            if (errSpan) {
                errSpan.textContent = '';
                errSpan.style.display = 'none';
            }
        }

        // Real-time input listeners to clear errors on typing/selection
        ['calc-area', 'q-company', 'q-contact', 'q-phone', 'q-email', 'q-project', 'q-location', 'q-date-mob', 'q-date-due'].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                const eventName = (el.type === 'date') ? 'change' : 'input';
                el.addEventListener(eventName, () => {
                    if (el.value.trim()) clearFieldError(id);
                });
            }
        });

        const PERSONAL_EMAIL_DOMAINS = new Set([
            'gmail.com', 'googlemail.com', 'icloud.com', 'me.com', 'mac.com',
            'yahoo.com', 'yahoo.co.za', 'yahoo.co.uk', 'ymail.com', 'rocketmail.com',
            'outlook.com', 'outlook.co.za', 'hotmail.com', 'hotmail.co.za', 'hotmail.co.uk',
            'live.com', 'live.co.za', 'msn.com', 'aol.com',
            'proton.me', 'protonmail.com', 'pm.me',
            'gmx.com', 'gmx.net', 'mail.com', 'zoho.com',
            'webmail.co.za', 'mweb.co.za', 'telkomsa.net', 'vodamail.co.za',
            'absamail.co.za', 'polka.co.za', 'lantic.net', 'iafrica.com',
            'yebo.co.za', 'iburst.co.za', 'tiscali.co.za', 'isat.co.za'
        ]);
        const emailHintEl = document.getElementById('q-email-hint');
        const defaultEmailHintText = emailHintEl
            ? emailHintEl.textContent.trim()
            : 'Use your company email for instant automated pricing. Personal emails (e.g. Gmail) are routed for manual engineer review.';

        function updateEmailDomainHint() {
            const emailInput = document.getElementById('q-email');
            if (!emailInput || !emailHintEl) return;
            const raw = emailInput.value.trim().toLowerCase();
            const atIdx = raw.lastIndexOf('@');
            const domain = atIdx !== -1 ? raw.slice(atIdx + 1).trim() : '';
            if (domain && PERSONAL_EMAIL_DOMAINS.has(domain)) {
                emailHintEl.textContent = 'Personal email detected — instant automated pricing requires a company email. You can still submit for manual engineer review.';
                emailHintEl.classList.add('calc-field-hint--notice');
            } else {
                emailHintEl.textContent = defaultEmailHintText;
                emailHintEl.classList.remove('calc-field-hint--notice');
            }
        }

        const qEmailEl = document.getElementById('q-email');
        if (qEmailEl) {
            qEmailEl.addEventListener('input', updateEmailDomainHint);
            qEmailEl.addEventListener('blur', updateEmailDomainHint);
        }

        function validateStep(step, options = {}) {
            const shouldFocus = options.focus !== false;
            let isValid = true;
            let firstInvalidEl = null;

            if (step === 1) {
                const unknownToggle = document.getElementById('q-area-unknown');
                const isUnknown = unknownToggle ? unknownToggle.checked : false;
                if (!isUnknown) {
                    const areaEl = document.getElementById('calc-area');
                    const areaVal = parseFloat(areaEl?.value || '0');
                    if (!areaVal || areaVal <= 0) {
                        isValid = false;
                        showFieldError('calc-area', 'Please enter a valid area size in sqm (must be greater than 0)');
                        if (!firstInvalidEl) firstInvalidEl = areaEl;
                    } else {
                        clearFieldError('calc-area');
                    }
                }
            } else if (step === 2) {
                const mobEl = document.getElementById('q-date-mob');
                const dueEl = document.getElementById('q-date-due');
                
                const mobVal = mobEl?.value || '';
                const dueVal = dueEl?.value || '';

                if (!mobVal) {
                    isValid = false;
                    showFieldError('q-date-mob', 'Please select a target mobilization date.');
                    if (!firstInvalidEl) firstInvalidEl = mobEl;
                } else {
                    clearFieldError('q-date-mob');
                }

                if (!dueVal) {
                    isValid = false;
                    showFieldError('q-date-due', 'Please select a project deadline date.');
                    if (!firstInvalidEl) firstInvalidEl = dueEl;
                } else {
                    clearFieldError('q-date-due');
                }

                if (mobVal && dueVal) {
                    const mobDate = new Date(mobVal);
                    const dueDate = new Date(dueVal);
                    if (dueDate < mobDate) {
                        isValid = false;
                        showFieldError('q-date-due', 'Deadline cannot be before target mobilization date.');
                        if (!firstInvalidEl) firstInvalidEl = dueEl;
                    }
                }
            } else if (step === 5) {
                const companyEl = document.getElementById('q-company');
                const companyVal = companyEl?.value.trim() || '';
                if (!companyVal || companyVal.length < 2) {
                    isValid = false;
                    showFieldError('q-company', 'Please enter your company name.');
                    if (!firstInvalidEl) firstInvalidEl = companyEl;
                } else {
                    clearFieldError('q-company');
                }

                const contactEl = document.getElementById('q-contact');
                const contactVal = contactEl?.value.trim() || '';
                if (!contactVal || contactVal.length < 2) {
                    isValid = false;
                    showFieldError('q-contact', 'Please enter your primary contact person name.');
                    if (!firstInvalidEl) firstInvalidEl = contactEl;
                } else {
                    clearFieldError('q-contact');
                }

                const phoneEl = document.getElementById('q-phone');
                const phoneVal = phoneEl?.value.trim() || '';
                if (!phoneVal || !phoneRegex.test(phoneVal)) {
                    isValid = false;
                    showFieldError('q-phone', 'Please enter a valid phone number (e.g. +27 82 733 6873 or 0827336873).');
                    if (!firstInvalidEl) firstInvalidEl = phoneEl;
                } else {
                    clearFieldError('q-phone');
                }

                const emailEl = document.getElementById('q-email');
                const emailVal = emailEl?.value.trim() || '';
                if (!emailVal || !emailRegex.test(emailVal)) {
                    isValid = false;
                    showFieldError('q-email', 'Please enter a valid email address (e.g. name@domain.co.za).');
                    if (!firstInvalidEl) firstInvalidEl = emailEl;
                } else {
                    clearFieldError('q-email');
                }
            }

            if (!isValid && shouldFocus && firstInvalidEl) {
                firstInvalidEl.focus();
            }

            return isValid;
        }

        if(nextBtn && prevBtn) {
            nextBtn.addEventListener('click', async (e) => {
                e.preventDefault();

                if (currentStep < totalSteps) {
                    if (!validateStep(currentStep)) return;
                    currentStep++;
                    updateWizardUI();
                    trackCalculatorStep(currentStep);
                } else if (currentStep === totalSteps) {
                    if (editState.active) {
                        for (const stepToCheck of [1, 2, 5]) {
                            if (!validateStep(stepToCheck, { focus: false })) {
                                if (currentStep !== stepToCheck) {
                                    currentStep = stepToCheck;
                                    updateWizardUI();
                                }
                                validateStep(stepToCheck, { focus: true });
                                return;
                            }
                        }
                    } else {
                        if (!validateStep(currentStep)) return;
                    }

                    const isEditSubmission = editState.active;
                    nextBtn.textContent = isEditSubmission ? 'Saving Updates...' : 'Calculating Estimate...';
                    nextBtn.style.opacity = '0.7';
                    nextBtn.disabled = true;
                    
                    const totalDisplay = document.getElementById('calc-total-display');
                    if (totalDisplay) {
                        totalDisplay.style.color = '';
                        totalDisplay.textContent = isEditSubmission ? 'Updating your scoping estimate...' : 'Sending to server...';
                    }

                    // Gather all inputs
                    const isUnknown = document.getElementById('q-area-unknown') ? document.getElementById('q-area-unknown').checked : false;
                    let finalArea = 0;
                    if (isUnknown) {
                        const bucketEl = document.getElementById('calc-area-bucket');
                        finalArea = bucketEl ? bucketEl.value : 0;
                    } else {
                        const areaEl = document.getElementById('calc-area');
                        finalArea = areaEl ? areaEl.value : 0;
                    }

                    const contactVal = document.getElementById('q-contact')?.value.trim() || '';
                    const emailVal = document.getElementById('q-email')?.value.trim() || '';
                    const phoneVal = document.getElementById('q-phone')?.value.trim() || '';
                    const projectVal = document.getElementById('q-project')?.value.trim() || '3D Laser Scanning Project';
                    const locationVal = document.getElementById('q-location')?.value.trim() || 'Site Address Pending';

                    const payload = {
                        email: emailVal,
                        phone: phoneVal,
                        project: projectVal,
                        location: locationVal,
                        company: document.getElementById('q-company')?.value.trim() || '',
                        contact: contactVal,
                        contact_name: contactVal,
                        area: finalArea,
                        areaUnknown: isUnknown,
                        areaBucket: isUnknown ? (document.getElementById('calc-area-bucket')?.value || finalArea) : undefined,
                        complexity: document.getElementById('calc-complexity') ? document.getElementById('calc-complexity').value : 'Commercial/Retail/Residential',
                        purpose: document.getElementById('q-purpose')?.value || '',
                        access: document.getElementById('q-access')?.value || '',
                        safety: document.getElementById('q-safety')?.value || '',
                        power: document.getElementById('q-power')?.value || '',
                        accuracy: document.getElementById('q-accuracy')?.value || 'Standard',
                        deliverables: typeof selectedDelivs !== 'undefined' ? Array.from(selectedDelivs) : [],
                        bimLevel: (typeof selectedDelivs !== 'undefined' && selectedDelivs.has('bim')) ? (document.getElementById('q-bim-level')?.value || '300') : undefined,
                        systems: (typeof selectedDelivs !== 'undefined' && selectedDelivs.has('bim')) ? Array.from(document.querySelectorAll('.q-system-checkbox:checked')).map(cb => cb.value) : [],
                        reference: document.getElementById('q-reference')?.value || '',
                        dateMob: document.getElementById('q-date-mob')?.value || '',
                        dateDue: document.getElementById('q-date-due')?.value || ''
                    };

                    try {
                        const requestBody = isEditSubmission
                            ? { leadId: editState.leadId, token: editState.token, ...payload }
                            : {
                                ...payload,
                                hp_website: document.getElementById('q-hp-fax-ext')?.value || '',
                                formElapsedMs: Math.max(0, Date.now() - calcInitTimestamp)
                            };

                        const res = await fetch('/api/quote', {
                            method: isEditSubmission ? 'PUT' : 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(requestBody)
                        });

                        const result = await res.json().catch(() => ({}));

                        if (isEditSubmission && (res.status === 409 || result.locked)) {
                            editState.active = false;
                            editState.leadId = '';
                            editState.token = '';
                            editState.justSaved = false;
                            syncStepTabInteractivity();
                            renderEditBanner('warning', {
                                locked: true,
                                badge: 'Locked for Quoting',
                                title: 'This Scoping Questionnaire Is Now Locked',
                                message: result.error || 'Our engineering team has started preparing your formal quotation, so online edits are closed. Please email our engineer directly for any scope changes.',
                                project: result.project,
                                estimate: result.estimate
                            });
                            if (totalDisplay) {
                                totalDisplay.textContent = 'This scoping questionnaire is locked while our engineer prepares your quote.';
                                totalDisplay.style.color = '#c81e1e';
                            }
                            nextBtn.textContent = 'Get Instant Estimate';
                            nextBtn.style.opacity = '1';
                            nextBtn.disabled = false;
                            return;
                        }

                        if (isEditSubmission && (res.status === 401 || res.status === 404)) {
                            editState.active = false;
                            editState.leadId = '';
                            editState.token = '';
                            editState.justSaved = false;
                            syncStepTabInteractivity();
                            renderEditBanner('warning', {
                                locked: false,
                                badge: 'Link Expired',
                                title: 'Edit Link No Longer Valid',
                                message: result.error || 'This edit link is invalid or has expired. You can dismiss this notice to submit a fresh estimate, or email our engineer directly.'
                            });
                            if (totalDisplay) {
                                totalDisplay.textContent = result.error || 'This edit link is no longer valid.';
                                totalDisplay.style.color = '#c81e1e';
                            }
                            nextBtn.textContent = 'Get Instant Estimate';
                            nextBtn.style.opacity = '1';
                            nextBtn.disabled = false;
                            return;
                        }

                        if (!res.ok) {
                            throw new Error(result.error || 'The quote service is temporarily unavailable.');
                        }

                        if (isEditSubmission) {
                            const updatedEstimate = result.estimate || editState.previousEstimate || '';
                            editState.previousEstimate = updatedEstimate;
                            editState.justSaved = true;

                            trackEvent('update_lead', {
                                currency: 'ZAR',
                                value: Number(result.mid) || 0,
                                lead_type: 'instant_estimate',
                                complexity: payload.complexity,
                                deliverables: (payload.deliverables || []).join(','),
                                area_unknown: Boolean(payload.areaUnknown),
                                is_revision: true
                            });

                            if (totalDisplay) {
                                totalDisplay.textContent = updatedEstimate
                                    ? `Estimate Updated! Check your inbox for your revised scoping breakdown (${updatedEstimate}).`
                                    : 'Estimate Updated! Check your inbox for your revised scoping breakdown.';
                                totalDisplay.style.color = '#047857';
                            }
                            renderEditBanner('success', { estimate: updatedEstimate });
                            nextBtn.textContent = 'Updated — Sent to Inbox';
                            nextBtn.style.opacity = '1';
                            nextBtn.disabled = true;
                        } else {
                            freshSubmitted = true;
                            const isManualReview = result.mode === 'manual_review';
                            freshSubmittedMode = isManualReview ? 'manual_review' : 'instant';

                            if (isManualReview) {
                                trackEvent('generate_lead', {
                                    currency: 'ZAR',
                                    value: 0,
                                    lead_type: 'manual_review',
                                    complexity: payload.complexity,
                                    deliverables: (payload.deliverables || []).join(','),
                                    area_unknown: Boolean(payload.areaUnknown),
                                    is_revision: false
                                });

                                if (totalDisplay) {
                                    totalDisplay.textContent = 'Request Received! Your scoping details have been sent to our lead engineer for manual review.';
                                    totalDisplay.style.color = '#047857';
                                }
                                nextBtn.textContent = 'Submitted for Review';
                            } else {
                                trackEvent('generate_lead', {
                                    currency: 'ZAR',
                                    value: Number(result.mid) || 0,
                                    lead_type: 'instant_estimate',
                                    complexity: payload.complexity,
                                    deliverables: (payload.deliverables || []).join(','),
                                    area_unknown: Boolean(payload.areaUnknown),
                                    is_revision: false
                                });

                                if (totalDisplay) {
                                    totalDisplay.textContent = 'Estimate Sent! Please check your email inbox for your detailed scoping breakdown.';
                                    totalDisplay.style.color = '#047857';
                                }
                                nextBtn.textContent = 'Sent to Inbox';
                            }
                            nextBtn.style.opacity = '1';
                            nextBtn.disabled = true;
                        }
                    } catch(err) {
                        console.error('Quote submission failed:', err);
                        if (totalDisplay) {
                            totalDisplay.textContent = err instanceof Error
                                ? `We couldn't ${isEditSubmission ? 'update' : 'submit'} your estimate: ${err.message} Please try again.`
                                : `We couldn't ${isEditSubmission ? 'update' : 'submit'} your estimate. Please try again.`;
                            totalDisplay.style.color = '#dc2626';
                        }
                        nextBtn.textContent = isEditSubmission ? 'Save & Update Estimate' : 'Try Again';
                        nextBtn.style.opacity = '1';
                        nextBtn.disabled = false;
                    }
                }
            });
            
            prevBtn.addEventListener('click', (e) => {
                e.preventDefault();
                if (currentStep > 1) {
                    currentStep--;
                    updateWizardUI();
                }
            });
        }

        function recalc() {
            // Get Area
            const unknownToggle = document.getElementById('q-area-unknown');
            const isUnknown = unknownToggle ? unknownToggle.checked : false;
            let area = 0;
            let summaryLabel = "";
            if (isUnknown) {
                const bucketEl = document.getElementById('calc-area-bucket');
                area = parseFloat(bucketEl.value) || 0;
                summaryLabel = bucketEl.options[bucketEl.selectedIndex].text.split(' (')[0].trim();
            } else {
                area = parseFloat(document.getElementById('calc-area').value) || 0;
                summaryLabel = `${area} sqm`;
            }

            let chosenLabels = [];
            if (typeof selectedDelivs !== 'undefined') {
                if (selectedDelivs.has('raw')) chosenLabels.push('Raw Point Cloud');
                if (selectedDelivs.has('viewer')) chosenLabels.push('Web-based Viewer');
                if (selectedDelivs.has('cad')) chosenLabels.push('2D CAD Drawings');
                if (selectedDelivs.has('topo')) chosenLabels.push('Topographical Survey');
                if (selectedDelivs.has('bim')) {
                    const lodEl = document.getElementById('q-bim-level');
                    const lod = lodEl ? lodEl.value : '300';
                    const activeSystems = Array.from(document.querySelectorAll('.q-system-checkbox:checked')).map(cb => cb.value);
                    const sysStr = activeSystems.length > 0 ? activeSystems.map(s => s.charAt(0).toUpperCase() + s.slice(1)).join('+') : 'Arch';
                    chosenLabels.push(`3D BIM Model (LOD ${lod}, ${sysStr})`);
                }
            }

            // Update summary
            const summaryEl = document.getElementById('calc-mode-summary');
            if (summaryEl) summaryEl.textContent = `Size: ${summaryLabel} • ${chosenLabels.join(', ')}`;

            // Visual effect
            const scanline = document.getElementById('calc-scanline');
            if(scanline) {
                scanline.style.animation = 'none';
                void scanline.offsetWidth;
                scanline.style.animation = 'scan 2.5s cubic-bezier(0.4, 0, 0.2, 1) forwards';
            }
        }

        function syncAreaMode(isUnknown) {
            const areaInput = document.getElementById('calc-area');
            const areaBucket = document.getElementById('calc-area-bucket');
            if (!areaInput || !areaBucket) return;
            if (isUnknown) {
                areaInput.style.display = 'none';
                areaInput.removeAttribute('required');
                areaInput.classList.remove('is-invalid');
                const errSpan = document.getElementById('err-calc-area');
                if (errSpan) {
                    errSpan.textContent = '';
                    errSpan.style.display = 'none';
                }
                areaBucket.style.display = 'block';
                areaBucket.setAttribute('required', 'true');
            } else {
                areaInput.style.display = 'block';
                areaInput.setAttribute('required', 'true');
                areaBucket.style.display = 'none';
                areaBucket.removeAttribute('required');
            }
        }

        // Safe prefill helpers for Edit Mode
        function setSelectValue(id, value) {
            const el = document.getElementById(id);
            if (!el || value === undefined || value === null) return;
            const target = String(value).trim();
            if (!target) return;
            const match = Array.from(el.options).find(opt => opt.value === target);
            if (match) {
                el.value = match.value;
            }
        }

        function setInputValue(id, value) {
            const el = document.getElementById(id);
            if (!el || value === undefined || value === null) return;
            el.value = String(value);
        }

        function normalizeDateValue(value) {
            if (value === undefined || value === null) return '';
            const match = String(value).trim().match(/^(\d{4}-\d{2}-\d{2})/);
            return match ? match[1] : '';
        }

        function prefillCalculator(p) {
            if (!p || typeof p !== 'object') return;

            // Step 1: Scope & Environment
            setSelectValue('calc-complexity', p.complexity);
            setSelectValue('q-purpose', p.purpose);

            const unknownToggle = document.getElementById('q-area-unknown');
            const isUnknown = Boolean(p.areaUnknown);
            if (unknownToggle) unknownToggle.checked = isUnknown;
            syncAreaMode(isUnknown);

            if (isUnknown) {
                const bucketVal = p.areaBucket !== undefined && p.areaBucket !== null
                    ? String(p.areaBucket)
                    : (p.area !== undefined && p.area !== null ? String(p.area) : '');
                setSelectValue('calc-area-bucket', bucketVal);
            } else if (p.area !== undefined && p.area !== null && String(p.area).trim() !== '') {
                setInputValue('calc-area', p.area);
            }

            // Step 2: Logistics, Access & Safety
            setSelectValue('q-access', p.access);
            setSelectValue('q-safety', p.safety);
            setSelectValue('q-power', p.power);
            const mobDate = normalizeDateValue(p.dateMob);
            if (mobDate) setInputValue('q-date-mob', mobDate);
            const dueDate = normalizeDateValue(p.dateDue);
            if (dueDate) setInputValue('q-date-due', dueDate);

            // Step 3: Accuracy & Survey Control
            setSelectValue('q-accuracy', p.accuracy);
            if (p.control) setSelectValue('q-control', p.control);

            // Step 4: Deliverables & BIM Details
            const validDelivIds = new Set(deliverables.map(d => d.id));
            const incomingDelivs = Array.isArray(p.deliverables)
                ? p.deliverables.map(v => String(v).trim().toLowerCase()).filter(v => validDelivIds.has(v))
                : [];
            selectedDelivs = new Set(incomingDelivs.length ? incomingDelivs : ['raw']);
            document.querySelectorAll('.calc-deliv-card').forEach(card => {
                card.classList.toggle('selected', selectedDelivs.has(card.dataset.id));
            });
            syncBimRowsVisibility();

            const rawLod = p.bimLevel ?? p.lod;
            if (rawLod !== undefined && rawLod !== null && String(rawLod).trim() !== '') {
                const lodMatch = String(rawLod).match(/(?:^|\D)(100|200|300|400)(?:\D|$)/);
                setSelectValue('q-bim-level', lodMatch ? lodMatch[1] : String(rawLod).trim());
            }

            if (Array.isArray(p.systems) && (p.systems.length > 0 || selectedDelivs.has('bim'))) {
                const sysSet = new Set(p.systems.map(s => String(s).trim().toLowerCase()));
                document.querySelectorAll('.calc-system-card').forEach(card => {
                    const cb = card.querySelector('.q-system-checkbox');
                    if (!cb) return;
                    const isChecked = sysSet.has(cb.value.toLowerCase());
                    cb.checked = isChecked;
                    card.classList.toggle('selected', isChecked);
                });
            }

            if (p.reference !== undefined && p.reference !== null) {
                setInputValue('q-reference', p.reference);
            }

            // Step 5: Client & Project Details
            if (p.company !== undefined && p.company !== null) setInputValue('q-company', p.company);
            const contactName = p.contact ?? p.contact_name;
            if (contactName !== undefined && contactName !== null) setInputValue('q-contact', contactName);
            if (p.phone !== undefined && p.phone !== null) setInputValue('q-phone', p.phone);
            if (p.email !== undefined && p.email !== null) {
                setInputValue('q-email', p.email);
                updateEmailDomainHint();
            }
            if (p.project !== undefined && p.project !== null) setInputValue('q-project', p.project);
            if (p.location !== undefined && p.location !== null) setInputValue('q-location', p.location);

            recalc();
        }

        // Wire inputs
        document.querySelectorAll('#scoping-form input, #scoping-form select').forEach(inp => {
            inp.addEventListener('input', () => {
                markEditDirty();
                recalc();
            });
            inp.addEventListener('change', () => {
                markEditDirty();
                recalc();
            });
        });

        // Make date inputs open calendar on click
        document.querySelectorAll('input[type="date"]').forEach(inp => {
            inp.addEventListener('click', function() {
                if(this.showPicker) this.showPicker();
            });
        });

        const areaUnknown = document.getElementById('q-area-unknown');
        if(areaUnknown) {
            areaUnknown.addEventListener('change', function() {
                syncAreaMode(this.checked);
                markEditDirty();
                recalc();
            });
        }

        // Initial calc
        recalc();

        // --- Edit Mode Detection & Bootstrap ---
        (async function initEditMode() {
            const urlParams = new URLSearchParams(window.location.search);
            const editId = (urlParams.get('edit') || '').trim();
            const editToken = (urlParams.get('token') || '').trim();
            if (!editId || !editToken) return;

            // Immediately strip sensitive query params from visible URL/history
            try {
                window.history.replaceState(null, '', window.location.pathname + (window.location.hash || '#estimator'));
            } catch (err) {
                // Ignore history API restrictions
            }

            renderEditBanner('loading');

            const estimatorEl = document.getElementById('estimator');
            if (estimatorEl) {
                const prefersReducedMotion = typeof window.matchMedia === 'function'
                    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                estimatorEl.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'start' });
            }

            try {
                const res = await fetch(`/api/quote?id=${encodeURIComponent(editId)}&token=${encodeURIComponent(editToken)}`, {
                    headers: { 'Accept': 'application/json' }
                });
                const data = await res.json().catch(() => ({}));

                if (res.ok && data && data.success) {
                    editState.active = true;
                    editState.leadId = data.leadId || editId;
                    editState.token = editToken;
                    editState.previousEstimate = data.estimate || '';
                    editState.justSaved = false;

                    prefillCalculator(data.payload || {});
                    updateWizardUI();
                    renderEditBanner('active', { previousEstimate: editState.previousEstimate });
                    return;
                }

                if (res.status === 409 || (data && data.locked)) {
                    renderEditBanner('warning', {
                        locked: true,
                        badge: 'Locked for Quoting',
                        title: 'This Scoping Questionnaire Is Locked',
                        message: (data && data.error) || 'Our engineering team is already reviewing or preparing a formal quotation for this project, so self-service edits are closed.',
                        project: data && data.project,
                        estimate: data && data.estimate
                    });
                    return;
                }

                renderEditBanner('warning', {
                    locked: false,
                    badge: 'Link Unavailable',
                    title: 'Unable to Load Saved Questionnaire',
                    message: (data && data.error) || 'This edit link is invalid or has expired. You can start a fresh estimate below or email our engineering team directly.'
                });
            } catch (err) {
                console.error('Failed to load saved scoping questionnaire:', err);
                renderEditBanner('warning', {
                    locked: false,
                    badge: 'Connection Error',
                    title: 'Could Not Retrieve Saved Questionnaire',
                    message: 'We ran into a network issue while loading your saved scoping details. Please reopen the edit link from your email to try again, start a fresh estimate below, or email our engineer directly.'
                });
            }
        })();
    }

    // --- Smart FAQ Chatbot Injection & Logic ---
    const chatWidgetHTML = `
        <div class="ai-chatbot-widget">
            <div class="ai-chat-window" id="ai-chat-window">
                <div class="ai-chat-header">
                    <h3><i class="ph ph-robot"></i> 3D Metrics Assistant</h3>
                    <button class="ai-close-btn" id="ai-close-btn"><i class="ph ph-x"></i></button>
                </div>
                <div class="ai-chat-messages" id="ai-chat-messages">
                    <div class="chat-bubble bot">
                        Hello! I'm the 3D Scan Metrics AI assistant. How can I help you today?
                    </div>
                    <div class="ai-quick-replies" id="ai-quick-replies">
                        <button class="ai-quick-reply-btn">How much does it cost?</button>
                        <button class="ai-quick-reply-btn">Where do you operate?</button>
                        <button class="ai-quick-reply-btn">What deliverables do you provide?</button>
                        <button class="ai-quick-reply-btn">How accurate are the scans?</button>
                    </div>
                </div>
                <div class="ai-chat-input-area">
                    <input type="text" id="ai-chat-input" class="ai-chat-input" placeholder="Type your question..." autocomplete="off">
                    <button id="ai-chat-send" class="ai-chat-send"><i class="ph ph-paper-plane-right" style="font-size: 1.2rem;"></i></button>
                </div>
            </div>
            <button class="ai-chat-btn" id="ai-chat-toggle"><i class="ph ph-chat-teardrop-dots"></i></button>
        </div>
    `;

    document.body.insertAdjacentHTML('beforeend', chatWidgetHTML);

    const chatWindow = document.getElementById('ai-chat-window');
    const chatToggleBtn = document.getElementById('ai-chat-toggle');
    const closeBtn = document.getElementById('ai-close-btn');
    const chatMessages = document.getElementById('ai-chat-messages');
    const chatInput = document.getElementById('ai-chat-input');
    const sendBtn = document.getElementById('ai-chat-send');
    const quickRepliesContainer = document.getElementById('ai-quick-replies');

    // Toggle chat window
    chatToggleBtn.addEventListener('click', () => {
        chatWindow.classList.add('active');
        chatToggleBtn.style.transform = 'scale(0)';
    });
    closeBtn.addEventListener('click', () => {
        chatWindow.classList.remove('active');
        chatToggleBtn.style.transform = 'scale(1)';
    });

    // Handle Quick Replies
    document.querySelectorAll('.ai-quick-reply-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const text = e.target.innerText;
            handleUserMessage(text);
            if(quickRepliesContainer) quickRepliesContainer.style.display = 'none'; // Hide after use
        });
    });

    // Send on click or enter
    sendBtn.addEventListener('click', () => {
        if(chatInput.value.trim()) handleUserMessage(chatInput.value);
    });
    chatInput.addEventListener('keypress', (e) => {
        if(e.key === 'Enter' && chatInput.value.trim()) {
            handleUserMessage(chatInput.value);
        }
    });

    function handleUserMessage(messageText) {
        // Add user message
        appendMessage(messageText, 'user');
        chatInput.value = '';
        if(quickRepliesContainer) quickRepliesContainer.style.display = 'none';

        // Show typing indicator
        const typingIndicator = document.createElement('div');
        typingIndicator.className = 'chat-bubble bot ai-typing-indicator';
        typingIndicator.innerHTML = '<span></span><span></span><span></span>';
        typingIndicator.id = 'typing-indicator';
        chatMessages.appendChild(typingIndicator);
        scrollToBottom();

        // Simulate network delay
        setTimeout(() => {
            document.getElementById('typing-indicator').remove();
            const response = generateBotResponse(messageText);
            appendMessage(response, 'bot');
        }, 1000);
    }

    function appendMessage(text, sender) {
        const msgDiv = document.createElement('div');
        msgDiv.className = `chat-bubble ${sender}`;
        msgDiv.innerHTML = text; // allow HTML in bot responses
        chatMessages.appendChild(msgDiv);
        scrollToBottom();
    }

    function scrollToBottom() {
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    function generateBotResponse(input) {
        const query = input.toLowerCase();
        
        if (query.includes('cost') || query.includes('price') || query.includes('how much') || query.includes('estimate')) {
            return "Pricing starts from a R2,500 mobilization fee (R4,500 minimum project floor) plus progressive per-square-meter rates based on site complexity, deliverables, and capture method (fast Hybrid TLS + SLAM or High-Precision Strict TLS). Use our <a href='/contact#estimator' style='color:var(--primary-cyan);'>Instant Scoping Calculator</a> for a tailored range!";
        }
        else if (query.includes('where') || query.includes('location') || query.includes('operate') || query.includes('city')) {
            return "We operate across South Africa! We have dedicated teams servicing Johannesburg, Cape Town, Durban, Pretoria, and Port Elizabeth.";
        }
        else if (query.includes('deliverable') || query.includes('format') || query.includes('file') || query.includes('get')) {
            return "We can deliver Raw Point Clouds (via our Cloud Viewer), 2D CAD Drawings, or full 3D BIM/Revit models depending on your project needs.";
        }
        else if (query.includes('accurate') || query.includes('accuracy') || query.includes('precision') || query.includes('tolerance')) {
            return "We offer two survey-grade workflows: Standard Hybrid (Terrestrial TLS control backbone + rapid mobile SLAM infill, ±5–10mm) for fast commercial and as-built capture, and High Precision (Terrestrial TLS only, ±2mm) for industrial plants, MEP tie-ins, and engineering tolerances.";
        }
        else if (query.includes('software') || query.includes('program') || query.includes('view') || query.includes('cad')) {
            return "You don't need any special software! We deliver point clouds via a highly intuitive, browser-based cloud platform where you can measure, crop, and share instantly.";
        }
        else if (query.includes('hello') || query.includes('hi') || query.includes('hey')) {
            return "Hello there! Let me know if you have any questions about our 3D scanning services.";
        }
        else {
            return "That's a great question, but I'm still learning! For detailed inquiries, please send an email to <strong>isaiah@3dscanmetrics.co.za</strong> or use our contact form.";
        }
    }


    const mobileMenuToggle = document.getElementById("mobile-menu-toggle");
    const navLinks = document.getElementById("nav-links");

    function setMenuOpen(open) {
        if (!navLinks || !mobileMenuToggle) return;
        navLinks.classList.toggle("active", open);
        document.body.classList.toggle("menu-open", open);
        const icon = mobileMenuToggle.querySelector("i");
        if (icon) {
            icon.classList.toggle("ph-list", !open);
            icon.classList.toggle("ph-x", open);
        }
        mobileMenuToggle.setAttribute("aria-expanded", open ? "true" : "false");
    }
    
    if (mobileMenuToggle && navLinks) {
        mobileMenuToggle.setAttribute("role", "button");
        mobileMenuToggle.setAttribute("aria-label", "Open menu");
        mobileMenuToggle.addEventListener("click", () => {
            setMenuOpen(!navLinks.classList.contains("active"));
        });
        navLinks.querySelectorAll(".dropdown > a").forEach((link) => {
            link.addEventListener("click", (e) => {
                if (window.innerWidth > 1024) return;
                e.preventDefault();
                const parent = link.parentElement;
                navLinks.querySelectorAll(".dropdown.open").forEach((el) => {
                    if (el !== parent) el.classList.remove("open");
                });
                parent.classList.toggle("open");
            });
        });
        navLinks.querySelectorAll(".dropdown-content a, li:not(.dropdown) > a").forEach((link) => {
            link.addEventListener("click", () => setMenuOpen(false));
        });
    }

    // --- POPIA Cookie Notice & Preferences ---
    (function initCookieConsent() {
        const CONSENT_KEY = 'metrics3d_cookie_consent';

        function getConsent() {
            try { return localStorage.getItem(CONSENT_KEY); } catch (e) { return null; }
        }

        function updateStatusText(val) {
            const statusEl = document.getElementById('cookie-pref-status');
            if (!statusEl) return;
            if (val === 'essential') {
                statusEl.textContent = 'Current setting: Essential cookies only (analytics & LinkedIn remarketing opted out).';
            } else if (val === 'all') {
                statusEl.textContent = 'Current setting: All cookies accepted (analytics & LinkedIn insights enabled).';
            } else {
                statusEl.textContent = 'Current setting: Default (no preference saved yet).';
            }
        }

        window.setMetricsCookieConsent = function(choice) {
            try { localStorage.setItem(CONSENT_KEY, choice); } catch (e) {}
            window['ga-disable-G-14BBDHYF9B'] = (choice === 'essential');
            const banner = document.getElementById('popia-cookie-banner');
            if (banner) banner.remove();
            updateStatusText(choice);
        };

        const saved = getConsent();
        if (saved === 'essential') {
            window['ga-disable-G-14BBDHYF9B'] = true;
        }
        updateStatusText(saved);

        if (saved) return;

        const banner = document.createElement('div');
        banner.id = 'popia-cookie-banner';
        banner.className = 'cookie-banner';
        banner.setAttribute('role', 'region');
        banner.setAttribute('aria-label', 'Cookie Notice');

        banner.innerHTML = `
            <div class="cookie-banner-content">
                <div class="cookie-banner-heading">
                    <span class="cookie-banner-badge" aria-hidden="true">POPIA</span>
                    <span class="cookie-banner-title">Privacy &amp; Cookie Notice</span>
                </div>
                <div class="cookie-banner-text">
                    We use cookies (Google Analytics &amp; LinkedIn Insight Tag) to improve site performance and B2B insights under POPIA.
                    <a href="/privacy-policy" class="cookie-banner-link">Privacy &amp; Cookies</a>
                </div>
            </div>
            <div class="cookie-banner-actions">
                <button type="button" id="popia-btn-essential" class="cookie-btn-essential">Essential Only</button>
                <button type="button" id="popia-btn-accept" class="cookie-btn-accept">Accept All</button>
            </div>
        `;

        document.body.appendChild(banner);
        const btnAccept = document.getElementById('popia-btn-accept');
        const btnEssential = document.getElementById('popia-btn-essential');
        if (btnAccept) btnAccept.addEventListener('click', () => window.setMetricsCookieConsent('all'));
        if (btnEssential) btnEssential.addEventListener('click', () => window.setMetricsCookieConsent('essential'));
    })();
