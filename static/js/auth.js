/**
 * auth.js — AI_CHATBOT Login Page Interactions
 * Handles: password toggle, form submit UX, remember me
 */

'use strict';

/* ====================================================
   Password Visibility Toggle
   ==================================================== */
function toggleLoginPassword() {
    const pwdInput = document.getElementById('password');
    const eyeOpen = document.getElementById('eyeOpen');
    const eyeClosed = document.getElementById('eyeClosed');

    if (!pwdInput) return;

    const isHidden = pwdInput.type === 'password';
    pwdInput.type = isHidden ? 'text' : 'password';

    if (eyeOpen) eyeOpen.style.display = isHidden ? 'none' : 'block';
    if (eyeClosed) eyeClosed.style.display = isHidden ? 'block' : 'none';
}

/* Also expose as generic helper for other pages */
function togglePassword(fieldId) {
    const field = document.getElementById(fieldId);
    if (!field) return;
    field.type = (field.type === 'password') ? 'text' : 'password';
}

/* ====================================================
   Login Form Submit — Loading State
   ==================================================== */
(function initLoginForm() {
    const form = document.getElementById('loginForm');
    const btn = document.getElementById('signinBtn');

    if (!form || !btn) return;

    form.addEventListener('submit', function (e) {
        // Basic client-side validation
        const email = document.getElementById('email');
        const password = document.getElementById('password');

        if (email && !email.value.trim()) {
            e.preventDefault();
            shakeInput(email);
            return;
        }
        if (password && !password.value.trim()) {
            e.preventDefault();
            shakeInput(password);
            return;
        }

        // Show loading state
        btn.classList.add('loading');
        btn.disabled = true;
    });
})();

/* ====================================================
   Google Button — Loading State
   ==================================================== */
(function initGoogleBtn() {
    const btn = document.getElementById('googleLoginBtn');
    if (!btn) return;

    btn.addEventListener('click', function () {
        btn.style.opacity = '0.7';
        btn.style.pointerEvents = 'none';
    });
})();

/* ====================================================
   Shake animation for empty inputs
   ==================================================== */
function shakeInput(el) {
    el.style.animation = 'none';
    el.style.borderColor = 'rgba(239, 68, 68, 0.7)';
    el.style.boxShadow = '0 0 0 4px rgba(239, 68, 68, 0.15)';

    // Reset after 1.5s
    setTimeout(function () {
        el.style.borderColor = '';
        el.style.boxShadow = '';
    }, 1500);
}

/* ====================================================
   Restore button if browser navigates back
   ==================================================== */
window.addEventListener('pageshow', function (e) {
    const btn = document.getElementById('signinBtn');
    if (btn) {
        btn.classList.remove('loading');
        btn.disabled = false;
    }
    const gBtn = document.getElementById('googleLoginBtn');
    if (gBtn) {
        gBtn.style.opacity = '';
        gBtn.style.pointerEvents = '';
    }
});
