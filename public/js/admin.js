(() => {
  const loginView = document.getElementById('login-view');
  const appView = document.getElementById('app-view');
  const alertBox = document.getElementById('dashboard-alert');
  const loginError = document.getElementById('login-error');

  const state = {
    customers: [],
    search: '',
    filter: 'all',
    sort: 'recent',
    msgStatus: 'all',
    settings: null,
    today: '',
    // Fields the owner can edit in the settings form
    settingKeys: [
      'bakery_name', 'shop_timezone', 'inactive_days_1', 'inactive_days_2', 'birthday_days_ahead',
      'welcome_message', 'birthday_offer', 'birthday_message',
      'inactive_offer', 'inactive_message_1', 'inactive_message_2',
    ],
  };

  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch]);
  const fmtPhone = (phone) => phone ? `+${String(phone).replace(/^\+/, '')}` : '—';
  const fmtNum = (n) => Number(n || 0).toLocaleString();

  function showAlert(text, kind = 'success') {
    alertBox.textContent = text;
    alertBox.className = `form-message ${kind}`;
    alertBox.hidden = false;
  }
  function hideAlert() { alertBox.hidden = true; }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
    if (res.status === 401 && !url.endsWith('/api/admin/login')) {
      showLogin();
      throw new Error('Session expired. Please sign in again.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  function showLogin(message = '') {
    loginView.hidden = false;
    appView.hidden = true;
    if (message) {
      loginError.textContent = message;
      loginError.hidden = false;
    } else {
      loginError.hidden = true;
    }
    document.getElementById('owner-password').focus();
  }

  function showApp() {
    loginView.hidden = true;
    appView.hidden = false;
  }

  // ---------- Tabs ----------
  function activateTab(name) {
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === name);
    });
    document.querySelectorAll('.admin-section').forEach((sec) => {
      sec.hidden = sec.id !== `tab-${name}`;
    });
    hideAlert();
    if (name === 'overview') loadOverview();
    if (name === 'customers') loadCustomers();
    if (name === 'messages') loadMessages();
    if (name === 'settings') loadSettings();
  }
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
  });

  // ---------- Login / logout ----------
  document.getElementById('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = document.getElementById('login-submit');
    submit.disabled = true;
    submit.textContent = 'Signing in…';
    loginError.hidden = true;
    try {
      await api('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ password: document.getElementById('owner-password').value }),
      });
      document.getElementById('owner-password').value = '';
      showApp();
      await activateTab('overview');
    } catch (err) {
      loginError.textContent = err.message;
      loginError.hidden = false;
    } finally {
      submit.disabled = false;
      submit.textContent = 'Sign in';
    }
  });

  document.getElementById('logout-btn').addEventListener('click', async () => {
    try { await api('/api/admin/logout', { method: 'POST', body: '{}' }); } catch { /* ignore */ }
    showLogin();
  });

  // ---------- Overview ----------
  function statCard(label, value, sub = '') {
    return `<div class="stat-card"><div class="stat-label">${esc(label)}</div><div class="stat-value">${esc(value)}</div>${sub ? `<div class="stat-sub">${esc(sub)}</div>` : ''}</div>`;
  }

  const plural = (n, word) => `${fmtNum(n)} ${word}${n === 1 ? '' : 's'}`;

  function breakdownBox(title, data) {
    const total = Number(data.visits || 0);
    const pct = total ? Math.round((data.newCustomers / total) * 100) : 0;
    return `<div class="breakdown-box">
      <h4>${esc(title)} · ${plural(total, 'visit')}</h4>
      <div class="split-bar"><div class="split-new" style="width:${pct}%"></div><div class="split-returning" style="width:${100 - pct}%"></div></div>
      <div class="split-legend">
        <span><i class="dot" style="background:var(--accent)"></i>New customers: <strong>${fmtNum(data.newCustomers)}</strong></span>
        <span><i class="dot" style="background:var(--gold)"></i>Returning: <strong>${fmtNum(data.returningCustomers)}</strong></span>
      </div>
    </div>`;
  }

  async function loadOverview() {
    try {
      const s = await api('/api/admin/overview');
      document.getElementById('overview-date').textContent = `Shop date: ${s.today.date} · ${s.settings.shop_timezone}`;
      document.getElementById('stats-grid').innerHTML = [
        statCard("Today's visits", fmtNum(s.today.visits), `${fmtNum(s.today.newCustomers)} new · ${fmtNum(s.today.returningCustomers)} returning`),
        statCard("This month's visits", fmtNum(s.month.visits), `${fmtNum(s.month.newCustomers)} new · ${fmtNum(s.month.returningCustomers)} returning`),
        statCard('Total visits', fmtNum(s.total.visits), `${plural(s.total.newCustomers, 'first visit')} · ${plural(s.total.returningCustomers, 'repeat visit')}`),
        statCard('Customers', fmtNum(s.customers.total), `${fmtNum(s.customers.opted_in)} opted in · ${fmtNum(s.customers.stopped)} stopped`),
        statCard('Inactive customers', fmtNum(s.customers.inactive), `No visit in ${esc(s.settings.inactive_days_1)} days`),
        statCard('Upcoming birthdays', fmtNum(s.customers.upcoming_birthdays), `Next ${esc(s.settings.birthday_days_ahead)} days`),
      ].join('');
      document.getElementById('breakdown-grid').innerHTML = [
        breakdownBox('Today', s.today),
        breakdownBox('This month', s.month),
        breakdownBox('All time', s.total),
      ].join('');
      document.getElementById('message-stats').innerHTML = [
        statCard('Sent', fmtNum(s.messages.sent || 0)),
        statCard('Delivered', fmtNum(s.messages.delivered || 0)),
        statCard('Failed', fmtNum(s.messages.failed || 0)),
      ].join('');
    } catch (err) { showAlert(err.message, 'error'); }
  }

  // ---------- Customers ----------
  function customerBadges(c) {
    const badges = [];
    if (c.opted_out) badges.push('<span class="badge stopped">STOP</span>');
    else if (c.consent) badges.push('<span class="badge opted-in">Opted in</span>');
    else badges.push('<span class="badge no-consent">No consent</span>');
    if (c.is_inactive) badges.push('<span class="badge inactive">Inactive</span>');
    if (c.has_upcoming_birthday) badges.push('<span class="badge upcoming">Birthday soon</span>');
    return badges.join(' ');
  }

  function renderCustomers() {
    let rows = [...state.customers];
    if (state.sort === 'visits') rows.sort((a, b) => b.visit_count - a.visit_count || a.name.localeCompare(b.name));
    else if (state.sort === 'name') rows.sort((a, b) => a.name.localeCompare(b.name));
    else if (state.sort === 'last_visit') rows.sort((a, b) => String(b.last_visit || '').localeCompare(String(a.last_visit || '')));
    else rows.sort((a, b) => b.id - a.id);

    document.getElementById('customer-count').textContent = `${rows.length} customer${rows.length === 1 ? '' : 's'} shown`;
    const body = document.getElementById('customers-body');
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="8" class="empty-state">No customers match your search or filters.</td></tr>';
      return;
    }
    body.innerHTML = rows.map((c) => `
      <tr>
        <td><span class="cell-name">${esc(c.name)}</span><span class="cell-sub">Since ${esc(c.created_at.slice(0, 10))}</span></td>
        <td>${esc(fmtPhone(c.phone))}</td>
        <td>${esc(c.birth_date)}</td>
        <td>${esc(c.first_visit || '—')}</td>
        <td>${esc(c.last_visit || '—')}<span class="cell-sub">${c.days_since_visit === null ? '' : `${c.days_since_visit}d ago`}</span></td>
        <td><strong>${fmtNum(c.visit_count)}</strong></td>
        <td>${customerBadges(c)}</td>
        <td>
          <button type="button" class="btn btn-secondary btn-sm" data-action="optout" data-id="${c.id}" data-current="${c.opted_out ? '1' : '0'}">${c.opted_out ? 'Re-opt in' : 'Mark STOP'}</button>
          <button type="button" class="btn btn-danger btn-sm" data-action="delete" data-id="${c.id}" data-name="${esc(c.name)}">Delete</button>
        </td>
      </tr>`).join('');
  }

  async function loadCustomers() {
    try {
      const query = new URLSearchParams();
      if (state.search) query.set('search', state.search);
      if (state.filter !== 'all') query.set('filter', state.filter);
      const data = await api(`/api/admin/customers?${query.toString()}`);
      state.customers = data.customers;
      state.today = data.today;
      renderCustomers();
    } catch (err) { showAlert(err.message, 'error'); }
  }

  let searchTimer = null;
  document.getElementById('customer-search').addEventListener('input', (event) => {
    clearTimeout(searchTimer);
    state.search = event.target.value.trim();
    searchTimer = setTimeout(loadCustomers, 200);
  });
  document.getElementById('customer-sort').addEventListener('change', (event) => {
    state.sort = event.target.value;
    renderCustomers();
  });
  document.querySelectorAll('[data-filter]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('[data-filter]').forEach((c) => c.classList.toggle('active', c === chip));
      state.filter = chip.dataset.filter;
      loadCustomers();
    });
  });

  document.getElementById('customers-body').addEventListener('click', async (event) => {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    if (btn.dataset.action === 'optout') {
      const optedOut = btn.dataset.current !== '1';
      if (!window.confirm(optedOut ? 'Mark this customer as STOP? They will never receive automated WhatsApp messages.' : 'Allow WhatsApp messages to this customer again?')) return;
      try {
        await api(`/api/admin/customers/${id}/optout`, { method: 'POST', body: JSON.stringify({ optedOut }) });
        showAlert(optedOut ? 'Customer marked as STOP.' : 'Customer opted back in.');
        await loadCustomers();
      } catch (err) { showAlert(err.message, 'error'); }
    } else if (btn.dataset.action === 'delete') {
      if (!window.confirm(`Permanently delete ${btn.dataset.name} and their visit history?`)) return;
      try {
        await api(`/api/admin/customers/${id}`, { method: 'DELETE' });
        showAlert('Customer deleted.');
        await loadCustomers();
      } catch (err) { showAlert(err.message, 'error'); }
    }
  });

  document.getElementById('export-btn').addEventListener('click', () => {
    const query = new URLSearchParams();
    if (state.search) query.set('search', state.search);
    if (state.filter !== 'all') query.set('filter', state.filter);
    window.location.href = `/api/admin/customers/export?${query.toString()}`;
  });

  // ---------- Message history ----------
  async function loadMessages() {
    try {
      const query = state.msgStatus === 'all' ? '' : `?status=${encodeURIComponent(state.msgStatus)}`;
      const data = await api(`/api/admin/messages${query}`);
      const body = document.getElementById('messages-body');
      const label = {
        welcome: 'Welcome', birthday: 'Birthday wish',
        inactive_10: 'Inactive offer', inactive_20: 'We miss you',
      };
      if (!data.messages.length) {
        body.innerHTML = '<tr><td colspan="5" class="empty-state">No messages recorded yet.</td></tr>';
        return;
      }
      body.innerHTML = data.messages.map((m) => `
        <tr>
          <td>${esc(m.created_at.replace('T', ' ').slice(0, 19))} UTC</td>
          <td><span class="cell-name">${esc(m.customer_name || 'Deleted customer')}</span><span class="cell-sub">${esc(fmtPhone(m.phone))}</span></td>
          <td>${esc(label[m.template_key] || m.template_key)}<span class="cell-sub">${esc(m.template_name)}</span></td>
          <td><span class="badge ${esc(m.status)}">${esc(m.status)}</span>${m.simulated ? ' <span class="badge simulated">simulated</span>' : ''}</td>
          <td>${esc(m.error_message || (m.error_code ? `Error ${m.error_code}` : m.wamid || '—'))}</td>
        </tr>`).join('');
    } catch (err) { showAlert(err.message, 'error'); }
  }

  document.querySelectorAll('[data-msg-status]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('[data-msg-status]').forEach((c) => c.classList.toggle('active', c === chip));
      state.msgStatus = chip.dataset.msgStatus;
      loadMessages();
    });
  });
  document.getElementById('refresh-messages').addEventListener('click', loadMessages);

  // ---------- Settings ----------
  async function loadSettings() {
    try {
      const data = await api('/api/admin/settings');
      state.settings = data.settings;
      for (const key of state.settingKeys) {
        const input = document.getElementById(`set-${key}`);
        if (input && data.settings[key] !== undefined) input.value = data.settings[key];
      }
      const notice = document.getElementById('settings-notice');
      if (data.whatsappMode === 'simulated') {
        notice.textContent = 'WhatsApp is in SIMULATED mode: messages are recorded in history but not actually sent. Add your Meta Cloud API credentials to .env to send real messages.';
        notice.hidden = false;
      } else {
        notice.textContent = 'WhatsApp is LIVE. Only customers with consent and without STOP receive messages.';
        notice.className = 'notice info';
        notice.hidden = false;
      }
      document.getElementById('template-list').innerHTML = Object.entries(data.templates)
        .map(([key, name]) => `<li><strong>${esc(key)}</strong>: <code>${esc(name)}</code></li>`).join('');
    } catch (err) { showAlert(err.message, 'error'); }
  }

  document.getElementById('settings-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = document.getElementById('settings-submit');
    submit.disabled = true;
    const payload = {};
    for (const key of state.settingKeys) {
      payload[key] = document.getElementById(`set-${key}`).value.trim();
    }
    try {
      await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(payload) });
      showAlert('Settings saved.');
    } catch (err) { showAlert(err.message, 'error'); }
    finally { submit.disabled = false; }
  });

  document.getElementById('run-daily-btn').addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Running…';
    try {
      const data = await api('/api/admin/cron/run', { method: 'POST', body: '{}' });
      showAlert(`Daily check complete: ${data.result.sent} message(s) queued, ${data.result.skipped} skipped.`);
      await loadSettings();
    } catch (err) { showAlert(err.message, 'error'); }
    finally { btn.disabled = false; btn.textContent = 'Run daily check now'; }
  });

  // ---------- Init ----------
  (async () => {
    try {
      const session = await api('/api/admin/session');
      const modeNotice = document.getElementById('mode-notice');
      if (session.whatsapp.simulated) {
        modeNotice.textContent = 'WhatsApp simulation mode — no real messages are sent until Meta credentials are added.';
        modeNotice.hidden = false;
      }
      if (session.authenticated) {
        showApp();
        await activateTab('overview');
      } else {
        showLogin(!session.passwordConfigured ? 'Run "npm run setup" to create the owner password.' : '');
      }
    } catch {
      showLogin();
    }
  })();
})();
