/* ============================================================================
   STFOMS Login Page Controller
   Purpose: Validate sign-in input, authenticate users, and establish their browser session.
   ============================================================================ */

import { authApi } from './api.js';
import { redirectIfAuthenticated, resolvePageUrl, setSession } from './auth.js';
import { applyGlobalTheme, clearAlert, renderAlert, showToast } from './ui.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEMO_PASSWORD = 'Password@123';

const form = document.getElementById('login-form');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const emailError = document.getElementById('email-error');
const passwordError = document.getElementById('password-error');
const alertContainer = document.getElementById('login-alert');
const submitBtn = document.getElementById('login-submit-btn');
const submitLabel = document.getElementById('login-btn-label');
const togglePasswordBtn = document.getElementById('toggle-password-btn');
const presetChips = document.querySelectorAll('#role-presets .preset-chip');

function setFieldError(input, errorEl, message) {
  if (message) {
    input.classList.add('is-invalid');
    errorEl.textContent = message;
  } else {
    input.classList.remove('is-invalid');
    errorEl.textContent = '';
  }
}

function validateForm() {
  const email = emailInput.value.trim();
  const password = passwordInput.value;
  let valid = true;

  if (!email) {
    setFieldError(emailInput, emailError, 'Email address is required.');
    valid = false;
  } else if (!EMAIL_RE.test(email)) {
    setFieldError(emailInput, emailError, 'Enter a valid email address.');
    valid = false;
  } else {
    setFieldError(emailInput, emailError, '');
  }

  if (!password) {
    setFieldError(passwordInput, passwordError, 'Password is required.');
    valid = false;
  } else if (password.length < 6) {
    setFieldError(passwordInput, passwordError, 'Password must be at least 6 characters.');
    valid = false;
  } else {
    setFieldError(passwordInput, passwordError, '');
  }

  return valid;
}

function setSubmitting(isLoading) {
  submitBtn.disabled = isLoading;
  if (isLoading) {
    submitLabel.innerHTML = '<span class="spinner" aria-hidden="true"></span> Signing in...';
  } else {
    submitLabel.textContent = 'Sign in';
  }
}

// Clear field errors on user input
emailInput.addEventListener('input', () => {
  setFieldError(emailInput, emailError, '');
  presetChips.forEach((chip) => {
    chip.classList.toggle('is-selected', chip.dataset.email === emailInput.value.trim());
  });

  applyGlobalTheme(localStorage.getItem('stfoms_theme') === 'dark' ? 'dark' : 'light');

  document.getElementById('login-theme-toggle')?.addEventListener('click', () => {
    applyGlobalTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  });
});

passwordInput.addEventListener('input', () => {
  setFieldError(passwordInput, passwordError, '');
});

// Toggle password visibility
togglePasswordBtn.addEventListener('click', () => {
  const isHidden = passwordInput.type === 'password';
  passwordInput.type = isHidden ? 'text' : 'password';
  togglePasswordBtn.textContent = isHidden ? 'Hide' : 'Show';
  togglePasswordBtn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
  togglePasswordBtn.setAttribute('aria-pressed', String(isHidden));
});

// Role preset bar: fill seeded email & Password@123 for direct API login testing
presetChips.forEach((chip) => {
  chip.addEventListener('click', () => {
    const presetEmail = chip.dataset.email || '';
    emailInput.value = presetEmail;
    passwordInput.value = DEMO_PASSWORD;
    clearAlert(alertContainer);
    setFieldError(emailInput, emailError, '');
    setFieldError(passwordInput, passwordError, '');

    presetChips.forEach((c) => c.classList.remove('is-selected'));
    chip.classList.add('is-selected');
    submitBtn.focus();
  });
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearAlert(alertContainer);

  if (!validateForm()) {
    return;
  }

  setSubmitting(true);
  try {
    const data = await authApi.login(emailInput.value.trim(), passwordInput.value);
    setSession({ token: data.token, user: data.user });
    showToast({
      type: 'success',
      title: 'Signed in',
      message: `Welcome back, ${data.user.name} (${data.user.role}).`,
    });
    window.location.replace(resolvePageUrl('dashboard.html'));
  } catch (err) {
    renderAlert(alertContainer, {
      type: 'danger',
      message: err?.message || 'Unable to sign in. Please verify your credentials.',
    });
  } finally {
    setSubmitting(false);
  }
});

// Redirect immediately if user already has an active session
redirectIfAuthenticated();
