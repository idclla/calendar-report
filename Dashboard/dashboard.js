/* Dashboard: account menu (change password, sign out), overview numbers, client cards, and Add client.
   Client accounts live in localStorage "cc-portal-v2".
   Each client's calendar is saved under its own keys (the same ones the calendar and the client portal use):
     onepoint-content-items:<clientId>      the posts
     onepoint-content-approvals:<clientId>  one approval per month
   Wrapped in a function so its names can't clash with sidebar.js or other scripts.
   Styles for the menu and pop-up forms are injected from here, so no extra CSS is needed. */
(() => {
    'use strict';

    /* Paths from this page. Folder names are case-sensitive on most web servers. */
    const LOGIN_URL = '../login/login.html';
    const CALENDAR_URL = '../Calendar/calendar.html';
    const BUDGET_URL = '';   // no Budget page yet. Set a path here and the "Budget & goals" button appears.

    const DATA_KEY = 'cc-portal-v2';
    const ITEMS_KEY = id => 'onepoint-content-items:' + id;
    const APPROVAL_KEY = id => 'onepoint-content-approvals:' + id;
    const ROLE_LABEL = { admin: 'Administrator', exec: 'Executive', pm: 'Project manager', client: 'Client' };

    const $ = (s, e = document) => e.querySelector(s);
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const icons = () => { if (window.lucide) window.lucide.createIcons(); };
    const two = n => String(n).padStart(2, '0');

    /* Who is signed in. Anyone who isn't (admins included, they have their own page) is sent to the login page. */
    const me = typeof Auth !== 'undefined' ? Auth.requireRole(['pm', 'exec'], LOGIN_URL) : null;
    if (typeof Auth === 'undefined') console.error('auth.js is not loaded. Add ../accounts.js and ../auth.js to dashboard.html.');
    if (!me) return;

    function loadData() {
        try { return JSON.parse(localStorage.getItem(DATA_KEY)) || {}; } catch (e) { return {}; }
    }
    function saveData(data) {
        try { localStorage.setItem(DATA_KEY, JSON.stringify(data)); return true; } catch (e) { return false; }
    }
    function readJSON(key, fallback) {
        try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
    }

    /* ========================================
       STYLES (menu + pop-up forms + overview grid)
    ======================================== */
    const CSS = `
.stats-grid{grid-template-columns:repeat(3,1fr)}
@media(max-width:800px){.stats-grid{grid-template-columns:1fr}}
.client-chips{flex-wrap:wrap}
.account{position:relative}
.account>summary{list-style:none;cursor:pointer;user-select:none}
.account>summary::-webkit-details-marker{display:none}
.account-pop{position:absolute;right:0;top:calc(100% + 8px);z-index:50;min-width:220px;padding:6px;border:1px solid #ececec;border-radius:10px;background:#fff;box-shadow:0 8px 24px rgba(0,0,0,.12)}
.account-who{display:grid;padding:8px 12px 10px;margin-bottom:4px;border-bottom:1px solid #f0f0f0}
.account-who b{font-size:12px;font-weight:600}
.account-who span{color:#959595;font-size:10px}
.account-pop button{display:flex;align-items:center;gap:8px;width:100%;padding:9px 12px;border:0;border-radius:7px;background:none;color:#2f2f2f;font:inherit;font-size:11px;font-weight:600;text-align:left;cursor:pointer}
.account-pop button:hover{background:#fdeced;color:#d4202c}
.account-pop button svg{width:14px;height:14px}
.cm-backdrop{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;padding:16px;background:rgba(28,28,30,.45)}
.cm-sheet{width:min(520px,100%);max-height:92vh;overflow:auto;padding:24px;border-radius:14px;background:#fff;color:#2f2f2f;box-shadow:0 20px 50px rgba(0,0,0,.18);font-family:inherit}
.cm-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:18px}
.cm-head h2{margin:0;font-size:16px;font-weight:600}
.cm-head p{margin:5px 0 0;color:#959595;font-size:11px}
.cm-x{display:grid;place-items:center;width:30px;height:30px;border:0;border-radius:8px;background:none;color:#777;cursor:pointer}
.cm-x:hover{background:#f3f3f3}
.cm-x svg{width:16px;height:16px}
.cm-form{display:grid;gap:14px}
.cm-form label{display:grid;gap:6px;color:#444;font-size:11px;font-weight:600}
.cm-form label em{margin-left:4px;color:#a3a3a3;font-size:10px;font-style:normal;font-weight:400}
.cm-form input{width:100%;padding:10px 12px;border:1px solid #e0e0e0;border-radius:9px;background:#fff;color:#2f2f2f;font:inherit;font-size:12px;font-weight:400}
.cm-form input:focus{outline:none;border-color:#d4202c}
.cm-row{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.cm-pw{display:flex;gap:8px}
.cm-pw input{flex:1;min-width:0}
.cm-hint{margin:-6px 0 0;color:#959595;font-size:10px}
.cm-error{margin:0;min-height:14px;color:#a8161f;font-size:11px}
.cm-actions{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:9px;margin-top:4px;padding-top:16px;border-top:1px solid #f0f0f0}
.cm-sheet>.cm-actions{margin-top:20px}
.cm-btn{display:inline-flex;align-items:center;gap:6px;padding:9px 13px;border:1px solid #dcdcdc;border-radius:9px;background:#fff;color:#2f2f2f;font:inherit;font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap}
.cm-btn svg{width:14px;height:14px}
.cm-btn:hover{border-color:#d4202c;color:#d4202c}
.cm-btn.primary{background:#d4202c;border-color:#d4202c;color:#fff}
.cm-btn.primary:hover{background:#a8161f;border-color:#a8161f;color:#fff}
.cm-creds{display:grid;gap:10px;padding:14px;border-radius:10px;background:#f7f7f7}
.cm-creds div{display:flex;justify-content:space-between;gap:12px;font-size:12px}
.cm-creds span{color:#959595}
.cm-creds b{font-weight:600;word-break:break-all;text-align:right}
.cm-toast{position:fixed;left:50%;bottom:24px;z-index:10000;padding:10px 18px;border-radius:9px;background:#1c1c1e;color:#fff;font-size:11px;opacity:0;pointer-events:none;transform:translate(-50%,16px);transition:opacity .2s ease,transform .2s ease}
.cm-toast.show{opacity:1;transform:translate(-50%,0)}
@media(max-width:600px){.cm-row{grid-template-columns:1fr}}
@media(prefers-reduced-motion:reduce){.cm-toast{transition:none}}`;

    function ensureStyles() {
        if (document.getElementById('cm-styles')) return;
        const s = document.createElement('style');
        s.id = 'cm-styles';
        s.textContent = CSS;
        document.head.appendChild(s);
    }

    function showToast(message) {
        let t = document.getElementById('cmToast');
        if (!t) {
            t = document.createElement('div');
            t.id = 'cmToast';
            t.className = 'cm-toast';
            t.setAttribute('role', 'status');
            document.body.appendChild(t);
        }
        t.textContent = message;
        t.classList.add('show');
        clearTimeout(showToast.timer);
        showToast.timer = setTimeout(() => t.classList.remove('show'), 2600);
    }

    /* One pop-up at a time. Returns the sheet element. */
    function openModal(html) {
        ensureStyles();
        closeModal();
        const modal = document.createElement('div');
        modal.id = 'cmModal';
        modal.className = 'cm-backdrop';
        modal.innerHTML = `<div class="cm-sheet" role="dialog" aria-modal="true">${html}</div>`;
        document.body.appendChild(modal);
        document.addEventListener('keydown', onModalKey);
        modal.addEventListener('click', e => {
            if (e.target === modal || e.target.closest('[data-cm="close"]')) closeModal();
        });
        icons();
        return modal.firstElementChild;
    }
    function closeModal() {
        const m = document.getElementById('cmModal');
        if (m) m.remove();
        document.removeEventListener('keydown', onModalKey);
    }
    function onModalKey(e) { if (e.key === 'Escape') closeModal(); }

    const xButton = '<button type="button" class="cm-x" data-cm="close" aria-label="Close"><i data-lucide="x"></i></button>';

    /* ========================================
       ACCOUNT MENU: name, role, change password, sign out
    ======================================== */
    function setupAccountMenu() {
        const menu = document.getElementById('accountMenu');
        const pop = document.getElementById('accountPop');
        if (!menu || !pop) return;

        const initials = me.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
        menu.querySelector('summary').textContent = initials;
        menu.querySelector('summary').title = me.name;

        pop.innerHTML = `
            <div class="account-who"><b>${esc(me.name)}</b><span>${ROLE_LABEL[me.role] || ''}</span></div>
            <button type="button" data-account="password"><i data-lucide="user"></i> Change password</button>
            <button type="button" data-account="signout"><i data-lucide="log-out"></i> Sign out</button>`;
        ensureStyles();
        icons();

        pop.addEventListener('click', e => {
            const b = e.target.closest('[data-account]');
            if (!b) return;
            menu.open = false;
            if (b.dataset.account === 'signout') Auth.signOut(LOGIN_URL);
            else if (b.dataset.account === 'password') openPasswordForm();
        });
        document.addEventListener('click', e => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
        document.addEventListener('keydown', e => { if (e.key === 'Escape') menu.open = false; });
    }

    function openPasswordForm() {
        const sheet = openModal(`
            <div class="cm-head">
                <div><h2>Change password</h2><p>Choose a new password for ${esc(me.email || me.name)}.</p></div>
                ${xButton}
            </div>
            <form class="cm-form" id="pwForm" novalidate>
                <label>New password<input id="pw-new" type="password" autocomplete="new-password"></label>
                <label>Confirm new password<input id="pw-confirm" type="password" autocomplete="new-password"></label>
                <p class="cm-error" id="pw-err" role="alert"></p>
                <div class="cm-actions">
                    <button type="button" class="cm-btn" data-cm="close">Cancel</button>
                    <button type="submit" class="cm-btn primary">Save password</button>
                </div>
            </form>`);
        $('#pw-new', sheet).focus();

        $('#pwForm', sheet).addEventListener('submit', e => {
            e.preventDefault();
            const a = $('#pw-new', sheet).value, b = $('#pw-confirm', sheet).value, err = $('#pw-err', sheet);
            if (a.length < 8) { err.textContent = 'Use at least 8 characters.'; $('#pw-new', sheet).focus(); return; }
            if (a !== b) { err.textContent = 'The passwords don’t match.'; $('#pw-confirm', sheet).focus(); return; }
            if (!Auth.changePassword(a)) { err.textContent = 'Couldn’t update the password. Please sign in again.'; return; }
            closeModal();
            showToast('Password updated.');
        });
    }

    /* ========================================
       CALENDAR NUMBERS (read from each client's saved calendar)
    ======================================== */

    /* A post is complete once it has a caption and either artwork or a video link (same rule as the calendar). */
    const isReady = item => !!(item.caption && item.caption.trim()) && !!(item.artwork || item.videoUrl);
    /* A revision request is "current" only while it is still waiting for the PM:
       not marked as revised (resolvedAt / revisedAt / resolved) and not withdrawn by the client. */
    const isOpenRevision = c => c.kind === 'revision' && !c.resolvedAt && !c.revisedAt && !c.resolved && !c.withdrawnAt;
    /* Only the latest request on a post counts, so earlier revised requests never add to the number. */
    const needsRevision = item => {
        const last = (item.comments || []).filter(c => c.kind === 'revision').pop();
        return !!last && isOpenRevision(last);
    };

    /* One client's numbers:
       total        all content created
       complete     posts that have a caption and artwork or video
       incomplete   total - complete
       revisions    posts whose latest revision request is still waiting (not marked as revised, not withdrawn)
       awaiting     calendars (months) sent to the client and not approved yet
       approved     calendars (months) the client approved
       approvedNow  approved calendars for the current month */
    function clientStats(client) {
        const raw = readJSON(ITEMS_KEY(client.id), []);
        const items = Array.isArray(raw) ? raw : [];
        const approvals = readJSON(APPROVAL_KEY(client.id), {}) || {};

        const total = items.length;
        const complete = items.filter(isReady).length;
        const revisions = items.filter(needsRevision).length;

        /* group posts by month ("2026-12") and work out each month's status like the client portal does */
        const months = {};
        items.forEach(i => {
            const mk = (i.date || '').slice(0, 7);
            if (mk) (months[mk] = months[mk] || []).push(i);
        });
        const thisMonth = new Date().toISOString().slice(0, 7);
        let awaiting = 0, approved = 0, approvedNow = 0;
        Object.keys(months).forEach(mk => {
            if (!months[mk].every(isReady)) return;          // still being prepared
            const a = approvals[mk];
            if (a && a.status === 'approved') { approved++; if (mk === thisMonth) approvedNow++; }
            else if (a && a.status === 'submitted') awaiting++;
        });

        return {
            total, complete, incomplete: total - complete,
            pct: total ? Math.round(complete / total * 100) : 0,
            revisions, awaiting, approved, approvedNow
        };
    }

    /* The clients this person is allowed to see */
    function visibleClients(data) {
        let clients = Array.isArray(data.clients) ? data.clients : [];
        if (me.role === 'client') clients = clients.filter(c => c.id === me.id);   // clients only ever see themselves
        if (me.role === 'pm') clients = clients.filter(c => c.pmId === me.id);     // project managers only see their own clients
        return clients;
    }

    /* ========================================
       OVERVIEW: total clients, calendars awaiting approval, calendars approved
    ======================================== */
    function renderOverview(clients) {
        let awaiting = 0, approved = 0, approvedNow = 0;
        clients.forEach(c => {
            const s = clientStats(c);
            awaiting += s.awaiting;
            approved += s.approved;
            approvedNow += s.approvedNow;
        });

        const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
        set('statClients', two(clients.length));
        set('statClientsNote', me.role === 'pm' ? 'Under your management' : 'Across all project managers');
        set('statAwaiting', two(awaiting));
        set('statAwaitingNote', 'Waiting for client approval');
        set('statApproved', two(approved));
        set('statApprovedNote', `${approvedNow} for this month`);
    }

    /* ========================================
       CLIENT CARDS
    ======================================== */
    function clientCard(client) {
        const s = clientStats(client);
        const name = client.name || '';
        const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
        const q = '?client=' + encodeURIComponent(client.id);
        const site = /^https?:\/\//i.test(client.website || '') ? client.website : '';
        const contact = [client.phone ? esc(client.phone) : '',
            site ? `<a href="${esc(site)}" target="_blank" rel="noopener">${esc(site.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''))}</a>` : '']
            .filter(Boolean).join(' · ');

        return `
        <article class="dashboard-card client-card">
            <div class="client-head">
                <div class="client-avatar" aria-hidden="true">${esc(initials)}</div>
                <div class="client-id">
                    <h3>${esc(name)}</h3>
                    <p>${esc(client.email || '')}</p>
                </div>
            </div>
            <p class="client-contact${contact ? '' : ' empty'}">${contact || 'No contact details'}</p>

            <div class="client-chips">
                <span title="Total content created"><b>${s.total}</b> content</span>
                <span title="Open revision requests"><b>${s.revisions}</b> revisions</span>
                <span title="Content missing a caption or artwork/video"><b>${s.incomplete}</b> incomplete</span>
            </div>

            <div class="client-progress">
                <div class="progress-track" role="progressbar" aria-label="${esc(name)} progress"
                     aria-valuemin="0" aria-valuemax="100" aria-valuenow="${s.pct}">
                    <div class="progress-fill" style="width:${s.pct}%"></div>
                </div>
                <div class="progress-caption">
                    <span>${s.complete} of ${s.total} content complete</span>
                    <span>${s.pct}%</span>
                </div>
            </div>

            <div class="client-actions">
                <a class="client-btn primary" href="${CALENDAR_URL}${q}">
                    <i data-lucide="calendar"></i> Open calendar
                </a>
                ${BUDGET_URL ? `<a class="client-btn" href="${BUDGET_URL}${q}"><i data-lucide="wallet"></i> Budget &amp; goals</a>` : ''}
            </div>
        </article>`;
    }

    function renderClients() {
        const grid = document.getElementById('clientGrid');
        if (!grid) return;

        const clients = visibleClients(loadData());
        const q = ($('#clientSearch')?.value || '').trim().toLowerCase();
        const shown = clients.filter(c => (c.name || '').toLowerCase().includes(q));

        try { renderOverview(clients); } catch (err) { console.error('Could not fill the overview:', err); }

        grid.innerHTML = shown.length
            ? shown.map(c => clientCard(c)).join('')
            : `<p class="client-empty">${clients.length ? 'No clients match your search.' : (me.role === 'pm' ? 'No clients yet. Use “Add client” to create the first one.' : 'No clients yet.')}</p>`;
        icons();
    }

    /* ========================================
       ADD CLIENT (project managers only)
    ======================================== */
    const genPw = () => {
        const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const bytes = new Uint32Array(10);
        (window.crypto || window.msCrypto).getRandomValues(bytes);
        return [...bytes].map(n => chars[n % chars.length]).join('');
    };

    function copyLogin(email, password) {
        const text = `Email: ${email}\nPassword: ${password}`;
        const done = () => showToast('Login details copied.');
        const fail = () => showToast('Couldn’t copy. Select the details and copy them manually.');
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fail);
        else fail();
    }

    /* Returns {error:{field,message}} or the cleaned values */
    function validateClient(data, sheet) {
        const val = id => $('#' + id, sheet).value.trim();
        const name = val('cf-name'), email = val('cf-email'), password = val('cf-pw'), phone = val('cf-phone');
        let website = val('cf-web');
        const fail = (field, message) => ({ error: { field, message } });

        if (!name) return fail('cf-name', 'Enter the client name.');
        if (!/^\S+@\S+\.\S+$/.test(email)) return fail('cf-email', 'Enter a valid login email.');
        if ((data.clients || []).some(c => (c.name || '').toLowerCase() === name.toLowerCase())) return fail('cf-name', 'A client with that name already exists.');

        const admins = typeof ADMIN_ACCOUNTS !== 'undefined' ? ADMIN_ACCOUNTS : [];
        const taken = [...(data.clients || []), ...(data.pms || []), ...(data.execs || []), ...admins]
            .some(u => (u.email || '').toLowerCase() === email.toLowerCase());
        if (taken) return fail('cf-email', 'That email is already used by another account.');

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

    function openClientForm() {
        if (me.role !== 'pm') return;

        const sheet = openModal(`
            <div class="cm-head">
                <div><h2>Add client</h2><p>Create their login, then share the details with them.</p></div>
                ${xButton}
            </div>
            <form class="cm-form" id="clientForm" novalidate>
                <label>Client name<input id="cf-name" autocomplete="off"></label>
                <label>Login email<input id="cf-email" type="email" autocomplete="off"></label>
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
                        <button type="button" class="cm-btn" data-gen><i data-lucide="refresh-cw"></i> Generate</button>
                    </span>
                </label>
                <p class="cm-hint">They can change the password after signing in.</p>
                <p class="cm-error" id="cf-err" role="alert"></p>
                <div class="cm-actions">
                    <button type="button" class="cm-btn" data-cm="close">Cancel</button>
                    <button type="button" class="cm-btn" data-copy><i data-lucide="copy"></i> Copy login</button>
                    <button type="submit" class="cm-btn primary">Add client</button>
                </div>
            </form>`);
        $('#cf-name', sheet).focus();

        sheet.addEventListener('click', e => {
            if (e.target.closest('[data-gen]')) $('#cf-pw', sheet).value = genPw();
            else if (e.target.closest('[data-copy]')) copyLogin($('#cf-email', sheet).value.trim(), $('#cf-pw', sheet).value.trim());
        });

        $('#clientForm', sheet).addEventListener('submit', e => {
            e.preventDefault();
            const data = loadData();
            const result = validateClient(data, sheet);
            const err = $('#cf-err', sheet);

            if (result.error) {
                err.textContent = result.error.message;
                $('#' + result.error.field, sheet).focus();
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
                pmId: me.id,   // a project manager's new clients are always theirs
                phone: result.phone,
                website: result.website
            });

            if (!saveData(data)) { err.textContent = 'Storage is full. The client could not be saved.'; return; }
            renderClients();
            showCreated(sheet, result);
        });
    }

    /* Confirmation view: shows the login details to share */
    function showCreated(sheet, c) {
        sheet.innerHTML = `
            <div class="cm-head">
                <div>
                    <h2>Client added</h2>
                    <p>Share these login details with ${esc(c.name)}. They can change the password after signing in.</p>
                </div>
                ${xButton}
            </div>
            <div class="cm-creds">
                <div><span>Email</span><b>${esc(c.email)}</b></div>
                <div><span>Password</span><b>${esc(c.password)}</b></div>
            </div>
            <div class="cm-actions">
                <button type="button" class="cm-btn" data-copy><i data-lucide="copy"></i> Copy login</button>
                <button type="button" class="cm-btn primary" data-cm="close">Done</button>
            </div>`;
        $('[data-copy]', sheet).addEventListener('click', () => copyLogin(c.email, c.password));
        icons();
    }

    /* ========================================
       WIRING (listeners first, so the menu and button work even if a card fails to draw)
    ======================================== */
    document.addEventListener('click', e => {
        if (e.target.closest('#addClientBtn')) { e.preventDefault(); if (me.role === 'pm') openClientForm(); }
    });
    document.addEventListener('input', e => {
        if (e.target.id === 'clientSearch') renderClients();
    });
    /* Keep the numbers current if another tab changes the accounts or a client's calendar */
    window.addEventListener('storage', e => {
        if (e.key === DATA_KEY || (e.key || '').startsWith('onepoint-content-')) renderClients();
    });

    /* Only project managers add clients (admins do it from the admin page) */
    if (me.role !== 'pm') { const b = $('#addClientBtn'); if (b) b.style.display = 'none'; }

    try { setupAccountMenu(); } catch (err) { console.error('Could not set up the account menu:', err); }
    try { renderClients(); } catch (err) { console.error('Could not draw client cards:', err); }
})();