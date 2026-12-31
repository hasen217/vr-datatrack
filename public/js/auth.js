(() => {
  VR.initTheme();
  VR.initPasswordToggles();

  // If already signed in, redirect straight to the right portal
  (async () => {
    try {
      const res = await VR.apiFetch('/api/auth/me');
      if (res && res.user) {
        window.location.href = res.user.role === 'admin' ? '/admin' : '/employee';
      }
    } catch {
      // Not signed in; stay on current page
    }
  })();

  const form = document.getElementById('loginForm');
  if (!form) return;

  const portal = form.getAttribute('data-portal') || '';
  const errEl = document.getElementById('loginError');
  const btn = document.getElementById('loginSubmitBtn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    VR.showFormError(errEl, '');

    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      VR.showFormError(errEl, 'Please enter a valid email address.');
      return;
    }
    if (!password) {
      VR.showFormError(errEl, 'Please enter your password.');
      return;
    }

    const payload = { email, password };
    if (portal === 'admin' || portal === 'employee') {
      payload.expected_role = portal;
    }

    try {
      VR.setButtonLoading(btn, true, 'Signing in...');
      const res = await VR.apiFetch('/api/auth/login', {
        method: 'POST',
        body: payload
      });
      if (res.user.role === 'admin') {
        window.location.href = '/admin';
      } else {
        window.location.href = '/employee';
      }
    } catch (err) {
      VR.showFormError(errEl, err.message);
      VR.setButtonLoading(btn, false);
    }
  });
})();
