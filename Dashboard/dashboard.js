/* Dashboard: account menu (change password, sign out), client cards, and Add client.
   Reads and writes the same data as the rest of the app (localStorage "cc-portal-v2").
   Wrapped in a function so its names can't clash with sidebar.js or other scripts.
   Styles for the menu and pop-up forms are injected from here, so no extra CSS is needed. */
(() => {
    'use strict';

    /* Paths from this page. Folder names are case-sensitive on most web servers. */
    const LOGIN_URL = '../login/login.html';
    const CALENDAR_URL = '../Calendar/calendar.html';
    const BUDGET_URL = '';   // no Budget page yet. Set a path here and the "Budget & goals" button appears.

    const DATA_KEY = 'cc-portal-v2';
    const DONE_STATUSES = ['approved', 'published', 'done'];
    const ROLE_LABEL = { admin: 'Administrator', exec: 'Executive', pm: 'Account Manager', client: 'Client' };

    const $ = (s, e = document) => e.querySelector(s);
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const icons = () => { if (window.lucide) window.lucide.createIcons(); };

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

    /* ========================================
       STYLES (menu + pop-up forms + client social icons)
    ======================================== */
    const CSS = `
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
/* Client logo upload and preview */
.cm-logo-field{display:grid;gap:9px}
.cm-logo-preview{display:flex;align-items:center;gap:12px;min-width:0}
.cm-logo-thumb{width:64px;height:64px;flex:none;display:grid;place-items:center;overflow:hidden;border:1px dashed #d8d8d8;border-radius:12px;background:#f7f7f7;color:#999}
.cm-logo-thumb img{width:100%;height:100%;object-fit:contain;background:#fff}
.cm-logo-thumb svg{width:22px;height:22px}
.cm-logo-copy{display:grid;gap:4px;min-width:0}
.cm-logo-copy strong{font-size:11px;font-weight:600;color:#444}
.cm-logo-copy span{font-size:10px;line-height:1.5;color:#959595}
.cm-logo-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.cm-logo-actions input{display:none}
.cm-logo-actions .cm-btn{padding:7px 10px}
.cm-logo-remove{display:none}
.cm-logo-remove.visible{display:inline-flex}
.client-avatar.has-logo{padding:3px;background:#fff;border:1px solid #ededed;overflow:hidden}
.client-avatar.has-logo img{width:100%;height:100%;object-fit:contain;border-radius:7px}
html[data-theme=dark] .cm-logo-thumb{background:#111113;border-color:#414149;color:#777}
html[data-theme=dark] .cm-logo-thumb img{background:#fff}
html[data-theme=dark] .cm-logo-copy strong{color:#ececee}
html[data-theme=dark] .client-avatar.has-logo{background:#fff;border-color:#34343a}
/* Social media icons on the client cards (links come from the admin page) */
.client-socials{display:flex;flex-wrap:wrap;gap:8px;margin-top:-6px}
.client-social{width:30px;height:30px;display:grid;place-items:center;border:1px solid #e8e8e8;border-radius:8px;background:#fff;color:var(--soc,#555);transition:border-color .15s ease,transform .15s ease}
.client-social svg{width:15px;height:15px}
.client-social:hover{border-color:currentColor;transform:translateY(-1px)}
html[data-theme=dark] .client-social{background:#202025;border-color:#383840;color:var(--soc,#c8c8ce)}
.cm-soc-field{display:grid;gap:9px}
.cm-soc-title{color:#444;font-size:11px;font-weight:600}
.cm-soc-title em{margin-left:4px;color:#a3a3a3;font-size:10px;font-style:normal;font-weight:400}
.cm-soc-list{display:grid;gap:8px}
.cm-soc-row{display:grid;grid-template-columns:38px 124px minmax(0,1fr) 30px;align-items:center;gap:8px}
.cm-soc-ico{width:38px;height:38px;display:grid;place-items:center;border:1px solid #e0e0e0;border-radius:9px;background:#fff}
.cm-soc-ico svg{width:17px;height:17px}
.cm-soc-row select{width:100%;height:38px;padding:0 8px;border:1px solid #e0e0e0;border-radius:9px;background:#fff;color:#2f2f2f;font:inherit;font-size:12px}
.cm-soc-row select:focus{outline:none;border-color:#d4202c}
.cm-soc-row input{height:38px}
.cm-soc-del{width:30px;height:30px;border:0;border-radius:8px;background:none;color:#777;font-size:18px;line-height:1;cursor:pointer}
.cm-soc-del:hover{background:#fdeced;color:#d4202c}
.cm-soc-add{justify-self:start}
html[data-theme=dark] .cm-soc-title{color:#ececee}
html[data-theme=dark] .cm-soc-ico{background:#111113;border-color:#383840}
html[data-theme=dark] .cm-soc-row select{background:#111113;border-color:#383840;color:#ececee}
html[data-theme=dark] .cm-soc-del:hover{background:#303037}
@media(max-width:600px){.cm-row{grid-template-columns:1fr}
.cm-soc-row{grid-template-columns:38px minmax(0,1fr) 30px}
.cm-soc-row input{grid-column:2;grid-row:1}
.cm-soc-del{grid-column:3;grid-row:1}
.cm-soc-row select{grid-column:2/4;grid-row:2}}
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
       CLIENT CARDS
    ======================================== */

    /* Reads the same storage the calendar saves to. */
    function readStore(key, fallback) {
        try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (e) { return fallback; }
    }
    const dayString = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    function clientStats(client) {
        const posts = readStore('onepoint-content-items:' + client.id, []);
        const approvals = readStore('onepoint-content-approvals:' + client.id, {});
        const today = new Date();
        const nextWeek = new Date(today);
        nextWeek.setDate(today.getDate() + 6);

        const s = { total: posts.length, done: 0, pending: 0, working: 0, revisions: 0, upcoming: 0 };
        posts.forEach(p => {
            const ready = !!(p.caption && p.caption.trim()) && !!(p.artwork || p.videoUrl);
            const status = (approvals[(p.date || '').slice(0, 7)] || {}).status;

            if (ready && status === 'approved') s.done++;
            else if (ready && status === 'submitted') s.pending++;
            else s.working++;

            if ((p.comments || []).some(c => c.kind === 'revision' && !c.resolvedAt && !c.withdrawnAt)) s.revisions++;
            if (p.date >= dayString(today) && p.date <= dayString(nextWeek)) s.upcoming++;
        });
        s.pct = s.total ? Math.round(s.done / s.total * 100) : 0;
        return s;
    }

    /* The four cards at the top, added up across your clients */
    function renderStatCards(clients) {
        const all = clients.map(clientStats);
        const sum = key => all.reduce((n, s) => n + s[key], 0);
        const cards = [
            ['Total Posts', sum('total'), 'Across all your clients'],
            ['In Progress', sum('working'), 'Not yet sent or incomplete'],
            ['Approved', sum('done'), `${sum('pending')} awaiting approval`],
            ['Upcoming Posts', sum('upcoming'), 'Next 7 days']
        ];
        document.querySelectorAll('.stats-grid .stat-card').forEach((card, i) => {
            const [label, value, note] = cards[i];
            $('.stat-top > span', card).textContent = label;
            $('h3', card).textContent = value;
            $('.stat-note', card).textContent = note;
        });
    }

    /* Icons only. Each one opens the link the admin saved for that client. */
    function socialIcons(client) {
        if (typeof Social === 'undefined' || !Array.isArray(client.socials)) return '';
        const links = client.socials.filter(s => /^https?:\/\//i.test(s.url || ''));
        if (!links.length) return '';
        return `<div class="client-socials">${links.map(s => {
            const color = Social.color(s.platform);
            return `<a class="client-social" href="${esc(s.url)}" target="_blank" rel="noopener"
                title="${esc(Social.label(s.platform))}" aria-label="${esc(Social.label(s.platform))}"
                ${color ? `style="--soc:${color}"` : ''}>${Social.icon(s.platform)}</a>`;
        }).join('')}</div>`;
    }

    function clientCard(client, posts) {
        const s = clientStats(client, posts);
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
                <div class="client-avatar${client.logo ? " has-logo" : ""}" aria-hidden="true">${client.logo ? `<img src="${esc(client.logo)}" alt="">` : esc(initials)}</div>
                <div class="client-id">
                    <h3>${esc(name)}</h3>
                    <p>${esc(client.email || '')}</p>
                </div>
            </div>
            <p class="client-contact${contact ? '' : ' empty'}">${contact || 'No contact details'}</p>
            ${socialIcons(client)}

            <div class="client-chips">
                <span><b>${s.pending}</b> pending</span>
                <span><b>${s.revisions}</b> revisions</span>
                <span><b>${s.total}</b> posts</span>
            </div>

            <div class="client-progress">
                <div class="progress-track" role="progressbar" aria-label="${esc(name)} progress"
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
                ${BUDGET_URL ? `<a class="client-btn" href="${BUDGET_URL}${q}"><i data-lucide="wallet"></i> Budget &amp; goals</a>` : ''}
            </div>
        </article>`;
    }

    function renderClients() {
        const grid = document.getElementById('clientGrid');
        if (!grid) return;

        ensureStyles();

        const data = loadData();
        let clients = Array.isArray(data.clients) ? data.clients : [];
        if (me.role === 'client') clients = clients.filter(c => c.id === me.id);   // clients only ever see themselves
        if (me.role === 'pm') clients = clients.filter(c => c.pmId === me.id);     // Account Managers only see their own clients
        const posts = [];
        renderStatCards(clients);
        const q = ($('#clientSearch')?.value || '').trim().toLowerCase();
        const shown = clients.filter(c => (c.name || '').toLowerCase().includes(q));

        grid.innerHTML = shown.length
            ? shown.map(c => clientCard(c, posts)).join('')
            : `<p class="client-empty">${clients.length ? 'No clients match your search.' : (me.role === 'pm' ? 'No clients yet. Use “Add client” to create the first one.' : 'No clients yet.')}</p>`;
        icons();
    }

    /* ========================================
       ADD CLIENT (Account Managers only)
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

    /* Resize and compress uploaded logos before storing them in localStorage. */
    function compressClientLogo(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(new Error('File read failed'));
            reader.onload = () => {
                const img = new Image();
                img.onerror = () => reject(new Error('Image decode failed'));
                img.onload = () => {
                    const max = 320;
                    const scale = Math.min(1, max / Math.max(img.width, img.height));
                    const canvas = document.createElement('canvas');
                    canvas.width = Math.max(1, Math.round(img.width * scale));
                    canvas.height = Math.max(1, Math.round(img.height * scale));
                    const ctx = canvas.getContext('2d');
                    if (!ctx) return reject(new Error('Canvas unavailable'));
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                    resolve(canvas.toDataURL('image/webp', 0.82));
                };
                img.src = reader.result;
            };
            reader.readAsDataURL(file);
        });
    }

    /* One row of the "social media & links" list */
    function socialRow() {
        return `
            <div class="cm-soc-row">
                <span class="cm-soc-ico" data-ico style="color:#555">${Social.icon('website')}</span>
                <select class="cm-soc-sel" aria-label="Platform">
                    <option value="">Auto-detect</option>
                    ${Social.PLATFORMS.map(p => `<option value="${p.key}">${p.label}</option>`).join('')}
                </select>
                <input class="cm-soc-url" type="text" inputmode="url" autocomplete="off"
                    placeholder="Paste the link, e.g. instagram.com/yourbrand">
                <button type="button" class="cm-soc-del" data-soc-remove aria-label="Remove link">×</button>
            </div>`;
    }

    function refreshSocialIcon(row) {
        const key = row.querySelector('.cm-soc-sel').value || Social.guess(row.querySelector('.cm-soc-url').value);
        const ico = row.querySelector('[data-ico]');
        ico.innerHTML = Social.icon(key);
        ico.style.color = Social.color(key) || '#555';
    }

    function openClientForm() {
        if (me.role !== 'pm') return;

        let selectedLogo = "";
        const sheet = openModal(`
            <div class="cm-head">
                <div><h2>Add client</h2><p>Create their login, then share the details with them.</p></div>
                ${xButton}
            </div>
            <form class="cm-form" id="clientForm" novalidate>
                <label>Client name<input id="cf-name" autocomplete="off"></label>
                <label>Login email<input id="cf-email" type="email" autocomplete="off"></label>
                <div class="cm-logo-field">
                    <label>Client logo / profile image <em>Optional</em></label>
                    <div class="cm-logo-preview">
                        <div class="cm-logo-thumb" id="cf-logo-preview" aria-label="Logo preview">
                            <i data-lucide="image"></i>
                        </div>
                        <div class="cm-logo-copy">
                            <strong>Use the client's official logo</strong>
                            <span>PNG, JPG or WebP. It will appear on their client card.</span>
                            <div class="cm-logo-actions">
                                <input id="cf-logo" type="file" accept="image/png,image/jpeg,image/webp">
                                <button type="button" class="cm-btn" data-logo-upload><i data-lucide="upload"></i> Upload logo</button>
                                <button type="button" class="cm-btn cm-logo-remove" id="cf-logo-remove" data-logo-remove>Remove</button>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="cm-row">
                    <label>Contact number <em>Optional</em>
                        <input id="cf-phone" type="tel" autocomplete="off" placeholder="e.g. +63 912 345 6789">
                    </label>
                    <label>Website <em>Optional</em>
                        <input id="cf-web" inputmode="url" autocomplete="off" placeholder="e.g. www.example.com">
                    </label>
                </div>
                <div class="cm-soc-field">
                    <span class="cm-soc-title">Social media &amp; links <em>Optional</em></span>
                    <div class="cm-soc-list" id="cf-soc-list"></div>
                    <button type="button" class="cm-btn cm-soc-add" data-soc-add><i data-lucide="plus"></i> Add social media platform</button>
                    <p class="cm-hint">Just paste the link. The icon is picked automatically.</p>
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

        const onSocialChange = e => {
            const row = e.target.closest('.cm-soc-row');
            if (row) refreshSocialIcon(row);
        };
        sheet.addEventListener('input', onSocialChange);
        sheet.addEventListener('change', onSocialChange);

        sheet.addEventListener('click', e => {
            if (e.target.closest('[data-soc-add]')) {
                const list = $('#cf-soc-list', sheet);
                list.insertAdjacentHTML('beforeend', socialRow());
                list.lastElementChild.querySelector('.cm-soc-url').focus();
            }
            else if (e.target.closest('[data-soc-remove]')) e.target.closest('.cm-soc-row').remove();
            else if (e.target.closest('[data-gen]')) $('#cf-pw', sheet).value = genPw();
            else if (e.target.closest('[data-copy]')) copyLogin($('#cf-email', sheet).value.trim(), $('#cf-pw', sheet).value.trim());
            else if (e.target.closest('[data-logo-upload]')) $('#cf-logo', sheet).click();
            else if (e.target.closest('[data-logo-remove]')) {
                selectedLogo = '';
                $('#cf-logo', sheet).value = '';
                $('#cf-logo-preview', sheet).innerHTML = '<i data-lucide="image"></i>';
                $('#cf-logo-remove', sheet).classList.remove('visible');
                icons();
            }
        });

        $('#cf-logo', sheet).addEventListener('change', async e => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            const err = $('#cf-err', sheet);
            err.textContent = '';
            if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
                err.textContent = 'Choose a PNG, JPG or WebP image.';
                e.target.value = '';
                return;
            }
            if (file.size > 5 * 1024 * 1024) {
                err.textContent = 'The logo must be 5 MB or smaller.';
                e.target.value = '';
                return;
            }

            try {
                selectedLogo = await compressClientLogo(file);
                $('#cf-logo-preview', sheet).innerHTML = `<img src="${selectedLogo}" alt="Selected client logo">`;
                $('#cf-logo-remove', sheet).classList.add('visible');
            } catch (error) {
                selectedLogo = '';
                e.target.value = '';
                err.textContent = 'Could not read that image. Please try another file.';
            }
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

            const socials = [];
            const seenLinks = new Set();
            for (const row of sheet.querySelectorAll('#cf-soc-list .cm-soc-row')) {
                const input = row.querySelector('.cm-soc-url');
                const raw = input.value.trim();
                if (!raw) continue;
                const link = Social.normalize(raw);
                if (!link) {
                    err.textContent = 'One of the social media links isn’t a valid web address.';
                    input.focus();
                    return;
                }
                if (seenLinks.has(link)) continue;
                seenLinks.add(link);
                socials.push({ platform: row.querySelector('.cm-soc-sel').value || Social.guess(link), url: link });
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
                pmId: me.id,   // a Account Manager's new clients are always theirs
                phone: result.phone,
                website: result.website,
                socials,
                logo: selectedLogo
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
    /* Keep the cards current if another tab changes the data */
    window.addEventListener('storage', e => {
        if (e.key === DATA_KEY || (e.key || '').startsWith('onepoint-content-')) renderClients();
    });
    /* Refresh when you come back with the browser's Back button */
    window.addEventListener('pageshow', e => { if (e.persisted) renderClients(); });

    /* Only Account Managers add clients (admins do it from the admin page) */
    if (me.role !== 'pm') { const b = $('#addClientBtn'); if (b) b.style.display = 'none'; }

    try { setupAccountMenu(); } catch (err) { console.error('Could not set up the account menu:', err); }
    try { renderClients(); } catch (err) { console.error('Could not draw client cards:', err); }
})();