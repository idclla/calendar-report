'use strict';
/* Client cards for the dashboard.
   Reads the same data the calendar app saves in this browser (localStorage "cc-portal-v2"). */

/* Change these two paths to match your folders. The client id is added as ?client=ID */
const CALENDAR_URL = '../calendar/calendar.html';
const BUDGET_URL = '../budget/budget.html';

const DATA_KEY = 'cc-portal-v2';
const DONE_STATUSES = ['approved', 'published', 'done'];

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function loadData() {
    try { return JSON.parse(localStorage.getItem(DATA_KEY)) || {}; } catch (e) { return {}; }
}

/* Progress = share of the client's content posts that are approved or published. */
function clientStats(client, posts) {
    const mine = posts.filter(p => p.clientId === client.id && p.type !== 'activity');
    const done = mine.filter(p => DONE_STATUSES.includes(p.status)).length;
    const count = status => mine.filter(p => p.status === status).length;
    return {
        total: mine.length,
        done,
        pct: mine.length ? Math.round(done / mine.length * 100) : 0,
        pending: count('pending'),
        revisions: count('revision')
    };
}

function clientCard(client, posts) {
    const s = clientStats(client, posts);
    const initials = client.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
    const q = '?client=' + encodeURIComponent(client.id);

    return `
    <article class="dashboard-card client-card">
        <div class="client-head">
            <div class="client-avatar" aria-hidden="true">${esc(initials)}</div>
            <div class="client-id">
                <h3>${esc(client.name)}</h3>
                <p>${esc(client.email || '')}</p>
            </div>
        </div>

        <div class="client-chips">
            <span><b>${s.pending}</b> pending</span>
            <span><b>${s.revisions}</b> revisions</span>
            <span><b>${s.total}</b> posts</span>
        </div>

        <div class="client-progress">
            <div class="progress-track" role="progressbar" aria-label="${esc(client.name)} progress"
                 aria-valuemin="0" aria-valuemax="100" aria-valuenow="${s.pct}">
                <div class="progress-fill" style="width:${s.pct}%"></div>
            </div>
            <div class="progress-caption">
                <span>${s.done} of ${s.total} posts approved</span>
                <span>${s.pct}%</span>
            </div>
        </div>

        <div class="client-actions">
            <a class="client-btn primary" href="${CALENDAR_URL}${q}">
                <i data-lucide="calendar"></i> Open calendar
            </a>
            <a class="client-btn" href="${BUDGET_URL}${q}">
                <i data-lucide="wallet"></i> Budget &amp; goals
            </a>
        </div>
    </article>`;
}

function renderClients() {
    const grid = document.getElementById('clientGrid');
    if (!grid) return;

    const data = loadData();
    const clients = Array.isArray(data.clients) ? data.clients : [];
    const posts = Array.isArray(data.posts) ? data.posts : [];
    const q = (document.getElementById('clientSearch')?.value || '').trim().toLowerCase();
    const shown = clients.filter(c => (c.name || '').toLowerCase().includes(q));

    grid.innerHTML = shown.length
        ? shown.map(c => clientCard(c, posts)).join('')
        : `<p class="client-empty">${clients.length ? 'No clients match your search.' : 'No clients yet. Clients you add will appear here.'}</p>`;

    if (window.lucide) lucide.createIcons();
}

document.getElementById('clientSearch')?.addEventListener('input', renderClients);
/* Keep the cards up to date if the calendar app changes data in another tab */
window.addEventListener('storage', e => { if (e.key === DATA_KEY) renderClients(); });
renderClients();


/* ========================================
   ADD CLIENT
======================================== */

const genPw = () => {
    const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    return [...crypto.getRandomValues(new Uint32Array(10))].map(n => chars[n % chars.length]).join('');
};

function saveData(data) {
    try { localStorage.setItem(DATA_KEY, JSON.stringify(data)); return true; } catch (e) { return false; }
}

function showToast(message) {
    let t = document.getElementById('cmToast');
    if (!t) { t = document.createElement('div'); t.id = 'cmToast'; t.className = 'cm-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = message;
    t.classList.add('show');
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => t.classList.remove('show'), 2600);
}

function copyLogin(email, password) {
    const text = `Email: ${email}\nPassword: ${password}`;
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject())
        .then(() => showToast('Login details copied.'), () => showToast('Couldn’t copy. Select the details and copy them manually.'));
}

function closeClientModal() {
    document.getElementById('clientModal')?.remove();
    document.removeEventListener('keydown', onModalKey);
}
function onModalKey(e) { if (e.key === 'Escape') closeClientModal(); }

