
/* Admin page: manage project managers, executives and clients.
   Only a signed-in administrator can open this page. */
(() => {
    'use strict';

    const LOGIN_URL = '../login/login.html';
    const me = Auth.requireRole(['admin'], LOGIN_URL);
    if (!me) return;

    const $ = (s, e = document) => e.querySelector(s);
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;'
    }[c]));

    const admins = () => (
        typeof ADMIN_ACCOUNTS !== 'undefined' ? ADMIN_ACCOUNTS : []
    );

    const TABS = {
        pm: {
            label: 'Project managers',
            who: 'project manager',
            add: 'Add project manager',
            blurb: 'Create logins for project managers. Clients are assigned to a project manager when you add or edit them.'
        },
        exec: {
            label: 'Executives',
            who: 'executive',
            add: 'Add executive',
            blurb: 'Executives can see every client’s calendar.'
        },
        client: {
            label: 'Clients',
            who: 'client',
            add: 'Add client',
            blurb: 'Create client logins and assign each client to a project manager. Clients a project manager creates are assigned to them automatically.'
        }
    };

    let tab = 'pm';

    const listFor = (d, kind) => (
        kind === 'client'
            ? d.clients
            : kind === 'exec'
                ? d.execs
                : d.pms
    );

    const pmName = (d, id) => (
        d.pms.find(m => m.id === id) || {}
    ).name;

    const pwStatus = u => (
        u.pwChanged ? 'Set their own password' : 'Temporary password'
    );

    const safeUrl = u => (
        /^https?:\/\//i.test(u || '') ? u : ''
    );

    /* Resize and compress client logos before saving them in account storage. */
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
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                    resolve(canvas.toDataURL('image/webp', 0.82));
                };
                img.src = reader.result;
            };
            reader.readAsDataURL(file);
        });
    }

    const contact = c => [
        c.phone ? esc(c.phone) : '',
        safeUrl(c.website)
            ? `<a href="${esc(safeUrl(c.website))}" target="_blank" rel="noopener">${esc(c.website.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''))}</a>`
            : ''
    ]
        .filter(Boolean)
        .map(x => ' · ' + x)
        .join('');

    /* ========================================
       PAGE
    ======================================== */

    function render() {
        const d = Auth.load();
        const t = TABS[tab];

        $('#adName').textContent = me.name;

        $('#adInitials').textContent = me.name
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map(w => w[0])
            .join('')
            .toUpperCase() || 'A';

        $('#adTabs').innerHTML = Object.entries(TABS).map(([k, v]) =>
            `<button type="button"
                role="tab"
                class="${k === tab ? 'on' : ''}"
                aria-selected="${k === tab}"
                data-tab="${k}">
                ${v.label}
                <span>${listFor(d, k).length}</span>
            </button>`
        ).join('');

        $('#adTitle').textContent = t.label;
        $('#adBlurb').textContent = t.blurb;
        $('#adAdd').textContent = '+ ' + t.add;

        const rows = listFor(d, tab).map(u => {
            const mid = tab === 'pm'
                ? `${d.clients.filter(c => c.pmId === u.id).length} client(s)`
                : tab === 'exec'
                    ? 'All clients'
                    : esc(pmName(d, u.pmId) || 'Unassigned');

            return `
                <div class="ad-row">
                    <div class="ad-id${tab === 'client' ? ' ad-client-id' : ''}">
                        ${tab === 'client' ? `
                            <span class="ad-client-avatar">
                                ${u.logo ? `<img src="${esc(u.logo)}" alt="">` : esc((u.name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?')}
                            </span>
                        ` : ''}
                        <span class="ad-id-copy">
                            <b>${esc(u.name)}</b>
                            <span>
                                ${esc(u.email)}
                                ${tab === 'client' ? contact(u) : ''}
                            </span>
                        </span>
                    </div>

                    <span class="ad-mid">${mid}</span>
                    <span class="ad-pw">${pwStatus(u)}</span>

                    <button type="button"
                        class="ad-btn"
                        data-edit="${u.id}">
                        Edit
                    </button>
                </div>
            `;
        });

        $('#adList').innerHTML = rows.length
            ? `
                <div class="ad-count">
                    ${rows.length} ${rows.length === 1 ? 'account' : 'accounts'}
                </div>
                <div class="ad-table">
                    ${rows.join('')}
                </div>
            `
            : `
                <div class="ad-empty">
                    No ${t.label.toLowerCase()} yet.
                </div>
            `;
    }

    /* ========================================
       ADD / EDIT FORM
    ======================================== */

    function closeModal() {
        const m = $('#adModal');

        if (m) m.remove();

        document.removeEventListener('keydown', onKey);
    }

    function onKey(e) {
        if (e.key === 'Escape') closeModal();
    }

    function openForm(kind, id) {
        closeModal();

        const d = Auth.load();
        const isC = kind === 'client';
        const who = TABS[kind].who;

        const u = id
            ? listFor(d, kind).find(x => x.id === +id)
            : {
                name: '',
                email: '',
                password: Auth.genPw(),
                pmId: null
            };

        if (!u) return;

        const own = !!(id && u.pwChanged);

        const m = document.createElement('div');

        m.id = 'adModal';
        m.className = 'ad-backdrop';

        m.innerHTML = `
            <div class="ad-sheet"
                role="dialog"
                aria-modal="true"
                aria-labelledby="adFormTitle">

                <div class="ad-sh">
                    <h2 id="adFormTitle">
                        ${id ? 'Edit' : 'Add'} ${who}
                    </h2>

                    <button type="button"
                        class="ad-x"
                        data-close
                        aria-label="Close">
                        ×
                    </button>
                </div>

                <form id="adForm" novalidate>

                    <label>
                        ${isC ? 'Client name' : 'Full name'}
                        <input
                            id="ad-n"
                            autocomplete="off"
                            value="${esc(u.name)}">
                    </label>

                    <label>
                        Login email
                        <input
                            id="ad-e"
                            type="email"
                            autocomplete="off"
                            value="${esc(u.email)}">
                    </label>

                    ${isC ? `
                        <div class="ad-logo-field">
                            <label>Client logo / profile image <em>Optional</em></label>
                            <div class="ad-logo-preview">
                                <div class="ad-logo-thumb" id="ad-logo-preview">
                                    ${u.logo ? `<img src="${esc(u.logo)}" alt="Client logo preview">` : '<span class="ad-logo-placeholder">＋</span>'}
                                </div>
                                <div class="ad-logo-copy">
                                    <strong>Upload the client's logo</strong>
                                    <small>PNG, JPG or WebP. Maximum 5 MB.</small>
                                    <div class="ad-logo-actions">
                                        <input id="ad-logo-file" type="file" accept="image/png,image/jpeg,image/webp">
                                        <button type="button" class="ad-btn" data-logo-upload>Upload logo</button>
                                        <button type="button" class="ad-btn danger" data-logo-remove ${u.logo ? '' : 'hidden'}>Remove</button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    ` : ''}

                    ${isC ? `
                        <div class="ad-r2">
                            <label>
                                Contact number <em>Optional</em>
                                <input
                                    id="ad-ph"
                                    type="tel"
                                    autocomplete="off"
                                    placeholder="e.g. +63 912 345 6789"
                                    value="${esc(u.phone || '')}">
                            </label>

                            <label>
                                Website <em>Optional</em>
                                <input
                                    id="ad-w"
                                    autocomplete="off"
                                    inputmode="url"
                                    placeholder="e.g. www.example.com"
                                    value="${esc(u.website || '')}">
                            </label>
                        </div>

                        <label>
                            Assigned project manager

                            <select id="ad-m">
                                <option value="">Unassigned</option>

                                ${d.pms.map(p => `
                                    <option
                                        value="${p.id}"
                                        ${p.id === u.pmId ? 'selected' : ''}>
                                        ${esc(p.name)}
                                    </option>
                                `).join('')}
                            </select>
                        </label>
                    ` : ''}

                    ${own
                        ? '<p class="ad-note">They have set their own password. Generate a new temporary one only if they need a reset.</p>'
                        : ''
                    }

                    <label>
                        ${own
                            ? 'New temporary password (optional)'
                            : 'Temporary password'
                        }

                        <span class="ad-pwrow">
                            <input
                                id="ad-p"
                                autocomplete="off"
                                value="${own ? '' : esc(u.password || '')}">

                            <button type="button"
                                class="ad-btn"
                                data-gen>
                                Generate
                            </button>
                        </span>
                    </label>

                    <p class="ad-hint">
                        Share these login details with the ${who} yourself.
                        They can change the password after signing in.
                    </p>

                    <p class="ad-err" id="ad-err" role="alert"></p>

                    <div class="ad-acts">
                        ${id
                            ? '<button type="button" class="ad-btn danger" data-del>Delete</button>'
                            : ''
                        }

                        <span class="ad-sp"></span>

                        <button type="button"
                            class="ad-btn"
                            data-copy>
                            Copy login
                        </button>

                        <button type="submit"
                            class="ad-btn primary">
                            ${id ? 'Save changes' : 'Add ' + who}
                        </button>
                    </div>

                </form>
            </div>
        `;

        document.body.appendChild(m);
        document.addEventListener('keydown', onKey);

        let selectedLogo = isC ? (u.logo || '') : '';
        const logoInput = isC ? $('#ad-logo-file') : null;

        if (isC) {
            logoInput.addEventListener('change', async e => {
                const file = e.target.files && e.target.files[0];
                if (!file) return;
                const error = $('#ad-err');
                error.textContent = '';

                if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
                    error.textContent = 'Choose a PNG, JPG or WebP image.';
                    e.target.value = '';
                    return;
                }
                if (file.size > 5 * 1024 * 1024) {
                    error.textContent = 'The logo must be 5 MB or smaller.';
                    e.target.value = '';
                    return;
                }

                try {
                    selectedLogo = await compressClientLogo(file);
                    $('#ad-logo-preview').innerHTML = `<img src="${selectedLogo}" alt="Client logo preview">`;
                    $('[data-logo-remove]', m).hidden = false;
                } catch (error) {
                    error.textContent = 'Could not read that image. Please try another file.';
                    e.target.value = '';
                }
            });
        }

        $('#ad-n').focus();

        m.addEventListener('click', e => {
            if (e.target === m || e.target.closest('[data-close]')) {
                return closeModal();
            }

            if (e.target.closest('[data-logo-upload]')) {
                $('#ad-logo-file').click();
            } else if (e.target.closest('[data-logo-remove]')) {
                selectedLogo = '';
                $('#ad-logo-file').value = '';
                $('#ad-logo-preview').innerHTML = '<span class="ad-logo-placeholder">＋</span>';
                $('[data-logo-remove]', m).hidden = true;
            } else if (e.target.closest('[data-gen]')) {
                $('#ad-p').value = Auth.genPw();
            } else if (e.target.closest('[data-copy]')) {
                copyLogin();
            } else if (e.target.closest('[data-del]')) {
                remove(kind, +id);
            }
        });

        $('#adForm').addEventListener('submit', e => {
            e.preventDefault();
            saveUser(kind, id ? +id : null, selectedLogo);
        });
    }

    function copyLogin() {
        const text = `Email: ${$('#ad-e').value.trim()}\nPassword: ${$('#ad-p').value.trim()}`;

        const ok = () => toast('Login details copied.');

        const no = () => toast(
            'Couldn’t copy. Select the details and copy them manually.'
        );

        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(ok, no);
        } else {
            no();
        }
    }

    /* Is this email already used by any account (including the built-in admins)? */

    function emailTaken(d, email, kind, id) {
        const all = [
            ...d.clients.map(c => ['client', c.id, c.email]),
            ...d.pms.map(m => ['pm', m.id, m.email]),
            ...d.execs.map(m => ['exec', m.id, m.email]),
            ...admins().map(a => ['admin', 0, a.email])
        ];

        return all.some(([k, i, em]) =>
            (em || '').toLowerCase() === email.toLowerCase() &&
            !(k === kind && i === id)
        );
    }

    /* ========================================
       SAVE USER
    ======================================== */

    function saveUser(kind, id, clientLogo = '') {
        const d = Auth.load();
        const isC = kind === 'client';
        const list = listFor(d, kind);
        const existing = id
            ? list.find(x => x.id === id)
            : null;

        const val = s => $(s).value.trim();

        const fail = (field, msg) => {
            $('#ad-err').textContent = msg;
            $(field).focus();
        };

        const name = val('#ad-n');
        const email = val('#ad-e');
        const pw = val('#ad-p');

        if (!name) {
            return fail('#ad-n', 'Enter a name.');
        }

        if (!/^\S+@\S+\.\S+$/.test(email)) {
            return fail('#ad-e', 'Enter a valid login email.');
        }

        if (
            isC &&
            d.clients.some(c =>
                c.id !== id &&
                (c.name || '').toLowerCase() === name.toLowerCase()
            )
        ) {
            return fail('#ad-n', 'A client with that name already exists.');
        }

        if (emailTaken(d, email, kind, id)) {
            return fail('#ad-e', 'That email is already used by another account.');
        }

        const keepPw = existing && existing.pwChanged && !pw;

        if (!keepPw && pw.length < 8) {
            return fail(
                '#ad-p',
                'The temporary password needs at least 8 characters.'
            );
        }

        let extra = {};

        if (isC) {
            const phone = val('#ad-ph');
            let website = val('#ad-w');

            if (phone && !/^[+\d][\d\s().-]{5,}$/.test(phone)) {
                return fail(
                    '#ad-ph',
                    'Enter a valid contact number, or leave it blank.'
                );
            }

            if (website) {
                if (!/^https?:\/\//i.test(website)) {
                    website = 'https://' + website;
                }

                let ok = false;

                try {
                    ok = /\./.test(new URL(website).hostname);
                } catch (x) {}

                if (!ok) {
                    return fail(
                        '#ad-w',
                        'Enter a valid website address, or leave it blank.'
                    );
                }
            }

            extra = {
                phone,
                website,
                pmId: $('#ad-m').value
                    ? +$('#ad-m').value
                    : null,
                logo: clientLogo
            };
        }

        if (existing) {
            Object.assign(existing, { name, email }, extra);

            if (!keepPw) {
                Object.assign(existing, {
                    password: pw,
                    pwChanged: false
                });
            }
        } else {
            list.push({
                id: d.nextId++,
                name,
                email,
                password: pw,
                pwChanged: false,
                ...extra
            });
        }

        if (!Auth.save(d)) {
            return fail(
                '#ad-n',
                'Storage is full. Changes could not be saved.'
            );
        }

        closeModal();
        render();

        toast(
            existing
                ? 'Saved.'
                : `${name} added. Share their login details with them.`
        );
    }

    /* ========================================
       DELETE USER
    ======================================== */

    function remove(kind, id) {
        const d = Auth.load();
        const list = listFor(d, kind);
        const u = list.find(x => x.id === id);

        if (!u) return;

        if (kind === 'client') {
            if (!confirm(
                `Delete ${u.name} and all of their content? This can’t be undone.`
            )) return;

            d.clients = d.clients.filter(x => x.id !== id);
            d.posts = d.posts.filter(p => p.clientId !== id);

        } else if (kind === 'exec') {
            if (!confirm(`Delete the login for ${u.name}?`)) return;

            d.execs = d.execs.filter(x => x.id !== id);

        } else {
            if (!confirm(
                `Delete ${u.name}? Their clients will become unassigned.`
            )) return;

            d.pms = d.pms.filter(x => x.id !== id);

            d.clients.forEach(c => {
                if (c.pmId === id) c.pmId = null;
            });
        }

        Auth.save(d);
        closeModal();
        render();
        toast('Deleted.');
    }

    /* ========================================
       TOAST + EVENT WIRING
    ======================================== */

    function toast(msg) {
        let t = $('#adToast');

        if (!t) {
            t = document.createElement('div');
            t.id = 'adToast';
            t.className = 'ad-toast';
            t.setAttribute('role', 'status');
            document.body.appendChild(t);
        }

        t.textContent = msg;
        t.classList.add('show');

        clearTimeout(toast.t);

        toast.t = setTimeout(() => {
            t.classList.remove('show');
        }, 2600);
    }

    $('#adTabs').addEventListener('click', e => {
        const b = e.target.closest('[data-tab]');

        if (b) {
            tab = b.dataset.tab;
            render();
        }
    });

    $('#adAdd').addEventListener('click', () => {
        openForm(tab);
    });

    $('#adList').addEventListener('click', e => {
        const b = e.target.closest('[data-edit]');

        if (b) {
            openForm(tab, +b.dataset.edit);
        }
    });

    $('#adSignOut').addEventListener('click', () => {
        Auth.signOut(LOGIN_URL);
    });

    document.addEventListener('click', e => {
        const m = $('.ad-user');

        if (m && m.open && !m.contains(e.target)) {
            m.open = false;
        }
    });

    window.addEventListener('storage', e => {
        if (e.key === Auth.KEY) {
            render();
        }
    });

    Auth.seed();
    render();

})();
