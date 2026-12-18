/* Client portal: overview dashboard, a view-only calendar with one approval per month,
   and a revision request form on each post.
   Clients can look at posts, approve the month and request changes. They can't edit content.
   Reads the same saved calendar the Account Manager works in (one per client).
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
    const STORAGE_KEY = 'onepoint-content-items:' + clientId;      // the calendar (shared with the Account Manager)
    const SETTINGS_KEY = 'onepoint-content-settings:' + clientId;  // monthly theme and tagline
    const APPROVAL_KEY = 'onepoint-content-approvals:' + clientId; // one approval per month: { "2026-12": { status, note, at, by } }
    const GOALS_KEY = 'onepoint-content-goals:' + clientId;        // five goals per month: { "2026-12": ["goal 1", ... "goal 5"] }
    const MAX_REVISION = 500;                                      // characters allowed in a revision request
    const APPROVED_BANNER_MS = 5000;                               // how long the "You approved..." banner stays visible

    // ===== STATUS =====
    // Posts are not approved one by one. The client approves the whole month from the calendar page.
    function isReady(item) {
        return !!(item.caption && item.caption.trim()) && !!(item.artwork || item.videoUrl);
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
    function loadApprovals() {
        try { return JSON.parse(localStorage.getItem(APPROVAL_KEY)) || {}; }
        catch (e) { return {}; }
    }
    function loadGoals() {
        try { return JSON.parse(localStorage.getItem(GOALS_KEY)) || {}; }
        catch (e) { return {}; }
    }
    function saveApproval(mk, data) {
        const all = loadApprovals();
        all[mk] = Object.assign({}, all[mk], data);
        try { localStorage.setItem(APPROVAL_KEY, JSON.stringify(all)); return true; }
        catch (e) { toast('Could not save. Browser storage is full.'); return false; }
    }
    // Always re-read the calendar just before changing one post, so nothing the Account Manager saved is overwritten.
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

    // empty | working | awaiting | approved
    // 'awaiting' only after the Account Manager has sent the month for review.
    function monthStatus(mk) {
        const posts = loadItems().filter(i => (i.date || '').startsWith(mk));
        if (!posts.length) return 'empty';
        if (!posts.every(isReady)) return 'working';
        const a = loadApprovals()[mk];
        if (a && a.status === 'approved') return 'approved';
        if (a && a.status === 'submitted') return 'awaiting';
        return 'working';   // not sent by the Account Manager yet
    }
    // A post whose date has passed counts as posted. Posted content can't be revised anymore.
    function isPosted(item) { return (item.date || '') < toDateStr(new Date()); }

    // A post's calendar colour: done | revision | revised | scheduled
    //   done      = the post date is before today (always green, whatever happened with revisions)
    //   revision  = upcoming post with an open revision request from the client
    //   revised   = upcoming post whose revision request the PM marked as revised
    //   scheduled = everything else that is still to come
    function reviewState(item) {
        if (item.date < toDateStr(new Date())) return 'done';
        if (openRevision(item)) return 'revision';
        if ((item.comments || []).some(c => c.kind === 'revision' && c.resolvedAt)) return 'revised';
        return 'scheduled';
    }

    let toastTimer;
    function toast(message) {
        const t = $('clToast');
        t.textContent = message;
        t.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
    }

    // Tell the Account Manager and executives about something this client did.
    function tell(title, message, dedupe, item) {
        Auth.notify({
            to: Auth.audience(clientId, ['pm', 'exec'], me),
            clientId, month: item.date.slice(0, 7), postId: item.id,
            title, message, dedupe
        });
    }
    function tellMonth(title, message, dedupe, mk) {
        Auth.notify({
            to: Auth.audience(clientId, ['pm', 'exec'], me),
            clientId, month: mk, title, message, dedupe
        });
    }

    // Revision requests are saved as comments with kind 'revision', so the Account Manager's side keeps working.
    function newEntry(kind, text) {
        return {
            id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
            kind, text, at: new Date().toISOString(),
            by: me.name, role: 'client', byKey: myKey
        };
    }

    // One open revision request per post at a time: it stays open until the Account Manager marks it as revised
    // or the client withdraws it. While it is open the client can add details to it, but not send a second one.
    const isOpenRevision = (c) => c.kind === 'revision' && !c.resolvedAt && !c.withdrawnAt;
    const openRevision = (item) => (item.comments || []).filter(isOpenRevision).pop();

    // ===== STATE =====
    const now = new Date();
    const params = new URLSearchParams(window.location.search);

    // A notification link looks like client.html?post=ID. Read the id once, then remove it from the
    // address bar straight away so that refreshing the page does not open the post window again.
    const postFromLink = params.get('post');
    if (params.has('post')) {
        params.delete('post');
        const qs = params.toString();
        history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : '') + window.location.hash);
    }

    let viewYear = now.getFullYear();
    let viewMonth = now.getMonth();
    let tab = 'overview';
    let openId = null;             // the post window that is open

    // "You approved..." banner: only shown immediately after clicking Approve.
    // Previously approved months stay hidden when the client reopens or refreshes the page.
    const dismissedApprovals = new Set();

    // Hide banners for approvals that were already saved before this page opened.
    Object.entries(loadApprovals()).forEach(([month, approval]) => {
        if (approval && approval.status === 'approved') {
            dismissedApprovals.add(month);
        }
    });

    let approvalTimer = null;
    let approvalTimerKey = null;          // which month that timer belongs to
    function clearApprovalTimer() {
        clearTimeout(approvalTimer);
        approvalTimer = null;
        approvalTimerKey = null;
    }

    // ===== PAGE CHROME =====
    // The sidebar owns the nav and logout. The top-right bar holds notifications (#notifMount) and the account menu.
    function renderClientLogo() {
        const logoSlot = $('clClientLogo');
        if (!logoSlot) return;
        const record = Auth.load().clients.find(c => c.id === clientId);
        const logo = record && record.logo ? record.logo : '';
        const name = (record && record.name) || me.name || '';
        logoSlot.innerHTML = '';
        if (logo) {
            logoSlot.classList.add('has-logo');
            logoSlot.setAttribute('aria-hidden', 'false');
            const img = document.createElement('img');
            img.src = logo;
            img.alt = `${name} logo`;
            logoSlot.appendChild(img);
        } else {
            logoSlot.classList.remove('has-logo');
            logoSlot.setAttribute('aria-hidden', 'true');
            logoSlot.textContent = name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
        }
    }

    renderClientLogo();
    $('clInitials').textContent = me.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
    $('clName').textContent = me.name;
    $('clSignOut').addEventListener('click', () => Auth.signOut(LOGIN_URL));
    $('clPassword').addEventListener('click', () => { $('clAccount').open = false; openPasswordDialog(); });
    document.addEventListener('click', (e) => {
        const menu = $('clAccount');
        if (menu.open && !menu.contains(e.target)) menu.open = false;
    });

    const calSection = $('viewCalendar');
    const clCalHead = document.querySelector('.cl-cal-head');
    const clToolbar = document.querySelector('.cl-cal .cl-toolbar');
    function syncClientStickyOffset() {
        if (!calSection || calSection.hidden) return;
        if (clCalHead) calSection.style.setProperty('--cl-head-h', `${clCalHead.offsetHeight}px`);
        if (clToolbar) calSection.style.setProperty('--cl-toolbar-h', `${clToolbar.offsetHeight}px`);
    }
    if (window.ResizeObserver) {
        const ro = new ResizeObserver(syncClientStickyOffset);
        if (clCalHead) ro.observe(clCalHead);
        if (clToolbar) ro.observe(clToolbar);
    } else {
        window.addEventListener('resize', syncClientStickyOffset);
    }

    function setTab(name, updateUrl) {
        tab = name;
        $('viewOverview').hidden = name !== 'overview';
        $('viewCalendar').hidden = name !== 'calendar';
        $('clBrand').hidden = name !== 'calendar';   // logo + "Content calendar" only on the calendar tab
        if (updateUrl) history.replaceState(null, '', name === 'calendar' ? '#calendar' : window.location.pathname + window.location.search);
        window.dispatchEvent(new CustomEvent('client:tab', { detail: name })); // sidebar listens to highlight the active item
        refresh();
        syncClientStickyOffset();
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
    const BRANDS = {
        facebook: { bg: '#1877f2', glyph: 'f' },
        instagram: { bg: 'linear-gradient(45deg,#f9a825,#e91e63,#7b1fa2)', glyph: '◎' },
        linkedin: { bg: '#0a66c2', glyph: 'in' },
        tiktok: { bg: '#000', glyph: '♪' },
        twitter: { bg: '#111', glyph: 'X' },
        youtube: { bg: '#ff0000', glyph: '▶' }
    };
    function brandOf(name) {
        const k = String(name).toLowerCase();
        const hit = Object.keys(BRANDS).find(b => k.includes(b));
        return hit ? BRANDS[hit] : { bg: '#6b7280', glyph: String(name).charAt(0).toUpperCase() };
    }
    // Small round platform icons for the calendar pills, and icon + name chips for the post window
    function channelIcons(channels) {
        return (channels || []).map(c => {
            const b = brandOf(c);
            return `<span class="cl-ch" style="background:${b.bg}" title="${esc(c)}">${esc(b.glyph)}</span>`;
        }).join('');
    }
    function channelChips(channels) {
        return (channels || []).map(c => {
            const b = brandOf(c);
            return `<span class="cl-chip"><span class="cl-ch" style="background:${b.bg}">${esc(b.glyph)}</span>${esc(c)}</span>`;
        }).join('') || 'None';
    }
    const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    function whenLabel(iso) {
        const d = new Date(iso), t = new Date();
        const y = new Date(t); y.setDate(t.getDate() - 1);
        if (d.toDateString() === t.toDateString()) return fmtTime(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
        if (d.toDateString() === y.toDateString()) return 'Yesterday';
        return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }

    const ICON_DOC = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm7 1.5V8h4.5L13 3.5zM8 12h8v1.5H8V12zm0 3.5h8V17H8v-1.5z"/></svg>';
    const ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.5"/></svg>';
    const ICON_CHAT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01" stroke-linecap="round"/></svg>';
    const ICON_PENCIL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
    const ICON_CAL = `<svg viewBox="0 0 150 140" aria-hidden="true">
        <ellipse cx="60" cy="75" rx="52" ry="55" fill="#fbe3e6"/>
        <rect x="28" y="28" width="92" height="88" rx="10" fill="#fff" stroke="#e5e5e5" transform="rotate(-6 74 72)"/>
        <path d="M28 38a10 10 0 0 1 10-10h72a10 10 0 0 1 10 10v14H28z" fill="#dc1e2d" transform="rotate(-6 74 72)"/>
        <circle cx="96" cy="86" r="14" fill="#dc1e2d"/><path d="M89 86l5 5 9-10" stroke="#fff" stroke-width="3" fill="none"/>
    </svg>`;

    const PILLS = {
        empty: ['idle', 'Nothing planned yet'],
        working: ['info', 'Being prepared'],
        awaiting: ['warn', 'Ready for review'],
        approved: ['ok', 'Approved']
    };

    function renderOverview() {
        const items = loadItems();
        const nowD = new Date();
        const todayStr = toDateStr(nowD);
        const mk = todayStr.slice(0, 7);
        const monthName = nowD.toLocaleDateString('en-US', { month: 'long' });
        $('clSub').textContent = `Here’s your content update for ${monthName}.`;

        // this month's plan
        const month = items.filter(i => (i.date || '').startsWith(mk));
        const pill = PILLS[monthStatus(mk)];

        // posts per platform
        const byChannel = {};
        month.forEach(i => (i.channels || []).forEach(c => { byChannel[c] = (byChannel[c] || 0) + 1; }));
        const channels = Object.entries(byChannel).sort((a, b) => b[1] - a[1]);

        // revision requests still waiting on the Account Manager
        const openCount = items.filter(i => openRevision(i)).length;

        // the month as a ribbon: one cell per day, coloured where a post is planned
        const daysInMonth = new Date(nowD.getFullYear(), nowD.getMonth() + 1, 0).getDate();
        let ribbon = '';
        for (let d = 1; d <= daysInMonth; d++) {
            const ds = `${mk}-${pad(d)}`;
            const wd = new Date(nowD.getFullYear(), nowD.getMonth(), d).getDay();
            const posts = month.filter(i => i.date === ds);
            const cls = ['cl-day', wd === 0 || wd === 6 ? 'wkend' : '', ds === todayStr ? 'today' : '', posts.length ? 'has st-' + reviewState(posts[0]) : ''].filter(Boolean).join(' ');
            const inner = `<i>${'SMTWTFS'[wd]}</i><b>${d}</b><span class="cl-day-dots">${posts.slice(0, 3).map(() => '<em></em>').join('')}</span>`;
            ribbon += posts.length
                ? `<button type="button" class="${cls}" data-post="${esc(posts[0].id)}" title="${esc(posts.map(p => p.title || 'Untitled content').join(', '))}">${inner}</button>`
                : `<span class="${cls}">${inner}</span>`;
        }

        // coming up
        const upcoming = items.filter(i => i.date >= todayStr)
            .sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`))
            .slice(0, 4);

        // recent requests (last real message on each post)
        const convos = items.map(i => {
            const msgs = (i.comments || []).filter(c => !c.kind || c.kind === 'comment' || c.kind === 'revision');
            return { item: i, last: msgs[msgs.length - 1] };
        }).filter(c => c.last)
            .sort((a, b) => b.last.at.localeCompare(a.last.at))
            .slice(0, 3);
        const fresh = convos.filter(c => c.last.byKey !== myKey).length;

        $('clDash').innerHTML = `
        <div class="cl-dash-left">
            <div class="cl-card cl-hero">
                <div class="cl-hero-art">${ICON_CAL}</div>
                <div class="cl-hero-body">
                    <div class="cl-hero-top"><h2>Your ${esc(monthName)} Calendar</h2><span class="cl-d-pill ${pill[0]}">${pill[1]}</span></div>
                    <div class="cl-hero-big">${month.length} <small>planned ${month.length === 1 ? 'post' : 'posts'}</small></div>
                    <p>${month.length ? 'Your project manager has prepared your content for this month.' : 'Your project manager is still planning this month.'}</p>
                    <button type="button" class="cl-cta" data-go="calendar">${monthStatus(mk) === 'awaiting' ? 'Review &amp; approve →' : 'View my calendar →'}</button>
                </div>
            </div>
            <div class="cl-dash-tiles">
                <div class="cl-card cl-tile"><span class="cl-tile-ico">${ICON_DOC}</span><div><b>${month.length}</b><span>Planned contents</span></div></div>
                <div class="cl-card cl-tile"><span class="cl-tile-ico">${ICON_SHARE}</span><div><b>${channels.length}</b><span>Social platforms</span></div></div>
            </div>
        </div>

        <div class="cl-card cl-tile">
            <div class="cl-tile-top"><span class="cl-tile-ico">${ICON_DOC}</span><span class="cl-tile-label">Planned posts</span></div>
            <b>${month.length}</b>
            <span class="cl-tile-sub">in ${esc(monthName)}</span>
        </div>

        <div class="cl-card cl-tile">
            <div class="cl-tile-top"><span class="cl-tile-ico">${ICON_SHARE}</span><span class="cl-tile-label">Social platforms</span></div>
            <b>${channels.length}</b>
            ${channels.length ? `
            <div class="cl-seg" aria-hidden="true">${channels.map(([name, n]) => `<i style="flex:${n};background:${brandOf(name).bg}"></i>`).join('')}</div>
            <div class="cl-seg-key">${channels.map(([name, n]) => `<span><i style="background:${brandOf(name).bg}"></i>${esc(name)} <b>${n}</b></span>`).join('')}</div>`
                : '<span class="cl-tile-sub">None planned yet</span>'}
        </div>

        <div class="cl-card cl-tile">
            <div class="cl-tile-top"><span class="cl-tile-ico">${ICON_PENCIL}</span><span class="cl-tile-label">Open requests</span></div>
            <b>${openCount}</b>
            <span class="cl-tile-sub">${openCount ? 'Waiting on your Account Manager' : 'Nothing waiting'}</span>
        </div>

        <div class="cl-dash-bottom">
            <div class="cl-card">
                <div class="cl-card-head"><h2>Coming up</h2><button type="button" class="cl-link" data-go="calendar">View calendar</button></div>
                ${upcoming.length ? upcoming.map(i => `
                <button type="button" class="cl-d-row" data-post="${esc(i.id)}">
                    <span class="cl-d-date"><b>${dateOf(i.date).getDate()}</b><small>${esc(dateOf(i.date).toLocaleDateString('en-US', { month: 'short' }))}</small></span>
                    <span class="cl-d-main"><span class="cl-d-title">${esc(i.title || 'Untitled content')}</span><span class="cl-d-sub">${esc((i.channels || []).join(' · ') || 'No channels')}</span></span>
                    <span class="cl-d-tag">${esc(i.category || 'Post')}</span>
                </button>`).join('') : '<p class="cl-d-empty">Nothing coming up.</p>'}
            </div>

            <div class="cl-card">
                <div class="cl-card-head"><h2>Recent requests</h2>${fresh ? `<span class="cl-new">${fresh} new</span>` : ''}</div>
                ${convos.length ? convos.map(({ item, last }) => {
                    const mine = last.byKey === myKey;
                    const line = mine ? (last.kind === 'revision' ? (last.resolvedAt ? 'Revision completed' : last.withdrawnAt ? 'Request withdrawn' : 'Revision requested · awaiting update') : 'You sent a message')
                        : (last.role === 'pm' ? 'Your Account Manager replied' : `${last.by} commented`);
                    return `
                <button type="button" class="cl-d-row" data-post="${esc(item.id)}">
                    <span class="cl-d-chat">${ICON_CHAT}</span>
                    <span class="cl-d-main"><span class="cl-d-title">${esc(item.title || 'Untitled content')}</span><span class="cl-d-sub">${esc(line)}</span></span>
                    <span class="cl-d-when">${esc(whenLabel(last.at))}</span><span class="cl-d-chev">›</span>
                </button>`;
                }).join('') : '<p class="cl-d-empty">No revision requests yet. Open a post if you want to request changes.</p>'}
            </div>
        </div>`;
    }

    // ===== CALENDAR (view only) + MONTHLY APPROVAL =====
    // The client only approves the month. Changes to a post are asked for with that post's revision request form.
    function renderApproval() {
        const box = $('clApproval');
        const mk = `${viewYear}-${pad(viewMonth + 1)}`;
        const name = new Date(viewYear, viewMonth, 1).toLocaleDateString('en-US', { month: 'long' });
        const s = monthStatus(mk);
        const a = loadApprovals()[mk] || {};
        let html;

        // reset any fade left over from the last time the banner hid itself
        box.style.transition = '';
        box.style.opacity = '';

        if (s !== 'approved') {
            // not approved (or approval undone): forget the dismissal so the banner shows again next time
            dismissedApprovals.delete(mk);
            if (approvalTimerKey === mk) clearApprovalTimer();
        }

        if (s === 'empty') {
            html = `<p class="cl-info">Nothing is planned for ${esc(name)} yet.</p>`;
        } else if (s === 'working') {
            html = `<p class="cl-info">Your Account Manager is still preparing ${esc(name)}. You’ll be notified when the calendar is ready for your approval.</p>`;
        } else if (s === 'approved') {
            if (dismissedApprovals.has(mk)) {
                // already shown for 5 seconds: keep it hidden
                html = '';
            } else {
                const when = a.at ? ` on ${new Date(a.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : '';
                html = `<p class="cl-ok">✓ You approved the ${esc(name)} calendar${esc(when)}.</p>
                        <button type="button" class="cl-btn ghost" data-m-unapprove>Undo approval</button>`;

                // start the 5 second countdown once per showing (redraws don't restart it)
                if (approvalTimerKey !== mk) {
                    clearApprovalTimer();
                    approvalTimerKey = mk;
                    approvalTimer = setTimeout(() => hideApprovedBanner(mk), APPROVED_BANNER_MS);
                }
            }
        } else {
            html = `<p class="cl-info">Look through the posts below. To ask for a change, open the post and submit a revision request. When you’re happy with ${esc(name)}, approve the calendar.</p>
                    <button type="button" class="cl-btn primary" data-m-approve>Approve ${esc(name)} calendar</button>`;
        }
        box.className = 'cl-approval ' + s;
        box.innerHTML = html;
    }

    // Fade the approved banner out, then keep it hidden for that month
    function hideApprovedBanner(mk) {
        approvalTimer = null;
        approvalTimerKey = null;
        const box = $('clApproval');
        const stillHere = () => `${viewYear}-${pad(viewMonth + 1)}` === mk;

        if (!stillHere()) return;
        box.style.transition = 'opacity .35s ease';
        box.style.opacity = '0';

        setTimeout(() => {
            // only hide it if the month is still approved (it may have been undone meanwhile)
            if (monthStatus(mk) === 'approved') dismissedApprovals.add(mk);
            if (stillHere() && tab === 'calendar') renderApproval();
        }, 350);
    }

    $('clApproval').addEventListener('click', (e) => {
        const mk = `${viewYear}-${pad(viewMonth + 1)}`;
        const name = new Date(viewYear, viewMonth, 1).toLocaleDateString('en-US', { month: 'long' });

        if (e.target.closest('[data-m-approve]')) {
            if (!saveApproval(mk, { status: 'approved', at: new Date().toISOString(), by: me.name })) return;
            dismissedApprovals.delete(mk);   // show the "approved" banner for a fresh 5 seconds
            clearApprovalTimer();
            tellMonth('Calendar approved', `${me.name} approved the ${name} calendar.`, `approval:${mk}`, mk);
            toast('Calendar approved. Thank you!');
        } else if (e.target.closest('[data-m-unapprove]')) {
            if (!saveApproval(mk, { status: 'submitted', at: new Date().toISOString(), by: me.name })) return;
            dismissedApprovals.delete(mk);
            clearApprovalTimer();
            tellMonth('Approval removed', `${me.name} removed their approval of the ${name} calendar.`, `approval:${mk}`, mk);
        } else {
            return;
        }
        refresh();
    });
    // ----- Goals: five tiles in a row, edited from the ⋮ menu, saved per month -----
    let goalsEditMonth = null;   // month currently being edited (null = read-only)
    let goalsMenuOpen = false;
    let goalsDraft = null;       // text typed but not saved yet

    const ICON_DOTS = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';

    function renderGoals() {
        const mk = `${viewYear}-${pad(viewMonth + 1)}`;
        const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
        const saved = loadGoals()[mk] || [];
        const editing = goalsEditMonth === mk;

        // keep what was typed if the menu is opened or closed while editing
        const live = [...$('clGoals').querySelectorAll('[data-goal]')].map(t => t.value);
        if (editing && live.length) goalsDraft = live;

        const values = editing ? (goalsDraft || saved) : saved;
        const filled = saved.filter(g => g && g.trim()).length;

        let body;
        if (editing) {
            body = `<div class="cl-goal-row edit">${[1, 2, 3, 4, 5].map(n => `
            <label class="cl-goal-edit">
                <span>Goal #${n}</span>
                <input type="text" data-goal="${n - 1}" maxlength="80" placeholder="Write goal #${n}..." value="${esc(values[n - 1] || '')}">
            </label>`).join('')}</div>`;
        } else {
            const items = saved.map(g => (g || '').trim()).filter(Boolean);
            body = items.length
                ? `<div class="cl-goal-row">${items.map(g => `<p class="cl-goal-quote">${esc(g)}</p>`).join('')}</div>`
                : '<p class="cl-goal-none">No goals set for this month yet. Use the ⋮ menu to add them.</p>';
        }

        $('clGoals').innerHTML = `
        <div class="cl-goals-head">
            <div>
                <h2>Goals</h2>
                <span>${esc(monthLabel)} · ${filled} of 5 set</span>
            </div>
            <div class="cl-goals-menu">
                <button type="button" class="cl-dots" data-goal-menu aria-label="Goal options" aria-haspopup="true" aria-expanded="${goalsMenuOpen}">${ICON_DOTS}</button>
                ${goalsMenuOpen ? '<div class="cl-goals-pop" role="menu"><button type="button" role="menuitem" data-goal-edit>Edit goals for this month</button></div>' : ''}
            </div>
        </div>
        ${body}
        ${editing ? `
        <div class="cl-goals-actions">
            <button type="button" class="cl-btn" data-goal-cancel>Cancel</button>
            <button type="button" class="cl-btn primary" data-goal-save>Save</button>
        </div>` : ''}`;
    }

    $('clGoals').addEventListener('click', (e) => {
        const mk = `${viewYear}-${pad(viewMonth + 1)}`;

        if (e.target.closest('[data-goal-menu]')) {
            goalsMenuOpen = !goalsMenuOpen;
            renderGoals();
        } else if (e.target.closest('[data-goal-edit]')) {
            goalsMenuOpen = false;
            if (goalsEditMonth !== mk) {
                const saved = loadGoals()[mk] || [];
                goalsDraft = [0, 1, 2, 3, 4].map(i => saved[i] || '');
                goalsEditMonth = mk;
            }
            renderGoals();
            const first = $('clGoals').querySelector('[data-goal]');
            if (first) first.focus();
        } else if (e.target.closest('[data-goal-cancel]')) {
            goalsEditMonth = null;
            goalsDraft = null;
            renderGoals();
        } else if (e.target.closest('[data-goal-save]')) {
            const list = [...$('clGoals').querySelectorAll('[data-goal]')].map(t => t.value.trim());
            const all = loadGoals();
            all[mk] = list;
            try { localStorage.setItem(GOALS_KEY, JSON.stringify(all)); }
            catch (err) { toast('Could not save. Browser storage is full.'); return; }
            goalsEditMonth = null;   // Save and Cancel disappear, the ⋮ stays
            goalsDraft = null;
            renderGoals();
            toast('Goals saved for this month.');
        }
    });

    // Close the ⋮ menu when clicking elsewhere
    document.addEventListener('click', (e) => {
        if (goalsMenuOpen && !e.target.closest('.cl-goals-menu')) { goalsMenuOpen = false; renderGoals(); }
    });

    const MAX_PILLS = 3;              // posts shown before "Show more"
    const expandedDays = new Set();   // days the client has opened

    const ICONS = {
        facebook: ['fa-facebook', '#1877f2'], instagram: ['fa-instagram', '#e4405f'], linkedin: ['fa-linkedin-in', '#0a66c2'],
        youtube: ['fa-youtube', '#ff0000'], tiktok: ['fa-tiktok', ''], threads: ['fa-threads', ''], twitter: ['fa-x-twitter', '']
    };

    function postCard(it) {
        const title = esc(it.title || 'Untitled content');
        const caption = !!(it.caption && it.caption.trim());
        const art = !!(it.artwork || it.videoUrl);
        const hasBudget = Number(it.budget) > 0;

        const icons = (it.channels || []).map(c => {
            const key = Object.keys(ICONS).find(k => c.toLowerCase().includes(k));
            return key
                ? `<i class="fa-brands ${ICONS[key][0]}" style="color:${ICONS[key][1]}" title="${esc(c)}"></i>`
                : `<b title="${esc(c)}">${esc(c.charAt(0).toUpperCase())}</b>`;
        }).join('');

        return `<div class="cl-post st-${reviewState(it)}" data-post="${esc(it.id)}" role="button" tabindex="0" title="${title}">
        <div class="cl-post-top">
            <span class="cl-post-title">${title}</span>
            <b class="cl-tag${caption ? '' : ' need'}">${caption ? 'C✓' : 'C'}</b>
            <b class="cl-tag${art ? '' : ' need'}">${art ? 'A✓' : 'A'}</b>
        </div>

        <div class="cl-post-meta">
            <span>${esc(fmtTime(it.time))}</span>

            ${hasBudget ? `
                <span class="cl-post-budget" title="This post has an allocated budget">A$</span>
            ` : ''}

            <span class="cl-post-icons">${icons}</span>

            ${caption ? `
                <button type="button" class="cl-post-copy"
                    data-copy-id="${esc(it.id)}"
                    aria-label="Copy caption"
                    title="Copy caption">
                    <i class="fa-regular fa-copy"></i>
                </button>
            ` : ''}
        </div>
    </div>`;
    }

    // Copy without opening the post
    $('clDays').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-copy-id]');
        if (!btn) return;
        e.stopPropagation();
        const item = loadItems().find(i => i.id === btn.dataset.copyId);
        if (item) navigator.clipboard.writeText(item.caption).then(() => toast('Caption copied.'), () => toast('Couldn’t copy the caption.'));
    });

    // Enter or Space opens a focused card
    $('clDays').addEventListener('keydown', (e) => {
        if (!e.target.matches('.cl-post') || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        openPost(e.target.dataset.post);
    });

    function renderCalendar() {
        renderApproval();
        renderGoals();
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
            const toggle = extra > 0
                ? `<button type="button" class="cl-more" data-day="${ds}" aria-expanded="${expanded}">${expanded ? 'Show less' : `Show ${extra} more`}</button>`
                : '';

            html += `<div class="${cls}"><span class="cl-num">${d.getDate()}</span><div class="cl-ev">${pills}${toggle}</div></div>`;
        }
        $('clDays').innerHTML = html;

        renderGlance();
        renderUpNext();
    }

    // Show more / Show less
    $('clDays').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-day]');
        if (!btn) return;
        const day = btn.dataset.day;
        if (expandedDays.has(day)) expandedDays.delete(day);
        else expandedDays.add(day);
        renderCalendar();
        $('clDays').querySelector(`[data-day="${day}"]`).focus();   // keep keyboard position
    });

    $('clPrev').addEventListener('click', () => { viewMonth--; if (viewMonth < 0) { viewMonth = 11; viewYear--; } renderCalendar(); });
    $('clNext').addEventListener('click', () => { viewMonth++; if (viewMonth > 11) { viewMonth = 0; viewYear++; } renderCalendar(); });
    $('clToday-btn').addEventListener('click', () => { viewYear = now.getFullYear(); viewMonth = now.getMonth(); renderCalendar(); });

    // ----- Top right of the calendar header: the month in numbers -----
    function renderGlance() {
        const head = document.querySelector('.cl-cal-head');
        if (!head) return;
        let box = $('clGlance');
        if (!box) {
            box = document.createElement('div');
            box.id = 'clGlance';
            box.className = 'cl-glance';
            head.appendChild(box);
        }
        const mk = `${viewYear}-${pad(viewMonth + 1)}`;
        const month = loadItems().filter(i => (i.date || '').startsWith(mk));
        const channels = new Set();
        month.forEach(i => (i.channels || []).forEach(c => channels.add(c)));
        const ready = month.filter(isReady).length;
        const pill = PILLS[monthStatus(mk)];

        box.innerHTML = `
            <div class="cl-g-stat"><b>${month.length}</b><span>${month.length === 1 ? 'post' : 'posts'}</span></div>
            <div class="cl-g-stat"><b>${channels.size}</b><span>${channels.size === 1 ? 'platform' : 'platforms'}</span></div>
            <div class="cl-g-stat"><b>${ready}<small>/${month.length}</small></b><span>ready</span></div>
            <span class="cl-d-pill ${pill[0]}">${pill[1]}</span>`;
    }

    // ----- Under the calendar: the next three posts, one click to open -----
    function renderUpNext() {
        const cal = document.querySelector('.cl-cal');
        if (!cal) return;
        let box = $('clUpNext');
        if (!box) {
            box = document.createElement('section');
            box.id = 'clUpNext';
            box.className = 'cl-upnext';
            box.setAttribute('aria-label', 'Up next');
            cal.insertAdjacentElement('afterend', box);
        }
        const todayStr = toDateStr(new Date());
        const next = loadItems()
            .filter(i => i.date >= todayStr)
            .sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`))
            .slice(0, 3);

        const away = (ds) => {
            const n = Math.round((dateOf(ds) - dateOf(todayStr)) / 86400000);
            return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`;
        };

        box.innerHTML = `<div class="cl-un-label"><b>Up next</b><span>${next.length ? 'Your next posts' : 'Nothing ahead'}</span></div>` +
            (next.length ? next.map(i => `
            <button type="button" class="cl-un-card st-${reviewState(i)}" data-post="${esc(i.id)}">
                ${i.artwork ? `<img class="cl-un-img" src="${esc(i.artwork)}" alt="">` : '<span class="cl-un-img empty"></span>'}
                <span class="cl-un-main">
                    <span class="cl-un-when">${esc(away(i.date))} · ${esc(prettyDate(i.date))}${i.time ? ' · ' + esc(fmtTime(i.time)) : ''}</span>
                    <span class="cl-un-title">${esc(i.title || 'Untitled content')}</span>
                    <span class="cl-un-sub">${esc((i.channels || []).join(' · ') || 'No channels')}</span>
                </span>
            </button>`).join('')
                : '<p class="cl-d-empty">No posts are planned from today onwards.</p>');
    }

    // ===== POST WINDOW (details + revision request) =====
    const modal = $('postModal');

    function openPost(id) {
        openId = id;
        modal.hidden = false;
        document.body.style.overflow = 'hidden';
        renderPost();
    }
    function closePost() {
        openId = null;
        modal.hidden = true;
        modal.innerHTML = '';
        document.body.style.overflow = '';
    }

    function renderPost() {
        const item = loadItems().find(i => i.id === openId);
        if (!item) { closePost(); return; }

        // keep anything half-typed when the window redraws
        const draft = ($('cmText') || {}).value || '';
        const addDraft = ($('cmAdd') || {}).value || '';

        const title = item.title || 'Untitled content';
        const channels = (item.channels || []).join(', ') || 'None';

        // Posted content can't be revised anymore, so the form is replaced by a short notice.
        const posted = isPosted(item);
        const postedNotice = `
                    <section class="cl-rev">
                        <div class="cl-rev-head">
                            <span class="cl-rev-ico">${ICON_CHECK}</span>
                            <div>
                                <h3>Already posted</h3>
                                <p>This post’s date (${esc(prettyDate(item.date))}) has passed, so revisions can no longer be requested.</p>
                            </div>
                        </div>
                    </section>`;

        // One open request per post. While it is open the client can add details or withdraw it.
        const open = openRevision(item);
        const myRevs = (item.comments || []).filter(c => c.kind === 'revision');
        const lastRev = myRevs[myRevs.length - 1];
        const revStatus = !lastRev ? ''
            : lastRev.resolvedAt
                ? `<p class="cl-rev-status done">✓ Marked as revised on ${esc(new Date(lastRev.resolvedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}. Have a look at the updated post.</p>`
                : lastRev.withdrawnAt ? '<p class="cl-rev-status off">Your last request was withdrawn.</p>' : '';

        const revSection = open ? `
                    <section class="cl-rev">
                        <div class="cl-rev-head">
                            <span class="cl-rev-ico">${ICON_PENCIL}</span>
                            <div>
                                <h3>Revision requested</h3>
                                <p>Your Account Manager has been notified. You can send a new request once this one is marked as revised.</p>
                            </div>
                        </div>
                        <div class="cl-rev-open">
                            <time>Sent ${esc(fmtWhen(open.at))}</time>
                            <p>“${esc(open.text)}”</p>
                            ${(open.additions || []).map(a => `<p class="cl-rev-more"><time>Added ${esc(fmtWhen(a.at))}</time>${esc(a.text)}</p>`).join('')}
                        </div>
                        <label for="cmAdd">Need to add something?</label>
                        <div class="cl-rev-box">
                            <textarea id="cmAdd" rows="3" maxlength="${MAX_REVISION}" placeholder="Add more details to your request..."></textarea>
                            <span class="cl-rev-count" id="cmAddCount">0 / ${MAX_REVISION}</span>
                        </div>
                        <div class="cl-rev-actions">
                            <button type="button" class="cl-btn ghost" data-withdraw>Withdraw request</button>
                            <button type="button" class="cl-btn primary" data-add>Add details</button>
                        </div>
                    </section>` : `
                    <section class="cl-rev">
                        <div class="cl-rev-head">
                            <span class="cl-rev-ico">${ICON_PENCIL}</span>
                            <div>
                                <h3>Request a Revision</h3>
                                <p>Instead of opening a discussion, you can request changes directly for this post. Your Project Manager will be notified right away.</p>
                            </div>
                        </div>
                        ${revStatus}
                        <label for="cmText">What would you like to change?</label>
                        <div class="cl-rev-box">
                            <textarea id="cmText" rows="4" maxlength="${MAX_REVISION}" placeholder="e.g. Please use a different image, or update the date to 15 Dec."></textarea>
                            <span class="cl-rev-count" id="cmCount">0 / ${MAX_REVISION}</span>
                        </div>
                        <p class="cl-rev-note"><span aria-hidden="true">ⓘ</span> Once submitted, your PM will review and update the content if needed.</p>
                        <div class="cl-rev-actions">
                            <button type="button" class="cl-btn" data-close>Cancel</button>
                            <button type="button" class="cl-btn primary" data-send>Submit Revision Request</button>
                        </div>
                    </section>`;

        const chips = (item.channels || []).map(c => `<span class="cl-chip">${esc(c)}</span>`).join('') || '<span class="cl-chip">None</span>';

        modal.innerHTML = `
        <div class="cl-sheet post" role="dialog" aria-modal="true" aria-labelledby="pmTitle">
            <div class="cl-stage">
                <div class="cl-art">${item.artwork
                ? `<img src="${esc(item.artwork)}" alt="Artwork for ${esc(title)}">`
                : '<div class="cl-art-empty">No artwork yet</div>'}</div>
            </div>
            <div class="cl-side">
                <div class="cl-sheet-head">
                    <div>
                        <span class="cl-eyebrow">${esc(longDate(item.date))}${item.time ? ' · ' + esc(fmtTime(item.time)) : ''}</span>
                        <h2 id="pmTitle">${esc(title)}</h2>
                    </div>
                    <button type="button" class="cl-x" data-close aria-label="Close">×</button>
                </div>
                <div class="cl-side-body">
                    <div class="cl-chips">${chips}</div>
                    <dl class="cl-meta">
                        <div><dt>Channels</dt><dd>${esc(channels)}</dd></div>
                        <div><dt>Category</dt><dd>${esc(item.category || '—')}</dd></div>
                        <div><dt>Goal</dt><dd>${esc(item.goal || '—')}</dd></div>
                    </dl>
                </div>
                <div class="cl-col-b">
                    ${revSection}
                </div>
            </div>
        </div>`;

        if ($('cmText')) { $('cmText').value = draft; $('cmCount').textContent = `${draft.length} / ${MAX_REVISION}`; }
        if ($('cmAdd')) { $('cmAdd').value = addDraft; $('cmAddCount').textContent = `${addDraft.length} / ${MAX_REVISION}`; }
    }

    modal.addEventListener('click', (e) => {
        if (e.target === modal || e.target.closest('[data-close]')) { closePost(); return; }

        const id = openId;
        if (!id) return;

        // posted content can't receive new revision requests or additions
        const current = loadItems().find(i => i.id === id);
        const locked = !!current && isPosted(current);

        if (e.target.closest('[data-copy]')) {
            const item = loadItems().find(i => i.id === id);
            if (item && navigator.clipboard) navigator.clipboard.writeText(item.caption).then(() => toast('Caption copied.'), () => toast('Couldn’t copy the caption.'));
        } else if (e.target.closest('[data-send]')) {
            if (locked) { toast('This post has already been posted, so it can’t be revised.'); refresh(); return; }
            const box = $('cmText');
            const text = box.value.trim();
            if (!text) { box.focus(); return; }
            let blocked = false;
            const item = mutate(id, it => {
                if (openRevision(it)) { blocked = true; return; }   // one open request per post
                (it.comments = it.comments || []).push(newEntry('revision', text));
            });
            if (!item) return;
            if (blocked) { toast('You already have an open request. Add your details to it instead.'); refresh(); return; }
            tell('Revision requested', `${me.name} requested changes on ${labelOf(item)}: “${snippet(text)}”`, null, item);
            box.value = '';
            toast('Revision request sent. Your Account Manager has been notified.');
        } else if (e.target.closest('[data-add]')) {
            if (locked) { toast('This post has already been posted, so it can’t be revised.'); refresh(); return; }
            const box = $('cmAdd');
            const text = box.value.trim();
            if (!text) { box.focus(); return; }
            let added = false;
            const item = mutate(id, it => {
                const open = openRevision(it);
                if (open) { (open.additions = open.additions || []).push({ text, at: new Date().toISOString() }); added = true; }
            });
            if (!item) return;
            if (!added) { toast('That request was already marked as revised.'); refresh(); return; }
            tell('Revision updated', `${me.name} added details to the revision request on ${labelOf(item)}: “${snippet(text)}”`, null, item);
            box.value = '';
            toast('Details added. Your Account Manager has been notified.');
        } else if (e.target.closest('[data-withdraw]')) {
            if (!confirm('Withdraw this revision request?')) return;
            let withdrawn = false;
            const item = mutate(id, it => {
                const open = openRevision(it);
                if (open) { open.withdrawnAt = new Date().toISOString(); withdrawn = true; }
            });
            if (!item) return;
            if (!withdrawn) { toast('That request was already marked as revised.'); refresh(); return; }
            tell('Revision withdrawn', `${me.name} withdrew the revision request on ${labelOf(item)}.`, null, item);
            toast('Request withdrawn.');
        } else {
            return;
        }
        refresh();
    });

    // Live character counter
    modal.addEventListener('input', (e) => {
        if (e.target.id === 'cmText') $('cmCount').textContent = `${e.target.value.length} / ${MAX_REVISION}`;
        if (e.target.id === 'cmAdd') $('cmAddCount').textContent = `${e.target.value.length} / ${MAX_REVISION}`;
    });

    // Ctrl/Cmd + Enter submits the revision request
    modal.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && (e.target.id === 'cmText' || e.target.id === 'cmAdd')) {
            e.preventDefault();
            const btn = modal.querySelector(e.target.id === 'cmAdd' ? '[data-add]' : '[data-send]');
            if (btn) btn.click();
        }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openId) closePost(); });

    // Any post button (a row on the overview, a pill on the calendar, an "Up next" card) opens its window
    document.addEventListener('click', (e) => {
        const trigger = e.target.closest('[data-post]');
        if (trigger && !modal.contains(trigger)) openPost(trigger.dataset.post);
    });

    // "View calendar" buttons on the overview
    document.addEventListener('click', (e) => {
        const go = e.target.closest('[data-go]');
        if (go) setTab(go.dataset.go, true);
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

    // Update live when the Account Manager changes something in another tab
    window.addEventListener('storage', (e) => {
        if (e.key === Auth.KEY) renderClientLogo();
        if (e.key === STORAGE_KEY || e.key === SETTINGS_KEY || e.key === APPROVAL_KEY || e.key === GOALS_KEY) refresh();
    });

    // Opened from a notification (?post=ID, already removed from the address bar above),
    // or straight to the calendar (#calendar)
    const target = loadItems().find(i => i.id === postFromLink);
    if (target) { viewYear = dateOf(target.date).getFullYear(); viewMonth = dateOf(target.date).getMonth(); }
    setTab(window.location.hash === '#calendar' ? 'calendar' : 'overview', false);
    if (target) openPost(target.id);
});