/* Returns an error {field, message} or the cleaned values */
function validateClient(data) {
    const name = document.getElementById('cf-name').value.trim();
    const email = document.getElementById('cf-email').value.trim();
    const password = document.getElementById('cf-pw').value.trim();
    const phone = document.getElementById('cf-phone').value.trim();
    let website = document.getElementById('cf-web').value.trim();
    const fail = (field, message) => ({ error: { field, message } });

    if (!name) return fail('cf-name', 'Enter the client name.');
    if (!/^\S+@\S+\.\S+$/.test(email)) return fail('cf-email', 'Enter a valid login email.');
    if ((data.clients || []).some(c => (c.name || '').toLowerCase() === name.toLowerCase())) return fail('cf-name', 'A client with that name already exists.');

    const admins = typeof ADMIN_ACCOUNTS !== 'undefined' ? ADMIN_ACCOUNTS : [];
    const used = [...(data.clients || []), ...(data.pms || []), ...(data.execs || []), ...admins]
        .some(u => (u.email || '').toLowerCase() === email.toLowerCase());
    if (used) return fail('cf-email', 'That email is already used by another account.');

    if (password.length < 8) return fail('cf-pw', 'The temporary password needs at least 8 characters.');
    if (phone && !/^[+\d][\d\s().-]{5,}$/.test(phone)) return fail('cf-phone', 'Enter a valid contact number, or leave it blank.');

    if (website) {
        if (!/^https?:\/\//i.test(website)) website = 'https://' + website;
        let ok = false;
        try { ok = /\./.test(new URL(website).hostname); } catch (e) { }
        if (!ok) return fail('cf-web', 'Enter a valid website address, or leave it blank.');
    }
    return { name, email, password, phone, website };
}

function openClientModal() {
    closeClientModal();
    const modal = document.createElement('div');
    modal.id = 'clientModal';
    modal.className = 'cm-backdrop';
    modal.innerHTML = `
    <div class="cm-sheet" role="dialog" aria-modal="true" aria-labelledby="cmTitle">
        <div class="cm-head">
            <div>
                <h2 id="cmTitle">Add client</h2>
                <p>Create their login, then share the details with them.</p>
            </div>
            <button type="button" class="cm-x" data-cm="close" aria-label="Close"><i data-lucide="x"></i></button>
        </div>

        <form id="clientForm" novalidate>
            <label>Client name
                <input id="cf-name" autocomplete="off">
            </label>

            <label>Login email
                <input id="cf-email" type="email" autocomplete="off">
            </label>

            <div class="cm-row">
                <label>Contact number <em>Optional</em>
                    <input id="cf-phone" type="tel" autocomplete="off" placeholder="e.g. +63 912 345 6789">
                </label>
                <label>Website <em>Optional</em>
                    <input id="cf-web" inputmode="url" autocomplete="off" placeholder="e.g. www.example.com">
                </label>
            </div>

            <label>Temporary password
                <span class="cm-pw">
                    <input id="cf-pw" autocomplete="off" value="${genPw()}">
                    <button type="button" class="client-btn" data-cm="gen"><i data-lucide="refresh-cw"></i> Generate</button>
                </span>
            </label>
            <p class="cm-hint">They can change the password after signing in.</p>
            <p class="cm-error" id="cf-err" role="alert"></p>

            <div class="cm-actions">
                <button type="button" class="client-btn" data-cm="close">Cancel</button>
                <button type="button" class="client-btn" data-cm="copy"><i data-lucide="copy"></i> Copy login</button>
                <button type="submit" class="client-btn primary">Add client</button>
            </div>
        </form>
    </div>`;
    document.body.appendChild(modal);
    document.addEventListener('keydown', onModalKey);
    if (window.lucide) lucide.createIcons();
    document.getElementById('cf-name').focus();

    modal.addEventListener('click', e => {
        if (e.target === modal) return closeClientModal();
        const btn = e.target.closest('[data-cm]');
        if (!btn) return;
        const action = btn.dataset.cm;
        if (action === 'close') closeClientModal();
        else if (action === 'gen') document.getElementById('cf-pw').value = genPw();
        else if (action === 'copy') copyLogin(document.getElementById('cf-email').value.trim(), document.getElementById('cf-pw').value.trim());
    });

    document.getElementById('clientForm').addEventListener('submit', e => {
        e.preventDefault();
        const data = loadData();
        const result = validateClient(data);
        const err = document.getElementById('cf-err');

        if (result.error) {
            err.textContent = result.error.message;
            document.getElementById(result.error.field).focus();
            return;
        }

        data.nextId = data.nextId || 1;
        data.clients = data.clients || [];
        data.posts = data.posts || [];
        data.pms = data.pms || [];
        data.execs = data.execs || [];
        data.clients.push({
            id: data.nextId++,
            name: result.name,
            email: result.email,
            password: result.password,
            pwChanged: false,
            pmId: null,
            phone: result.phone,
            website: result.website
        });

        if (!saveData(data)) { err.textContent = 'Storage is full. The client could not be saved.'; return; }
        renderClients();
        showCreated(result);
    });
}

/* Confirmation view: shows the login details to share */
function showCreated(c) {
    const sheet = document.querySelector('#clientModal .cm-sheet');
    if (!sheet) return;
    sheet.innerHTML = `
        <div class="cm-head">
            <div>
                <h2>Client added</h2>
                <p>Share these login details with ${esc(c.name)}. They can change the password after signing in.</p>
            </div>
            <button type="button" class="cm-x" data-cm="close" aria-label="Close"><i data-lucide="x"></i></button>
        </div>
        <div class="cm-creds">
            <div><span>Email</span><b>${esc(c.email)}</b></div>
            <div><span>Password</span><b>${esc(c.password)}</b></div>
        </div>
        <div class="cm-actions">
            <button type="button" class="client-btn" data-cm="copy"><i data-lucide="copy"></i> Copy login</button>
            <button type="button" class="client-btn primary" data-cm="close">Done</button>
        </div>`;
    sheet.querySelector('[data-cm=copy]').addEventListener('click', () => copyLogin(c.email, c.password));
    if (window.lucide) lucide.createIcons();
}

document.getElementById('addClientBtn')?.addEventListener('click', openClientModal);
