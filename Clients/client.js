/* Client portal: overview, a view-only calendar, and a discussion with the project manager on each post.
   Clients can look at posts, approve them, ask for changes and send messages. They can't edit content.
   Reads the same saved calendar the project manager works in (one per client).
   Navigation, account actions and logout live in sidebar.js. */
document.addEventListener('DOMContentLoaded', () => {
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const pad = (n) => String(n).padStart(2, '0');

    // ===== WHO IS HERE =====
    const LOGIN_URL = '../login/login.html';

    if (typeof Auth === 'undefined') {
        document.body.innerHTML = '<p style="padding:24px;font-family:sans-serif">auth.js is not loaded. Check the script paths in client.html.</p>';
        return;
    }
    const me = Auth.requireRole(['client'], LOGIN_URL);
    if (!me) return;

    const clientId = me.id;
    const myKey = 'client:' + me.id;
    const STORAGE_KEY = 'onepoint-content-items:' + clientId;      // the calendar (shared with the project manager)
    const SETTINGS_KEY = 'onepoint-content-settings:' + clientId;  // monthly theme and tagline

    // ===== STATUS =====
    // A post moves through: being worked on -> awaiting approval -> (revisions requested) -> scheduled -> done
    const STATE_LABEL = {
        awaiting: 'Awaiting approval',
        revision: 'Revisions requested',
        working: 'Being worked on',
        scheduled: 'Scheduled',
        done: 'Done'
    };
    const STATE_ORDER = ['awaiting', 'revision', 'working', 'scheduled', 'done'];
    const ROLE_NAME = { pm: 'Project manager', exec: 'Executive', client: 'Client' };

    function isReady(item) {
        return !!(item.caption && item.caption.trim()) && !!item.artwork;
    }
    function reviewState(item) {
        if (!isReady(item)) return 'working';
        if (item.review === 'approved') return item.date >= toDateStr(new Date()) ? 'scheduled' : 'done';
        if (item.review === 'revision') return 'revision';
        return 'awaiting';
    }

    // ===== STORAGE =====
    function loadItems() {
        try { const v = JSON.parse(localStorage.getItem(STORAGE_KEY)); return Array.isArray(v) ? v : []; }
        catch (e) { return []; }
    }
    function loadSettings() {
        try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; }
        catch (e) { return {}; }
    }
    // Always re-read the calendar just before changing one post, so nothing the project manager saved is overwritten.
    function mutate(id, fn) {
        const items = loadItems();
        const item = items.find(i => i.id === id);
        if (!item) return null;
        fn(item);
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(items)); }
        catch (e) { toast('Could not save. Browser storage is full.'); return null; }
        return item;
    }

    // ===== HELPERS =====
    function toDateStr(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
    function dateOf(dateStr) { return new Date(`${dateStr}T00:00:00`); }
    function prettyDate(dateStr) { return dateOf(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
    function longDate(dateStr) { return dateOf(dateStr).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }); }
    function fmtTime(t) {
        if (!t) return '';
        const [h, m] = t.split(':').map(Number);
        return `${((h + 11) % 12) + 1}:${pad(m)} ${h >= 12 ? 'PM' : 'AM'}`;
    }
    function fmtWhen(iso) {
        return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    }
    function labelOf(item) { return `“${item.title || 'Untitled content'}” (${prettyDate(item.date)})`; }
    function snippet(text) { return text.length > 90 ? text.slice(0, 90) + '…' : text; }

    let toastTimer;
    function toast(message) {
        const t = $('clToast');
        t.textContent = message;
        t.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
    }

    // Tell the project manager and executives about something this client did on a post.
    function tell(title, message, dedupe, item) {
        Auth.notify({
            to: Auth.audience(clientId, ['pm', 'exec'], me),
            clientId, month: item.date.slice(0, 7), postId: item.id,
            title, message, dedupe
        });
    }

    function newEntry(kind, text) {
        return {
            id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
            kind, text, at: new Date().toISOString(),
            by: me.name, role: 'client', byKey: myKey
        };
    }

    // ===== STATE =====
    const now = new Date();
    const params = new URLSearchParams(window.location.search);
    let viewYear = now.getFullYear();
    let viewMonth = now.getMonth();
    let tab = 'overview';
    let openId = null;          // the post window that is open
    let reviseOpen = false;     // "request changes" box showing

    // ===== PAGE CHROME =====
    // The sidebar owns the nav and logout. The top-right bar holds notifications (#notifMount) and the account menu.
    $('clWelcome').textContent = `Welcome, ${me.name}`;
    $('clInitials').textContent = me.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
    $('clName').textContent = me.name;
    $('clSignOut').addEventListener('click', () => Auth.signOut(LOGIN_URL));
    $('clPassword').addEventListener('click', () => { $('clAccount').open = false; openPasswordDialog(); });
    document.addEventListener('click', (e) => {
        const menu = $('clAccount');
        if (menu.open && !menu.contains(e.target)) menu.open = false;
    });

    function setTab(name, updateUrl) {
        tab = name;
        $('viewOverview').hidden = name !== 'overview';
        $('viewCalendar').hidden = name !== 'calendar';
        if (updateUrl) history.replaceState(null, '', name === 'calendar' ? '#calendar' : window.location.pathname + window.location.search);
        window.dispatchEvent(new CustomEvent('client:tab', { detail: name })); // sidebar listens to highlight the active item
        refresh();
    }

    // Sidebar links point to "#overview" and "#calendar"
    window.addEventListener('hashchange', () => {
        setTab(window.location.hash === '#calendar' ? 'calendar' : 'overview', false);
    });

    // Hooks for sidebar.js
    window.ClientPortal = {
        setTab,
        changePassword: () => openPasswordDialog(),
        signOut: () => Auth.signOut(LOGIN_URL),
        user: me
    };

    // ===== OVERVIEW =====
    function postRow(item) {
        const state = reviewState(item);
        const channels = (item.channels || []).join(', ') || 'No channels';
        return `
        <button type="button" class="cl-row" data-post="${esc(item.id)}">
            <span class="cl-row-date"><b>${esc(prettyDate(item.date))}</b><small>${esc(fmtTime(item.time))}</small></span>
            <span class="cl-row-main">
                <strong>${esc(item.title || 'Untitled content')}</strong>
                <small>${esc(channels)}${item.category ? ' · ' + esc(item.category) : ''}</small>
            </span>
            <span class="cl-badge st-${state}">${STATE_LABEL[state]}</span>
        </button>`;
    }

    function renderOverview() {
        const items = loadItems();
        const todayStr = toDateStr(new Date());

        const counts = { awaiting: 0, revision: 0, working: 0, scheduled: 0, done: 0 };
        items.forEach(i => { counts[reviewState(i)]++; });
        $('clStats').innerHTML = STATE_ORDER.map(k =>
            `<div class="cl-stat"><b>${counts[k]}</b><span>${STATE_LABEL[k]}</span></div>`).join('');

        const today = items.filter(i => i.date === todayStr)
            .sort((a, b) => (a.time || '').localeCompare(b.time || ''));
        $('clToday').innerHTML = today.length
            ? `<div class="cl-rows">${today.map(postRow).join('')}</div>`
            : '<p class="cl-empty">Nothing planned for today.</p>';

        const review = items.filter(i => reviewState(i) === 'awaiting')
            .sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`));
        $('clReview').innerHTML = review.length
            ? `<div class="cl-rows">${review.map(postRow).join('')}</div>`
            : '<p class="cl-empty">Nothing to review right now. New submissions from your project manager will appear here.</p>';
    }

    // ===== CALENDAR (view only) =====
    function renderCalendar() {
        const items = loadItems();
        const settings = loadSettings();
        const mk = `${viewYear}-${pad(viewMonth + 1)}`;
        const todayStr = toDateStr(new Date());

        $('clMonth').textContent = new Date(viewYear, viewMonth, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

        const theme = ((settings.theme || {})[mk] || '').trim();
        const tagline = ((settings.tagline || {})[mk] || '').trim();
        $('clThemeLine').textContent = [theme && `Theme: ${theme}`, tagline && `“${tagline}”`].filter(Boolean).join('  ·  ');

        const first = new Date(viewYear, viewMonth, 1).getDay();
        const days = new Date(viewYear, viewMonth + 1, 0).getDate();
        const total = Math.ceil((first + days) / 7) * 7;

        let html = '';
        for (let i = 0; i < total; i++) {
            const d = new Date(viewYear, viewMonth, i - first + 1);
            const ds = toDateStr(d);
            const cls = ['cl-cell', d.getMonth() !== viewMonth ? 'muted' : '', ds === todayStr ? 'today' : ''].filter(Boolean).join(' ');
            const pills = items.filter(it => it.date === ds)
                .sort((a, b) => (a.time || '').localeCompare(b.time || ''))
                .map(it => `<button type="button" class="cl-pill st-${reviewState(it)}" data-post="${esc(it.id)}" title="${esc(it.title || 'Untitled content')}"><span>${esc(it.title || 'Untitled content')}</span></button>`)
                .join('');
            html += `<div class="${cls}"><span class="cl-num">${d.getDate()}</span><div class="cl-ev">${pills}</div></div>`;
        }
        $('clDays').innerHTML = html;
    }

    $('clPrev').addEventListener('click', () => { viewMonth--; if (viewMonth < 0) { viewMonth = 11; viewYear--; } renderCalendar(); });
    $('clNext').addEventListener('click', () => { viewMonth++; if (viewMonth > 11) { viewMonth = 0; viewYear++; } renderCalendar(); });
    $('clToday-btn').addEventListener('click', () => { viewYear = now.getFullYear(); viewMonth = now.getMonth(); renderCalendar(); });

    // ===== POST WINDOW =====
    const modal = $('postModal');

    function openPost(id) {
        openId = id;
        reviseOpen = false;
        modal.hidden = false;
        document.body.style.overflow = 'hidden';
        renderPost();
    }
    function closePost() {
        openId = null;
        reviseOpen = false;
        modal.hidden = true;
        modal.innerHTML = '';
        document.body.style.overflow = '';
    }

    function actionsHtml(item, state) {
        if (state === 'working') {
            return '<p class="cl-info">Your project manager is still preparing this post. You’ll be notified when it’s ready for your review.</p>';
        }
        if (state === 'scheduled' || state === 'done') {
            const when = item.approvedAt ? ` on ${new Date(item.approvedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : '';
            return `<p class="cl-ok">✓ You approved this post${esc(when)}.</p>` +
                (state === 'scheduled' ? '<button type="button" class="cl-btn ghost" data-unapprove>Undo approval</button>' : '');
        }
        if (reviseOpen) {
            return `
            <div class="cl-revise">
                <label for="revText">What would you like changed?</label>
                <textarea id="revText" rows="3" placeholder="e.g. Please use a different photo, and shorten the caption."></textarea>
                <p class="cl-err" id="revErr" role="alert"></p>
                <div class="cl-row-btns">
                    <button type="button" class="cl-btn" data-revise-cancel>Cancel</button>
                    <button type="button" class="cl-btn primary" data-revise-send>Send request</button>
                </div>
            </div>`;
        }
        const note = state === 'revision'
            ? '<p class="cl-info">You asked for changes. Your project manager has been notified and will send the updated post back to you.</p>'
            : '';
        return `${note}
            <button type="button" class="cl-btn primary" data-approve>Approve post</button>
            ${state === 'awaiting' ? '<button type="button" class="cl-btn" data-revise-open>Request changes</button>' : ''}`;
    }

    function threadHtml(item) {
        const list = item.comments || [];
        if (!list.length) return '<p class="cl-thread-empty">No messages yet. Ask your project manager a question or share your thoughts.</p>';
        return list.map(c => {
            if (c.kind && c.kind !== 'comment' && c.kind !== 'revision') {
                return `<div class="cl-event">${esc(c.byKey === myKey ? 'You' : c.by)} ${esc(c.text)} · ${esc(fmtWhen(c.at))}</div>`;
            }
            const mine = c.byKey === myKey;
            const who = mine ? 'You' : `${c.by}${ROLE_NAME[c.role] ? ' · ' + ROLE_NAME[c.role] : ''}`;
            return `
            <div class="cl-msg${mine ? ' mine' : ''}${c.kind === 'revision' ? ' revision' : ''}">
                <span class="cl-msg-by">${esc(who)} · ${esc(fmtWhen(c.at))}</span>
                ${c.kind === 'revision' ? '<strong class="cl-msg-tag">Requested changes</strong>' : ''}
                <p>${esc(c.text)}</p>
            </div>`;
        }).join('');
    }

    function renderPost() {
        const item = loadItems().find(i => i.id === openId);
        if (!item) { closePost(); return; }
        const state = reviewState(item);

        // keep anything half-typed when the window redraws
        const draft = { comment: ($('cmText') || {}).value || '', revise: ($('revText') || {}).value || '' };

        const title = item.title || 'Untitled content';
        const channels = (item.channels || []).join(', ') || 'None';
        modal.innerHTML = `
        <div class="cl-sheet" role="dialog" aria-modal="true" aria-labelledby="pmTitle">
            <div class="cl-sheet-head">
                <div>
                    <span class="cl-eyebrow">${esc(longDate(item.date))}${item.time ? ' · ' + esc(fmtTime(item.time)) : ''}</span>
                    <h2 id="pmTitle">${esc(title)}</h2>
                </div>
                <button type="button" class="cl-x" data-close aria-label="Close">×</button>
            </div>
            <div class="cl-sheet-body">
                <div class="cl-col-a">
                    <div class="cl-art">${item.artwork
                        ? `<img src="${esc(item.artwork)}" alt="Artwork for ${esc(title)}">`
                        : '<div class="cl-art-empty">No artwork yet</div>'}</div>
                    <dl class="cl-meta">
                        <div><dt>Channels</dt><dd>${esc(channels)}</dd></div>
                        <div><dt>Category</dt><dd>${esc(item.category || '—')}</dd></div>
                        <div><dt>Goal</dt><dd>${esc(item.goal || '—')}</dd></div>
                    </dl>
                </div>
                <div class="cl-col-b">
                    <span class="cl-badge st-${state}">${STATE_LABEL[state]}</span>

                    <h3>Caption</h3>
                    <div class="cl-caption">${item.caption && item.caption.trim() ? esc(item.caption) : '<em>No caption yet</em>'}</div>
                    ${item.caption && item.caption.trim() ? '<button type="button" class="cl-btn cl-copy" data-copy>Copy caption</button>' : ''}

                    <div class="cl-actions">${actionsHtml(item, state)}</div>

                    <h3>Discussion with your project manager</h3>
                    <div class="cl-thread" id="thread">${threadHtml(item)}</div>
                    <div class="cl-compose">
                        <textarea id="cmText" rows="2" placeholder="Write a message..."></textarea>
                        <button type="button" class="cl-btn primary" data-send>Send</button>
                    </div>
                </div>
            </div>
        </div>`;

        if ($('cmText')) $('cmText').value = draft.comment;
        if ($('revText')) { $('revText').value = draft.revise; if (reviseOpen) $('revText').focus(); }
        const thread = $('thread');
        thread.scrollTop = thread.scrollHeight;
    }

    modal.addEventListener('click', (e) => {
        if (e.target === modal || e.target.closest('[data-close]')) { closePost(); return; }

        const id = openId;
        if (!id) return;

        if (e.target.closest('[data-copy]')) {
            const item = loadItems().find(i => i.id === id);
            if (item && navigator.clipboard) navigator.clipboard.writeText(item.caption).then(() => toast('Caption copied.'), () => toast('Couldn’t copy the caption.'));
        } else if (e.target.closest('[data-approve]')) {
            const item = mutate(id, it => {
                it.review = 'approved';
                it.approvedAt = new Date().toISOString();
                (it.comments = it.comments || []).push(newEntry('approved', 'approved this post'));
            });
            if (item) {
                tell('Post approved', `${me.name} approved ${labelOf(item)}.`, `review:${item.id}`, item);
                toast('Post approved. Thank you!');
            }
        } else if (e.target.closest('[data-unapprove]')) {
            const item = mutate(id, it => {
                it.review = 'pending';
                delete it.approvedAt;
                (it.comments = it.comments || []).push(newEntry('unapproved', 'removed their approval'));
            });
            if (item) tell('Approval removed', `${me.name} removed their approval of ${labelOf(item)}.`, `review:${item.id}`, item);
        } else if (e.target.closest('[data-revise-open]')) {
            reviseOpen = true;
        } else if (e.target.closest('[data-revise-cancel]')) {
            reviseOpen = false;
        } else if (e.target.closest('[data-revise-send]')) {
            const text = ($('revText').value || '').trim();
            if (!text) { $('revErr').textContent = 'Please tell us what you’d like changed.'; $('revText').focus(); return; }
            const item = mutate(id, it => {
                it.review = 'revision';
                delete it.approvedAt;
                (it.comments = it.comments || []).push(newEntry('revision', text));
            });
            if (!item) return;
            tell('Revisions requested', `${me.name} asked for changes to ${labelOf(item)}: “${snippet(text)}”`, `review:${item.id}`, item);
            reviseOpen = false;
            $('revText').value = '';
            toast('Your request was sent.');
        } else if (e.target.closest('[data-send]')) {
            const box = $('cmText');
            const text = box.value.trim();
            if (!text) { box.focus(); return; }
            const item = mutate(id, it => { (it.comments = it.comments || []).push(newEntry('comment', text)); });
            if (!item) return;
            tell('New message', `${me.name} on ${labelOf(item)}: “${snippet(text)}”`, null, item);
            box.value = '';
        } else {
            return;
        }
        refresh();
    });

    // Ctrl/Cmd + Enter sends a message
    modal.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target.id === 'cmText') {
            e.preventDefault();
            modal.querySelector('[data-send]').click();
        }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openId) closePost(); });

    // Any post button (a row on the overview, or a pill on the calendar) opens its window
    document.addEventListener('click', (e) => {
        const trigger = e.target.closest('[data-post]');
        if (trigger && !modal.contains(trigger)) openPost(trigger.dataset.post);
    });

    // ===== CHANGE PASSWORD =====
    function openPasswordDialog() {
        const overlay = document.createElement('div');
        overlay.className = 'cl-backdrop';
        overlay.innerHTML = `
        <div class="cl-sheet small" role="dialog" aria-modal="true" aria-labelledby="pwTitle">
            <div class="cl-sheet-head">
                <div><span class="cl-eyebrow">Account</span><h2 id="pwTitle">Change password</h2></div>
                <button type="button" class="cl-x" data-x aria-label="Close">×</button>
            </div>
            <form id="pwForm" novalidate>
                <div class="cl-sheet-body">
                    <div class="cl-field"><label for="pwNew">New password</label><input id="pwNew" type="password" autocomplete="new-password"></div>
                    <div class="cl-field"><label for="pwConfirm">Confirm new password</label><input id="pwConfirm" type="password" autocomplete="new-password"></div>
                    <p class="cl-err" id="pwErr" role="alert"></p>
                </div>
                <div class="cl-sheet-foot">
                    <button type="button" class="cl-btn" data-x>Cancel</button>
                    <button type="submit" class="cl-btn primary">Save password</button>
                </div>
            </form>
        </div>`;
        document.body.appendChild(overlay);

        const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); };
        const onKey = (e) => { if (e.key === 'Escape') close(); };
        document.addEventListener('keydown', onKey);
        overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
        overlay.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', close));
        overlay.querySelector('#pwNew').focus();

        overlay.querySelector('#pwForm').addEventListener('submit', (e) => {
            e.preventDefault();
            const a = overlay.querySelector('#pwNew').value;
            const b = overlay.querySelector('#pwConfirm').value;
            const err = overlay.querySelector('#pwErr');
            if (a.length < 8) { err.textContent = 'Use at least 8 characters.'; return; }
            if (a !== b) { err.textContent = 'The passwords don’t match.'; return; }
            if (!Auth.changePassword(a)) { err.textContent = 'Couldn’t update the password. Please sign in again.'; return; }
            close();
            toast('Password updated.');
        });
    }

    // ===== REFRESH + INIT =====
    function refresh() {
        if (tab === 'overview') renderOverview(); else renderCalendar();
        if (openId) renderPost();
    }

    // Update live when the project manager changes something in another tab
    window.addEventListener('storage', (e) => {
        if (e.key === STORAGE_KEY || e.key === SETTINGS_KEY) refresh();
    });

    // Opened from a notification (?post=ID), or straight to the calendar (#calendar)
    const target = loadItems().find(i => i.id === params.get('post'));
    if (target) { viewYear = dateOf(target.date).getFullYear(); viewMonth = dateOf(target.date).getMonth(); }
    setTab(window.location.hash === '#calendar' ? 'calendar' : 'overview', false);
    if (target) openPost(target.id);
});