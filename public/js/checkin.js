(() => {
  const signupTab = document.getElementById('tab-signup');
  const returningTab = document.getElementById('tab-returning');
  const signupForm = document.getElementById('signup-form');
  const returningForm = document.getElementById('returning-form');
  const messageBox = document.getElementById('form-message');

  function showMessage(text, kind = 'info') {
    messageBox.textContent = text;
    messageBox.className = `form-message ${kind}`;
    messageBox.hidden = false;
  }

  function clearMessage() {
    messageBox.hidden = true;
    messageBox.textContent = '';
  }

  function switchTab(which) {
    clearMessage();
    const isSignup = which === 'signup';
    signupTab.classList.toggle('active', isSignup);
    returningTab.classList.toggle('active', !isSignup);
    signupTab.setAttribute('aria-selected', String(isSignup));
    returningTab.setAttribute('aria-selected', String(!isSignup));
    signupForm.hidden = !isSignup;
    returningForm.hidden = isSignup;
    if (isSignup) document.getElementById('signup-name').focus();
    else document.getElementById('returning-phone').focus();
  }

  signupTab.addEventListener('click', () => switchTab('signup'));
  returningTab.addEventListener('click', () => switchTab('returning'));
  document.getElementById('go-signup').addEventListener('click', () => switchTab('signup'));

  async function post(url, body) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, data };
  }

  signupForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearMessage();
    const submit = document.getElementById('signup-submit');
    submit.disabled = true;
    submit.textContent = 'Saving…';
    try {
      const body = {
        name: document.getElementById('signup-name').value,
        phone: document.getElementById('signup-phone').value,
        birthDate: document.getElementById('signup-birthdate').value,
        consent: document.getElementById('signup-consent').checked,
      };
      const { ok, data } = await post('/api/signup', body);
      if (!ok) {
        showMessage(data.error || 'Something went wrong. Please try again.', 'error');
        if (data.code === 'ALREADY_REGISTERED') {
          document.getElementById('returning-phone').value = body.phone;
          returningTab.dataset.suggest = '1';
        }
        return;
      }
      const consentNote = data.consent
        ? ' A welcome message is on its way to your WhatsApp.'
        : ' You have not opted in to WhatsApp messages — no messages will be sent.';
      showMessage(`Welcome, ${data.customer.name}! Your visit is logged.${consentNote}`, 'success');
      signupForm.reset();
      document.getElementById('signup-birthdate').max = data.today || '';
    } catch {
      showMessage('Could not reach the server. Please try again.', 'error');
    } finally {
      submit.disabled = false;
      submit.textContent = 'Join & check in';
    }
  });

  returningForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearMessage();
    const submit = document.getElementById('returning-submit');
    submit.disabled = true;
    submit.textContent = 'Checking…';
    try {
      const phone = document.getElementById('returning-phone').value;
      const { ok, data } = await post('/api/checkin', { phone });
      if (!ok) {
        showMessage(data.error || 'Something went wrong. Please try again.', 'error');
        if (data.code === 'NOT_FOUND') {
          document.getElementById('signup-phone').value = phone;
        }
        return;
      }
      const text = data.status === 'already_today'
        ? `Hi ${data.customer.name}, you've already checked in today. See you again soon!`
        : `Hi ${data.customer.name}, visit #${data.customer.visit_count} logged. Thanks for stopping by!`;
      showMessage(text, 'success');
      returningForm.reset();
    } catch {
      showMessage('Could not reach the server. Please try again.', 'error');
    } finally {
      submit.disabled = false;
      submit.textContent = 'Log my visit';
    }
  });
})();
