document.addEventListener('DOMContentLoaded', () => {
    const $ = (id) => document.getElementById(id);

    // ===== WHO IS HERE, AND WHOSE CALENDAR IS THIS =====
    const LOGIN_URL = '../login/login.html';
    const DASHBOARD_URL = '../Dashboard/dashboard.html';
    const ROLE_LABEL = { pm: 'Project manager', exec: 'Executive', client: 'Client' };

    if (typeof Auth === 'undefined') {
        document.body.innerHTML = '<p style="padding:24px;font-family:sans-serif">auth.js is not loaded. Add ../accounts.js and ../auth.js to calendar.html.</p>';
        return;
    }
    // Clients have their own page (Client/client.html). This page is for project managers and executives.
    const me = Auth.requireRole(['pm', 'exec'], LOGIN_URL);
    if (!me) return;

    // PMs and executives choose a client's calendar with ?client=ID.
    const params = new URLSearchParams(window.location.search);
    const clientId = Number(params.get('client'));
    const client = Auth.load().clients.find(c => c.id === clientId);
    // PMs can only open their own clients' calendars.
    if (!client || (me.role === 'pm' && client.pmId !== me.id)) {
        window.location.replace(DASHBOARD_URL);
        return;
    }

    const canEdit = me.role === 'pm' || me.role === 'exec';
    const canApprove = false;   // approving is done by the client, on their own page
    const myKey = `${me.role}:${me.id}`;

    // ===== CONSTANTS =====
    // Each client has their own saved calendar.
    const STORAGE_KEY = 'onepoint-content-items:' + clientId;
    const SETTINGS_KEY = 'onepoint-content-settings:' + clientId;
    const APPROVAL_KEY = 'onepoint-content-approvals:' + clientId;

    const DEFAULT_CHANNELS = [
        'Facebook', 'Instagram', 'LinkedIn', 'Threads', 'TikTok', 'YouTube',
        'X (Twitter)'
    ];
    const CATEGORIES = ['Campaign', 'Promotion', 'Educational', 'Behind the scenes', 'Announcement', 'Engagement'];
    const DEFAULT_GOALS = ['Website visits', 'Enquiries', 'Grow audience', 'More engagement'];

    // ===== ELEMENTS =====
    const calendarDays = $('calendarDays');
    const calendarView = $('calendarView');
    const listView = $('listView');
    const monthYear = $('monthYear');

    const modal = $('contentModal');
    const form = $('contentForm');
    const fTitle = $('fTitle');
    const fDate = $('fDate');
    const fTime = $('fTime');
    const fCategory = $('fCategory');
    const fGoal = $('fGoal');
    const fCaption = $('fCaption');
    const fBudget = $('fBudget');
    const fVideo = $('fVideo');
    const fBudgetCur = $('fBudgetCur');
    const fArtwork = $('fArtwork');
    const channelList = $('channelList');
    const channelCount = $('channelCount');

    const artImg = $('artImg');
    const artEmpty = $('artEmpty');
    const uploadLabel = $('uploadLabel');
    const removeArtBtn = $('removeArtBtn');

    const filterSearch = $('filterSearch');
    const filterReadiness = $('filterReadiness');
    const filterChannel = $('filterChannel');
    const filterCategory = $('filterCategory');

    // ===== STATE =====
    const today = new Date();
    const monthParam = (params.get('month') || '').match(/^(\d{4})-(\d{2})$/);
    let viewYear = monthParam ? Number(monthParam[1]) : today.getFullYear();
    let viewMonth = monthParam ? Number(monthParam[2]) - 1 : today.getMonth();
    let view = 'calendar';
    let editingId = null;
    let draftArtwork = null;
    let draftChannels = new Set();
    let draggedId = null;
    const expandedDays = new Set();

    let items = load(STORAGE_KEY, []);
    let settings = load(SETTINGS_KEY, { theme: {}, tagline: {}, customChannels: [] });
    if (!Array.isArray(settings.customChannels)) settings.customChannels = [];
    settings.theme = settings.theme || {};
    settings.tagline = settings.tagline || {};
    settings.budget = settings.budget || {};
    settings.notes = settings.notes || {};
    settings.approval = settings.approval || {};
    settings.open = settings.open || {};
    settings.currency = settings.currency || 'AUD';

    function goals() {
        return Array.isArray(settings.goals) && settings.goals.length ? settings.goals : DEFAULT_GOALS;
    }

    // ===== STORAGE =====
    function load(key, fallback) {
        try { return JSON.parse(localStorage.getItem(key)) || fallback; }
        catch (e) { return fallback; }
    }

    function persist() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
            return true;
        } catch (e) {
            alert('Could not save. Browser storage is full, so try removing some artwork.');
            return false;
        }
    }

    // ===== HELPERS =====
    function pad(n) { return String(n).padStart(2, '0'); }
    function toDateStr(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
    function monthKey() { return `${viewYear}-${pad(viewMonth + 1)}`; }
    function monthLabel() {
        return new Date(viewYear, viewMonth, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    }
    function prettyDate(dateStr) {
        return new Date(`${dateStr}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }
    function allChannels() {
        const used = items.flatMap(i => i.channels || []);
        return [...new Set([...DEFAULT_CHANNELS, ...settings.customChannels, ...used])];
    }
    function status(item) {
        const hasCaption = !!(item.caption && item.caption.trim());
        const hasArt = !!(item.artwork || item.videoUrl);
        return { hasCaption, hasArt, ready: hasCaption && hasArt };
    }

    // ===== CLIENT REVIEW STATUS =====
    function loadApprovals() { return load(APPROVAL_KEY, {}); }

    function reviewState(item) {
        if (!status(item).ready) return 'working';
        const a = loadApprovals()[item.date.slice(0, 7)];
        if (a && a.status === 'approved') return item.date >= toDateStr(new Date()) ? 'scheduled' : 'done';
        if (a && a.status === 'submitted') return 'awaiting';
        return 'working';
    }

    const STATE_LABEL = {
        working: 'Being worked on',
        awaiting: 'Awaiting calendar approval',
        scheduled: 'Scheduled',
        done: 'Done'
    };

    function formatTime(t) {
        if (!t) return '';
        const [h, m] = t.split(':').map(Number);
        return `${((h + 11) % 12) + 1}:${pad(m)} ${h >= 12 ? 'PM' : 'AM'}`;
    }

    function refreshIcons() {
        if (window.lucide) window.lucide.createIcons();
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    // ===== CHANNEL ICONS + COPY CAPTION =====
    const S = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';

    const CHANNEL_ICONS = {
        facebook: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>',
        instagram: S + '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/></svg>',
        linkedin: S + '<path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z"/><rect width="4" height="12" x="2" y="9"/><circle cx="4" cy="4" r="2"/></svg>',
        youtube: S + '<path d="M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17"/><path d="m10 15 5-3-5-3z"/></svg>',
        tiktok: S + '<path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5"/></svg>',
        threads: S + '<path d="M12 21c-5 0-8-3-8-9s3-9 8-9 7.5 3 7.8 6.5"/><path d="M17.5 12.5c-.4-2.6-2.2-4-5.2-4-3 0-5 1.9-5 5.5s2 5.5 5 5.5c2.6 0 4.2-1.2 4.2-3 0-2.2-2.3-2.8-4.2-2.8"/></svg>',
        x: S + '<path d="M4 4l11.7 16H20L8.3 4z"/><path d="M4 20l6.8-6.8M13.2 10.8L20 4"/></svg>'
    };

    const CHANNEL_KEYS = { 'x (twitter)': 'x', 'twitter': 'x' };

    const CHANNEL_COLORS = {
        facebook: '#1877F2',
        instagram: '#E4405F',
        linkedin: '#0A66C2',
        youtube: '#FF0000',
        tiktok: '#111',
        threads: '#111',
        x: '#111'
    };

    const COPY_SVG = S + '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
    const CHECK_SVG = S + '<path d="M20 6 9 17l-5-5"/></svg>';

    (function addCardExtrasStyles() {
        const s = document.createElement('style');
        s.textContent = `
.card-ch-icons{display:inline-flex;align-items:center;gap:5px;margin-left:6px;vertical-align:middle}
.ch-icon{display:inline-grid;place-items:center;width:14px;height:14px}
.ch-icon svg{width:14px;height:14px}
.ch-icon.letter{border-radius:50%;background:#e5e5e5;color:#444;font:700 8px/1 sans-serif}
.ch-more{font-size:10px;color:#777}
.content-card{position:relative}
.content-card .card-title{display:block;padding-right:62px}
.card-status{position:absolute;top:6px;right:8px;display:flex;align-items:center;gap:4px}
.card-copy{position:relative;display:inline-grid;place-items:center;flex-shrink:0;width:22px;height:22px;padding:0;border:0;border-radius:4px;background:transparent;color:#666;cursor:pointer}
.card-copy svg{width:13px;height:13px}
.card-copy:hover{background:#eee;color:#111}
.card-copy.copied{color:#1a8f3c}
.card-copy::after{content:attr(data-tip);position:absolute;right:100%;top:50%;transform:translateY(-50%);margin-right:6px;padding:3px 7px;border-radius:4px;background:#222;color:#fff;font:500 11px/1.2 sans-serif;white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .12s;z-index:5}
.card-copy:hover::after,.card-copy:focus-visible::after,.card-copy.copied::after{opacity:1}
.card-copy.copied::after{background:#1a8f3c}`;
        document.head.appendChild(s);
    })();

    function channelIcon(name) {
        const lower = String(name).toLowerCase();
        const key = CHANNEL_KEYS[lower] || lower;
        const span = el('span', 'ch-icon');

        span.title = name;
        span.setAttribute('aria-label', name);

        if (CHANNEL_ICONS[key]) {
            span.innerHTML = CHANNEL_ICONS[key];
            span.style.color = CHANNEL_COLORS[key];
        } else {
            // Custom channels get a small letter badge.
            span.classList.add('letter');
            span.textContent = name.trim().charAt(0).toUpperCase();
        }

        return span;
    }

    async function copyText(text) {
        try {
            await navigator.clipboard.writeText(text);
        } catch (e) {
            const t = document.createElement('textarea');
            t.value = text;
            t.style.cssText = 'position:fixed;opacity:0';
            document.body.appendChild(t);
            t.select();
            document.execCommand('copy');
            t.remove();
        }
    }

    // ===== CHAT INDICATOR =====
    const SEEN_KEY = 'onepoint-chat-seen:' + clientId + ':' + myKey;

    (function addChatIndicatorStyles() {
        const s = document.createElement('style');
        s.textContent = `
.chat-ind{position:relative;display:inline-grid;place-items:center;width:20px;height:20px;color:#d4202c}
.chat-ind svg{width:16px;height:16px}
.chat-ind::after{content:"";position:absolute;top:0;right:-1px;width:8px;height:8px;border-radius:50%;background:#d4202c;border:1.5px solid #fff}`;
        document.head.appendChild(s);
    })();

    function unreadCount(item) {
        let seen = {};
        try { seen = JSON.parse(localStorage.getItem(SEEN_KEY)) || {}; } catch (e) { }
        const last = seen[item.id] || '';
        return (item.comments || []).filter(c => c.byKey !== myKey && c.at > last).length;
    }

    function chatIndicator(item) {
        const n = unreadCount(item);
        if (!n) return null;
        const span = el('span', 'chat-ind');
        span.title = n === 1 ? '1 new message' : `${n} new messages`;
        span.setAttribute('aria-label', span.title);
        span.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>';
        return span;
    }

    // ===== POST BUDGET + VIDEO LINK =====
    function cleanVideoUrl(raw) {
        let u = String(raw || '').trim();
        if (!u) return '';
        if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
        try {
            const x = new URL(u);
            return /^https?:$/.test(x.protocol) && x.hostname.includes('.') ? x.href : null;
        } catch (e) { return null; }
    }

    function parseBudget(raw) {
        const n = parseFloat(String(raw || '').replace(/,/g, ''));
        return isFinite(n) && n > 0 ? n : 0;
    }

    function syncBudgetCurrency() {
        fBudgetCur.textContent = settings.currency;
    }

    fVideo.addEventListener('input', () => fVideo.classList.remove('invalid'));
    fBudget.addEventListener('focus', (e) => e.target.select());
    fBudget.addEventListener('blur', () => {
        const n = parseBudget(fBudget.value);
        fBudget.value = n ? money(n) : '';
    });

    // ===== NOTIFICATIONS =====
    function tell(roles, title, message, dedupe, month, postId) {
        Auth.notify({
            to: Auth.audience(clientId, roles, me),
            clientId, month, postId, title, message, dedupe
        });
    }

    function announce(kind, item) {
        if (me.role !== 'exec') return;
        const verb = { added: 'added', updated: 'updated', moved: 'rescheduled', removed: 'removed' }[kind];
        const label = `“${item.title}” (${prettyDate(item.date)})`;
        tell(['pm'], `Content ${verb} by an executive`, `${me.name} ${verb} ${label}.`, `exec:${item.id}`, item.date.slice(0, 7), item.id);
    }

    // ===== PAGE CHROME: HEADING AND ACCOUNT MENU =====
    const eyebrow = document.querySelector('.cal-header .eyebrow');
    if (eyebrow) eyebrow.textContent = `CONTENT PLANNER · ${client.name.toUpperCase()}`;

    $('calInitials').textContent = me.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
    $('calName').textContent = me.name;
    $('calRole').textContent = ROLE_LABEL[me.role] || '';
    $('calSignOut').addEventListener('click', () => Auth.signOut(LOGIN_URL));
    $('calPassword').addEventListener('click', () => {
        $('calAccount').open = false;
        openPasswordModal();
    });

    document.addEventListener('click', (e) => {
        const menu = $('calAccount');
        if (menu.open && !menu.contains(e.target)) menu.open = false;
    });

    function openPasswordModal() {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay show';
        overlay.innerHTML = `
            <div class="modal" role="dialog" aria-modal="true" aria-labelledby="pwTitle" style="max-width:440px">
                <div class="modal-head">
                    <div><span class="eyebrow">ACCOUNT</span><h2 id="pwTitle">Change password</h2></div>
                    <button class="close-btn" type="button" data-x aria-label="Close"><i data-lucide="x"></i></button>
                </div>
                <form id="pwForm" novalidate>
                    <div style="padding:22px 28px 8px">
                        <div class="field"><label for="pwNew">New password</label><input id="pwNew" type="password" autocomplete="new-password"></div>
                        <div class="field"><label for="pwConfirm">Confirm new password</label><input id="pwConfirm" type="password" autocomplete="new-password"></div>
                        <p class="form-error" id="pwErr" role="alert"></p>
                    </div>
                    <div class="modal-foot">
                        <div class="spacer"></div>
                        <button type="button" class="btn-outline" data-x>Cancel</button>
                        <button type="submit" class="btn-primary">Save password</button>
                    </div>
                </form>
            </div>`;

        document.body.appendChild(overlay);
        refreshIcons();

        const close = () => {
            overlay.remove();
            document.removeEventListener('keydown', onKey);
        };

        const onKey = (e) => {
            if (e.key === 'Escape') close();
        };

        document.addEventListener('keydown', onKey);
        overlay.addEventListener('mousedown', (e) => {
            if (e.target === overlay) close();
        });

        overlay.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', close));
        overlay.querySelector('#pwNew').focus();

        overlay.querySelector('#pwForm').addEventListener('submit', (e) => {
            e.preventDefault();

            const a = overlay.querySelector('#pwNew').value;
            const b = overlay.querySelector('#pwConfirm').value;
            const err = overlay.querySelector('#pwErr');

            if (a.length < 8) {
                err.textContent = 'Use at least 8 characters.';
                return;
            }

            if (a !== b) {
                err.textContent = 'The passwords don’t match.';
                return;
            }

            if (!Auth.changePassword(a)) {
                err.textContent = 'Couldn’t update the password. Please sign in again.';
                return;
            }

            close();
            alert('Password updated.');
        });
    }

    // ===== FILTERS =====
    function matches(item) {
        const q = filterSearch.value.trim().toLowerCase();

        if (q) {
            const hay = `${item.title} ${item.caption} ${(item.channels || []).join(' ')}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }

        const s = status(item);
        const r = filterReadiness.value;

        if (r === 'ready' && !s.ready) return false;
        if (r === 'caption' && s.hasCaption) return false;
        if (r === 'artwork' && s.hasArt) return false;
        if (filterChannel.value && !(item.channels || []).includes(filterChannel.value)) return false;
        if (filterCategory.value && item.category !== filterCategory.value) return false;

        return true;
    }

    function fillFilters() {
        const keepChannel = filterChannel.value;
        filterChannel.innerHTML = '<option value="">All channels</option>';

        allChannels().forEach(c => filterChannel.add(new Option(c, c)));
        filterChannel.value = keepChannel;

        if (filterCategory.options.length <= 1) {
            CATEGORIES.forEach(c => filterCategory.add(new Option(c, c)));
        }
    }

    // ===== STATS =====
    function renderStats() {
        const month = items.filter(i => i.date.startsWith(monthKey()));

        $('statPosts').textContent = month.length;
        $('statReady').textContent = month.filter(i => status(i).ready).length;
        $('statCaptions').textContent = month.filter(i => !status(i).hasCaption).length;
        $('statArtworks').textContent = month.filter(i => !status(i).hasArt).length;
    }

    // ===== CONTENT CARD =====
    function buildCard(item, compact = false) {
        const s = status(item);
        const card = el('div', 'content-card' + (compact ? ' compact' : ''));

        card.setAttribute('role', 'button');
        card.tabIndex = 0;
        card.draggable = canEdit;
        card.dataset.id = item.id;
        card.title = canEdit
            ? `${item.title || 'Untitled'}: click to edit, drag to move`
            : `${item.title || 'Untitled'}: click to view`;

        card.appendChild(el('span', 'card-title', item.title || 'Untitled content'));

        const meta = el('div', 'card-meta');
        const left = el('div');
        left.style.minWidth = '0';
        left.appendChild(el('span', 'card-time', formatTime(item.time)));

        // Channel icons (up to 4, then +N). Hover shows the channel name.
        const ch = item.channels || [];
        if (ch.length) {
            const wrap = el('span', 'card-ch-icons');
            ch.slice(0, 4).forEach(name => wrap.appendChild(channelIcon(name)));
            if (ch.length > 4) wrap.appendChild(el('span', 'ch-more', `+${ch.length - 4}`));
            left.appendChild(wrap);
        }

        // Caption / artwork status sits at the top right of the card.
        const chips = el('div', 'chips card-status');
        chips.appendChild(el('b', 'chip ' + (s.hasCaption ? 'ok' : 'need'), s.hasCaption ? 'C✓' : 'C'));
        chips.appendChild(el('b', 'chip ' + (s.hasArt ? 'ok' : 'need'), s.hasArt ? 'A✓' : 'A'));

        const ind = chatIndicator(item);
        if (ind) chips.prepend(ind);

        meta.appendChild(left);

        // Copy caption without opening the post.
        if (s.hasCaption) {
            const copyBtn = el('button', 'card-copy');
            copyBtn.type = 'button';
            copyBtn.dataset.tip = 'Copy caption';
            copyBtn.setAttribute('aria-label', 'Copy caption');
            copyBtn.innerHTML = COPY_SVG;

            let resetTimer = null;

            copyBtn.addEventListener('click', async (e) => {
                e.stopPropagation();   // don't open the post
                await copyText(item.caption);

                copyBtn.innerHTML = CHECK_SVG;
                copyBtn.dataset.tip = 'Copied';
                copyBtn.classList.add('copied');

                clearTimeout(resetTimer);
                resetTimer = setTimeout(() => {
                    copyBtn.innerHTML = COPY_SVG;
                    copyBtn.dataset.tip = 'Copy caption';
                    copyBtn.classList.remove('copied');
                }, 1400);
            });

            copyBtn.addEventListener('keydown', (e) => e.stopPropagation());
            (compact ? chips : meta).appendChild(copyBtn);
        }

        card.append(chips, meta);

        card.addEventListener('click', () => openModal(null, item));
        card.addEventListener('keydown', (e) => {
            if (e.target !== card) return;
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openModal(null, item);
            }
        });

        if (canEdit) {
            card.addEventListener('dragstart', (e) => {
                draggedId = item.id;
                card.classList.add('dragging');
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', item.id);
            });

            card.addEventListener('dragend', () => {
                draggedId = null;
                card.classList.remove('dragging');
                document.querySelectorAll('.drop-target').forEach(c => c.classList.remove('drop-target'));
            });
        }

        return card;
    }

    // ===== CALENDAR =====
    function renderCalendar() {
        calendarDays.innerHTML = '';

        const firstDay = new Date(viewYear, viewMonth, 1).getDay();
        const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
        const totalCells = Math.ceil((firstDay + daysInMonth) / 7) * 7;
        const todayStr = toDateStr(today);
        const visible = items.filter(matches);

        monthYear.textContent = monthLabel();

        for (let i = 0; i < totalCells; i++) {
            const date = new Date(viewYear, viewMonth, i - firstDay + 1);
            const dateStr = toDateStr(date);
            const inMonth = date.getMonth() === viewMonth;
            const dow = date.getDay();

            const cell = el('div', 'day-cell');

            if (!inMonth) cell.classList.add('muted');
            else if (dow === 0 || dow === 6) cell.classList.add('weekend');

            if (dateStr === todayStr) cell.classList.add('today');

            cell.dataset.date = dateStr;

            const top = el('div', 'day-top');
            top.appendChild(el('span', 'day-num', date.getDate()));

            if (canEdit) {
                const addBtn = el('button', 'add-day');
                addBtn.type = 'button';
                addBtn.setAttribute('aria-label', `Add content on ${dateStr}`);
                addBtn.innerHTML = '<i data-lucide="plus"></i>';
                addBtn.addEventListener('click', () => openModal(dateStr));
                top.appendChild(addBtn);
            }

            const events = el('div', 'day-events');

            const dayItems = visible
                .filter(it => it.date === dateStr)
                .sort((a, b) => (a.time || '').localeCompare(b.time || ''));

            const MAX_SHOWN = 3;
            const multi = dayItems.length > 1;
            const collapsed = dayItems.length > MAX_SHOWN && !expandedDays.has(dateStr);
            const shown = collapsed ? dayItems.slice(0, MAX_SHOWN - 1) : dayItems;

            shown.forEach(it => events.appendChild(buildCard(it, multi)));

            if (collapsed) {
                const more = el('button', 'more-btn', `+${dayItems.length - shown.length} more`);
                more.type = 'button';

                more.addEventListener('click', (e) => {
                    e.stopPropagation();
                    expandedDays.add(dateStr);
                    renderCalendar();
                });

                events.appendChild(more);
            } else if (dayItems.length > MAX_SHOWN) {
                const less = el('button', 'more-btn', 'Show less');
                less.type = 'button';

                less.addEventListener('click', (e) => {
                    e.stopPropagation();
                    expandedDays.delete(dateStr);
                    renderCalendar();
                });

                events.appendChild(less);
            }

            cell.append(top, events);

            // Drop target: only people who can edit can move content.
            if (canEdit) {
                cell.addEventListener('dragover', (e) => {
                    if (!draggedId) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    cell.classList.add('drop-target');
                });

                cell.addEventListener('dragleave', (e) => {
                    if (!cell.contains(e.relatedTarget)) {
                        cell.classList.remove('drop-target');
                    }
                });

                cell.addEventListener('drop', (e) => {
                    e.preventDefault();
                    cell.classList.remove('drop-target');

                    const id = draggedId || e.dataTransfer.getData('text/plain');
                    const item = items.find(x => x.id === id);

                    if (item && item.date !== dateStr) {
                        item.date = dateStr;

                        if (persist()) {
                            announce('moved', item);
                            renderAll();
                        }
                    }
                });
            }

            calendarDays.appendChild(cell);
        }

        refreshIcons();
    }

    // ===== LIST VIEW =====
    function renderList() {
        listView.innerHTML = '';

        const rows = items
            .filter(i => i.date.startsWith(monthKey()) && matches(i))
            .sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`));

        if (!rows.length) {
            const empty = el('div', 'list-empty');
            empty.append(el('strong', '', 'No content this month'));
            empty.append('Use “Add content” to plan your first post.');
            listView.appendChild(empty);
            return;
        }

        rows.forEach(item => {
            const s = status(item);
            const row = el('button', 'list-row');
            row.type = 'button';

            const d = new Date(`${item.date}T00:00:00`);
            const date = el('div', 'list-date',
                d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));

            date.appendChild(el('small', '', formatTime(item.time)));

            const title = el('div', 'list-title', item.title || 'Untitled content');
            const sub = el('div', 'list-sub',
                `${(item.channels || []).join(', ') || 'No channels'} · ${item.category}`);

            const chips = el('div', 'chips');
            chips.appendChild(el('b', 'chip ' + (s.hasCaption ? 'ok' : 'need'), s.hasCaption ? 'C✓' : 'C'));
            chips.appendChild(el('b', 'chip ' + (s.hasArt ? 'ok' : 'need'), s.hasArt ? 'A✓' : 'A'));

            const ind = chatIndicator(item);
            if (ind) chips.prepend(ind);

            row.append(date, title, sub, chips);
            row.addEventListener('click', () => openModal(null, item));

            listView.appendChild(row);
        });
    }

    // ===== RENDER ALL =====
    function renderAll() {
        renderStats();

        $('themeMonth').textContent = monthLabel();
        $('campaignTheme').value = settings.theme[monthKey()] || '';
        $('tagline').value = settings.tagline[monthKey()] || '';

        calendarView.classList.toggle('hidden', view !== 'calendar');
        listView.classList.toggle('hidden', view !== 'list');

        if (view === 'calendar') renderCalendar();
        else renderList();

        fillFilters();
        renderOverview();
        renderFeedback();

        if (window.ReviewBar) {
            ReviewBar.render($('reviewBar'), {
                clientId,
                month: monthKey(),
                items,
                me,
                onChange: renderAll
            });
        }

        refreshIcons();
    }

    // ===== NAVIGATION =====
    $('prevMonth').addEventListener('click', () => {
        viewMonth--;

        if (viewMonth < 0) {
            viewMonth = 11;
            viewYear--;
        }

        renderAll();
    });

    $('nextMonth').addEventListener('click', () => {
        viewMonth++;

        if (viewMonth > 11) {
            viewMonth = 0;
            viewYear++;
        }

        renderAll();
    });

    $('todayBtn').addEventListener('click', () => {
        viewYear = today.getFullYear();
        viewMonth = today.getMonth();
        renderAll();
    });

    // ===== MONTH PICKER =====
    // Click the month title to open a small popup, choose a year and a month, and jump straight to it.
    const monthPicker = $('monthPicker');
    const monthBtn = $('monthYearBtn');
    const monthPop = $('monthPop');
    let pickerYear = viewYear;

    // A small dot marks months that already have content
    function monthHasContent(year, m) {
        const prefix = `${year}-${pad(m + 1)}`;
        return items.some(i => (i.date || '').startsWith(prefix));
    }

    function renderMonthPicker() {
        monthPop.innerHTML = '';

        // year row: ‹  2026  ›
        const head = el('div', 'mp-head');

        const prevYear = el('button', 'mp-nav');
        prevYear.type = 'button';
        prevYear.setAttribute('aria-label', 'Previous year');
        prevYear.innerHTML = '<i data-lucide="chevron-left"></i>';
        prevYear.addEventListener('click', () => {
            pickerYear--;
            renderMonthPicker();
        });

        const nextYear = el('button', 'mp-nav');
        nextYear.type = 'button';
        nextYear.setAttribute('aria-label', 'Next year');
        nextYear.innerHTML = '<i data-lucide="chevron-right"></i>';
        nextYear.addEventListener('click', () => {
            pickerYear++;
            renderMonthPicker();
        });

        head.append(prevYear, el('span', 'mp-year', String(pickerYear)), nextYear);
        monthPop.appendChild(head);

        // 12 months
        const grid = el('div', 'mp-grid');

        for (let m = 0; m < 12; m++) {
            const name = new Date(2000, m, 1).toLocaleDateString('en-US', { month: 'short' });
            const full = new Date(pickerYear, m, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

            const isSelected = pickerYear === viewYear && m === viewMonth;
            const isCurrent = pickerYear === today.getFullYear() && m === today.getMonth();

            const btn = el('button',
                'mp-month' +
                (isSelected ? ' selected' : '') +
                (isCurrent ? ' current' : '') +
                (monthHasContent(pickerYear, m) ? ' has' : ''),
                name
            );

            btn.type = 'button';
            btn.setAttribute('aria-label', full);
            if (isSelected) btn.setAttribute('aria-current', 'true');

            btn.addEventListener('click', () => {
                viewYear = pickerYear;
                viewMonth = m;
                closeMonthPicker(true);
                renderAll();
            });

            grid.appendChild(btn);
        }

        monthPop.appendChild(grid);
        refreshIcons();
    }

    function openMonthPicker() {
        pickerYear = viewYear;
        renderMonthPicker();

        monthPop.classList.remove('hidden');
        monthBtn.setAttribute('aria-expanded', 'true');

        // focus the month being viewed so the keyboard works right away
        const selected = monthPop.querySelector('.mp-month.selected') || monthPop.querySelector('.mp-month');
        if (selected) selected.focus();
    }

    function closeMonthPicker(returnFocus) {
        if (monthPop.classList.contains('hidden')) return;

        monthPop.classList.add('hidden');
        monthBtn.setAttribute('aria-expanded', 'false');

        if (returnFocus) monthBtn.focus();
    }

    monthBtn.addEventListener('click', () => {
        if (monthPop.classList.contains('hidden')) openMonthPicker();
        else closeMonthPicker(false);
    });

    // click anywhere else closes it
    document.addEventListener('pointerdown', (e) => {
        if (!monthPop.classList.contains('hidden') && !monthPicker.contains(e.target)) {
            closeMonthPicker(false);
        }
    });

    // Escape closes it and puts focus back on the title
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !monthPop.classList.contains('hidden')) {
            closeMonthPicker(true);
        }
    });

    document.querySelectorAll('.view-toggle button').forEach(btn => {
        btn.addEventListener('click', () => {
            view = btn.dataset.view;

            document.querySelectorAll('.view-toggle button')
                .forEach(b => b.classList.toggle('active', b === btn));

            renderAll();
        });
    });

    [filterSearch, filterReadiness, filterChannel, filterCategory].forEach(f => {
        f.addEventListener('input', renderAll);
    });

    $('campaignTheme').addEventListener('input', (e) => {
        if (!canEdit) return;
        settings.theme[monthKey()] = e.target.value;
        persist();
    });

    $('tagline').addEventListener('input', (e) => {
        if (!canEdit) return;
        settings.tagline[monthKey()] = e.target.value;
        persist();
    });

    // ===== MODAL =====
    CATEGORIES.forEach(c => fCategory.add(new Option(c, c)));

    function fillGoalSelect(selected) {
        fGoal.innerHTML = '';

        const list = [...goals()];
        if (selected && !list.includes(selected)) list.push(selected);

        list.forEach(g => fGoal.add(new Option(g, g)));
        fGoal.value = selected && list.includes(selected) ? selected : list[0];
    }

    let addingChannel = false;

    function renderChannelPicker() {
        channelList.innerHTML = '';

        // One toggle chip per channel.
        allChannels().forEach(name => {
            const chip = el('button',
                'channel-chip' + (draftChannels.has(name) ? ' on' : ''),
                name
            );

            chip.type = 'button';
            chip.setAttribute('aria-pressed', String(draftChannels.has(name)));

            chip.addEventListener('click', () => {
                if (draftChannels.has(name)) {
                    draftChannels.delete(name);
                } else {
                    draftChannels.add(name);
                }

                chip.classList.toggle('on', draftChannels.has(name));
                chip.setAttribute('aria-pressed', String(draftChannels.has(name)));
                updateChannelCount();
            });

            channelList.appendChild(chip);
        });

        // The last item is either the add-channel chip or the inline box.
        if (addingChannel) {
            const wrap = el('span', 'channel-add-inline');

            const input = document.createElement('input');
            input.type = 'text';
            input.placeholder = 'Channel name';
            input.maxLength = 30;
            input.setAttribute('aria-label', 'New channel name');

            const add = el('button', 'channel-chip on', 'Add');
            add.type = 'button';

            const cancel = el('button', 'channel-chip', 'Cancel');
            cancel.type = 'button';

            const submit = () => {
                if (addCustomChannel(input.value)) addingChannel = false;
                renderChannelPicker();
            };

            add.addEventListener('click', submit);

            cancel.addEventListener('click', () => {
                addingChannel = false;
                renderChannelPicker();
            });

            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    submit();
                }

                if (e.key === 'Escape') {
                    e.stopPropagation();
                    addingChannel = false;
                    renderChannelPicker();
                }
            });

            wrap.append(input, add, cancel);
            channelList.appendChild(wrap);
            input.focus();
        } else {
            const addChip = el('button', 'channel-chip add', '+ Add a new channel');
            addChip.type = 'button';

            addChip.addEventListener('click', () => {
                addingChannel = true;
                renderChannelPicker();
            });

            channelList.appendChild(addChip);
        }

        updateChannelCount();
    }

    function updateChannelCount() {
        channelCount.textContent = `${draftChannels.size} selected`;
    }

    function setArtwork(dataUrl) {
        draftArtwork = dataUrl;

        artImg.classList.toggle('hidden', !dataUrl);
        artEmpty.classList.toggle('hidden', !!dataUrl);
        removeArtBtn.classList.toggle('hidden', !dataUrl);

        uploadLabel.textContent = dataUrl ? 'Replace artwork' : 'Upload artwork';

        if (dataUrl) artImg.src = dataUrl;
    }

    // ===== OPEN CONTENT MODAL =====
    function openModal(dateStr, item) {
        editingId = item ? item.id : null;

        $('modalEyebrow').textContent = item ? 'EDIT YOUR CONTENT' : 'ADD TO YOUR CALENDAR';
        $('modalTitle').textContent = item ? 'Edit content' : 'Create new content';
        $('deleteBtn').classList.toggle('hidden', !item);

        fTitle.value = item ? item.title : '';

        fDate.value = item
            ? item.date
            : (dateStr || toDateStr(new Date(
                viewYear,
                viewMonth,
                (viewYear === today.getFullYear() && viewMonth === today.getMonth())
                    ? today.getDate()
                    : 1
            )));

        fTime.value = item ? (item.time || '') : '09:00';
        fCategory.value = item ? item.category : CATEGORIES[0];

        fillGoalSelect(item ? item.goal : goals()[0]);

        fCaption.value = item ? item.caption : '';
        fBudget.value = item && item.budget ? money(item.budget) : '';
        fVideo.value = item ? (item.videoUrl || '') : '';

        fVideo.classList.remove('invalid');
        syncBudgetCurrency();

        draftChannels = new Set(item ? item.channels : ['Facebook', 'Instagram']);
        addingChannel = false;
        renderChannelPicker();

        fArtwork.value = '';
        setArtwork(item ? item.artwork : null);

        fTitle.classList.remove('invalid');

        // Update the discussion icon for the selected post.
        renderDiscussLink();

        modal.classList.add('show');
        document.body.style.overflow = 'hidden';

        fTitle.focus();
        refreshIcons();
    }

    function closeModal() {
        modal.classList.remove('show');
        document.body.style.overflow = '';
        editingId = null;
    }

    $('openModalBtn').addEventListener('click', () => openModal());
    $('closeModalBtn').addEventListener('click', closeModal);
    $('cancelBtn').addEventListener('click', closeModal);

    modal.addEventListener('mousedown', (e) => {
        if (e.target === modal) closeModal();
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modal.classList.contains('show')) {
            closeModal();
        }
    });

    // ===== ADD CUSTOM CHANNEL =====
    function addCustomChannel(raw) {
        const name = String(raw || '').trim();
        if (!name) return false;

        const existing = allChannels().find(c => c.toLowerCase() === name.toLowerCase());
        const finalName = existing || name;

        if (!existing) {
            settings.customChannels.push(name);

            try {
                localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
            } catch (e) {
                // Saved with the post instead.
            }

            fillFilters();
        }

        draftChannels.add(finalName);
        return true;
    }

    // ===== ARTWORK UPLOAD =====
    $('uploadBtn').addEventListener('click', () => fArtwork.click());

    removeArtBtn.addEventListener('click', () => {
        fArtwork.value = '';
        setArtwork(null);
    });

    fArtwork.addEventListener('change', () => {
        const file = fArtwork.files[0];
        if (!file) return;

        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
            alert('Please upload a PNG, JPG or WebP image.');
            fArtwork.value = '';
            return;
        }

        if (file.size > 2 * 1024 * 1024) {
            alert('The maximum file size is 2 MB.');
            fArtwork.value = '';
            return;
        }

        const reader = new FileReader();

        reader.onload = (e) => {
            const img = new Image();

            img.onload = () => {
                const MAX = 900;
                const scale = Math.min(1, MAX / Math.max(img.width, img.height));

                const canvas = document.createElement('canvas');
                canvas.width = Math.round(img.width * scale);
                canvas.height = Math.round(img.height * scale);

                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#fff';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

                setArtwork(canvas.toDataURL('image/jpeg', 0.82));
            };

            img.onerror = () => alert('That image could not be read.');
            img.src = e.target.result;
        };

        reader.readAsDataURL(file);
    });

    // ===== COPY CAPTION (inside the modal) =====
    $('copyCaptionBtn').addEventListener('click', async () => {
        const text = fCaption.value;
        if (!text.trim()) return;

        const btn = $('copyCaptionBtn');

        await copyText(text);

        const original = btn.innerHTML;
        btn.textContent = 'Copied!';

        setTimeout(() => {
            btn.innerHTML = original;
            refreshIcons();
        }, 1400);
    });

    // ===== SAVE CONTENT =====
    form.addEventListener('submit', (e) => {
        e.preventDefault();

        const title = fTitle.value.trim();

        if (!title) {
            fTitle.classList.add('invalid');
            fTitle.focus();
            return;
        }

        if (!fDate.value) {
            fDate.focus();
            return;
        }

        const videoUrl = cleanVideoUrl(fVideo.value);

        if (videoUrl === null) {
            fVideo.classList.add('invalid');
            fVideo.focus();
            return;
        }

        const data = {
            title,
            date: fDate.value,
            time: fTime.value,
            category: fCategory.value,
            goal: fGoal.value,
            channels: [...draftChannels],
            caption: fCaption.value.trim(),
            artwork: draftArtwork,
            budget: parseBudget(fBudget.value),
            videoUrl
        };

        let item;
        const isNew = !editingId;

        // Pick up anything the client did in another tab.
        items = load(STORAGE_KEY, items);

        if (editingId) {
            item = items.find(i => i.id === editingId);

            if (!item) {
                alert('This content could not be found. Please refresh the calendar.');
                return;
            }

            Object.assign(item, data);
        } else {
            item = {
                id: String(Date.now()) + Math.random().toString(36).slice(2, 6),
                ...data
            };

            items.push(item);
        }

        if (!persist()) return;

        announce(isNew ? 'added' : 'updated', item);

        // Jump to the saved month's calendar.
        const d = new Date(`${data.date}T00:00:00`);
        viewYear = d.getFullYear();
        viewMonth = d.getMonth();

        closeModal();
        renderAll();
    });

    fTitle.addEventListener('input', () => {
        fTitle.classList.remove('invalid');
    });

    // ===== DELETE CONTENT =====
    $('deleteBtn').addEventListener('click', () => {
        const item = items.find(i => i.id === editingId);
        if (!item) return;

        if (!confirm(`Delete "${item.title}"?`)) return;

        const wasReady = status(item).ready;

        items = items.filter(i => i.id !== editingId);

        if (!persist()) return;

        announce('removed', item, wasReady);

        closeModal();
        renderAll();
    });

    // ===== DISCUSSION ICON =====
    // The icon is displayed in the modal header beside the close button.
    // It appears only when editing an existing post.

    const discussLink = $('discussLink');

    const currentItem = () => items.find(i => i.id === editingId);

    function renderDiscussLink() {
        const item = currentItem();

        // Hide the discussion icon when creating new content.
        discussLink.classList.toggle('hidden', !item);

        if (!item) return;

        const st = reviewState(item);
        const messageCount = (item.comments || []).length;

        const messageLabel = messageCount === 1
            ? '1 message'
            : `${messageCount} messages`;

        const statusLabel = STATE_LABEL[st];

        // Badge shows only NEW messages from other people. It disappears once the chat is read.
        const newCount = unreadCount(item);
        $('reviewBadge').textContent = newCount > 0 ? newCount : '';
        $('reviewBadge').style.display = newCount > 0 ? '' : 'none';
        $('reviewBadge').className = 'review-badge st-' + st;

        // Tooltip and accessibility label.
        discussLink.title = `Open discussion · ${messageLabel}${newCount ? ` (${newCount} new)` : ''} · ${statusLabel}`;

        discussLink.setAttribute(
            'aria-label',
            `Open discussion. ${messageLabel}${newCount ? ` (${newCount} new)` : ''} · ${statusLabel}.`
        );

        // Link to the discussion page for this exact post.
        discussLink.href =
            `../Post/post.html?client=${clientId}&post=${encodeURIComponent(item.id)}`;
    }

    // Coming back with the browser Back button: refresh the chat indicators.
    window.addEventListener('pageshow', (e) => {
        if (e.persisted) {
            items = load(STORAGE_KEY, items);
            renderAll();
            if (modal.classList.contains('show')) renderDiscussLink();
        }
    });

    // Refresh content and discussion status when another tab changes storage.
    window.addEventListener('storage', (e) => {
        if (e.key !== STORAGE_KEY && e.key !== APPROVAL_KEY && e.key !== SEEN_KEY) return;

        items = load(STORAGE_KEY, []);

        renderAll();

        if (modal.classList.contains('show')) {
            renderDiscussLink();
        }
    });

    // ===== MONTHLY OVERVIEW / FEEDBACK PANELS =====
    const overviewPanel = document.querySelector('[data-acc="overview"]');
    const feedbackPanel = document.querySelector('[data-acc="feedback"]');

    const overviewTrigger = $('openOverviewBtn');
    const feedbackTrigger = $('openFeedbackBtn');

    function setAccordion(acc, open) {
        acc.classList.toggle('open', open);

        acc.querySelector('.acc-head').setAttribute('aria-expanded', String(open));

        const trigger = acc.dataset.acc === 'overview'
            ? overviewTrigger
            : feedbackTrigger;

        trigger.setAttribute('aria-expanded', String(open));

        if (open) {
            const other = acc === overviewPanel ? feedbackPanel : overviewPanel;

            other.classList.remove('open');
            other.querySelector('.acc-head').setAttribute('aria-expanded', 'false');

            const otherTrigger = other === overviewPanel
                ? overviewTrigger
                : feedbackTrigger;

            otherTrigger.setAttribute('aria-expanded', 'false');
        }
    }

    // Panels start closed.
    setAccordion(overviewPanel, false);
    setAccordion(feedbackPanel, false);

    overviewTrigger.addEventListener('click', () => {
        setAccordion(overviewPanel, !overviewPanel.classList.contains('open'));
    });

    feedbackTrigger.addEventListener('click', () => {
        setAccordion(feedbackPanel, !feedbackPanel.classList.contains('open'));
    });

    document.querySelectorAll('.accordion .acc-head').forEach(head => {
        head.addEventListener('click', () => {
            const panel = head.closest('.accordion');
            setAccordion(panel, false);
        });
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            setAccordion(overviewPanel, false);
            setAccordion(feedbackPanel, false);
        }
    });

    [overviewPanel, feedbackPanel].forEach(panel => {
        panel.addEventListener('click', (e) => {
            if (e.target === panel) {
                setAccordion(panel, false);
            }
        });
    });

    // Close a utility panel when clicking outside it.
    document.addEventListener('pointerdown', (e) => {
        const openPanel = document.querySelector('.panel-overlay.open');

        if (
            openPanel &&
            !openPanel.contains(e.target) &&
            e.target !== overviewTrigger &&
            !overviewTrigger.contains(e.target) &&
            e.target !== feedbackTrigger &&
            !feedbackTrigger.contains(e.target)
        ) {
            setAccordion(openPanel, false);
        }
    });

    // ===== MONTHLY OVERVIEW =====
    let draftGoals = null;

    function money(n) {
        return Number(n || 0).toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
    }

    function renderOverview() {
        const month = items.filter(i => i.date.startsWith(monthKey()));

        // Channel totals.
        const totals = {};

        month.forEach(i => {
            (i.channels || []).forEach(c => {
                totals[c] = (totals[c] || 0) + 1;
            });
        });

        const entries = Object.entries(totals)
            .sort((a, b) => b[1] - a[1]);

        const box = $('channelTotals');
        box.innerHTML = '';

        if (!entries.length) {
            box.className = 'channel-totals empty';
            box.textContent = 'Channel totals will appear when you add content.';
        } else {
            box.className = 'channel-totals';

            entries.forEach(([name, count]) => {
                const row = el('div', 'total-row');
                row.append(el('span', '', name), el('strong', '', count));
                box.appendChild(row);
            });
        }

        // Budget.
        $('currencySelect').value = settings.currency;

        const allocated = month.reduce(
            (sum, i) => sum + (Number(i.budget) || 0),
            0
        );

        const planned = settings.budget[monthKey()] || 0;
        const budgetNote = document.querySelector('.budget-text span');

        if (budgetNote) {
            budgetNote.textContent = allocated
                ? `Allocated to posts: ${settings.currency}${money(allocated)}` +
                  (planned
                    ? ` of ${settings.currency}${money(planned)}${allocated > planned ? ' (over budget)' : ''}`
                    : '')
                : 'Planned paid media spend this month';
        }

        if (document.activeElement !== $('budgetInput')) {
            $('budgetInput').value = money(settings.budget[monthKey()]);
        }

        // Goals.
        const list = $('goalList');
        list.innerHTML = '';

        $('manageGoalsLabel').textContent = draftGoals ? 'Done' : 'Manage goals';
        $('addGoalBtn').classList.toggle(
            'hidden',
            !draftGoals || draftGoals.length >= 8
        );

        if (draftGoals) {
            draftGoals.forEach((g, idx) => {
                const row = el('div', 'goal-row');

                row.appendChild(el('span', 'goal-num', pad(idx + 1)));

                const input = document.createElement('input');
                input.type = 'text';
                input.value = g.name;
                input.maxLength = 40;
                input.setAttribute('aria-label', `Goal ${idx + 1}`);

                input.addEventListener('input', () => {
                    g.name = input.value;
                });

                row.appendChild(input);

                const del = el('button', 'goal-remove');
                del.type = 'button';
                del.setAttribute('aria-label', 'Remove goal');
                del.innerHTML = '<i data-lucide="x"></i>';

                del.addEventListener('click', () => {
                    draftGoals.splice(idx, 1);
                    renderOverview();
                    refreshIcons();
                });

                row.appendChild(del);
                list.appendChild(row);
            });
        } else {
            goals().forEach((name, idx) => {
                const count = month.filter(i => i.goal === name).length;
                const row = el('div', 'goal-row');

                row.append(
                    el('span', 'goal-num', pad(idx + 1)),
                    el('span', 'goal-name', name),
                    el('strong', 'goal-count', count)
                );

                list.appendChild(row);
            });
        }
    }

    // ===== CURRENCY SELECTOR =====
    $('currencySelect').addEventListener('change', (e) => {
        settings.currency = e.target.value;
        persist();
        syncBudgetCurrency();
        renderOverview();
    });

    // ===== MONTHLY BUDGET =====
    $('budgetInput').addEventListener('focus', (e) => e.target.select());

    $('budgetInput').addEventListener('change', (e) => {
        const value = parseFloat(String(e.target.value).replace(/,/g, ''));

        settings.budget[monthKey()] = isFinite(value) && value > 0 ? value : 0;

        e.target.value = money(settings.budget[monthKey()]);

        persist();
        renderOverview();
    });

    $('budgetInput').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') e.target.blur();
    });

    // ===== MANAGE GOALS =====
    function finishGoals() {
        const seen = new Set();
        const cleaned = [];

        draftGoals.forEach(g => {
            const name = g.name.trim();

            if (name && !seen.has(name.toLowerCase())) {
                seen.add(name.toLowerCase());
                cleaned.push({ orig: g.orig, name });
            }
        });

        if (cleaned.length) {
            cleaned.forEach(g => {
                if (g.orig && g.orig !== g.name) {
                    items.forEach(i => {
                        if (i.goal === g.orig) i.goal = g.name;
                    });
                }
            });

            settings.goals = cleaned.map(g => g.name);
            persist();
        }

        draftGoals = null;
    }

    $('manageGoalsBtn').addEventListener('click', () => {
        if (draftGoals) {
            finishGoals();
        } else {
            draftGoals = goals().map(name => ({
                orig: name,
                name
            }));
        }

        renderAll();
    });

    $('addGoalBtn').addEventListener('click', () => {
        if (!draftGoals || draftGoals.length >= 8) return;

        draftGoals.push({
            orig: null,
            name: ''
        });

        renderOverview();
        refreshIcons();

        const inputs = $('goalList').querySelectorAll('input');

        if (inputs.length) {
            inputs[inputs.length - 1].focus();
        }
    });

    // ===== FEEDBACK & APPROVAL =====
    // Notes are for the team. The client approves the month
    // from their own page after the calendar has been submitted.

    function renderFeedback() {
        const notes = settings.notes[monthKey()] || [];
        const list = $('noteList');

        list.innerHTML = '';

        notes.slice().reverse().forEach(note => {
            const row = el('div', 'note-item');
            const body = el('div');

            body.appendChild(el('div', 'note-text', note.text));

            const when = new Date(note.at).toLocaleString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                hour: 'numeric',
                minute: '2-digit'
            });

            body.appendChild(
                el(
                    'span',
                    'note-date',
                    (note.by ? `${note.by} · ` : '') + when
                )
            );

            row.appendChild(body);

            // People can delete their own notes.
            // Older notes without an author can be removed by the team.
            if (note.byKey === myKey || !note.byKey) {
                const del = el('button', 'goal-remove');

                del.type = 'button';
                del.setAttribute('aria-label', 'Delete note');
                del.innerHTML = '<i data-lucide="trash-2"></i>';

                del.addEventListener('click', () => {
                    settings.notes[monthKey()] = notes.filter(
                        n => n.id !== note.id
                    );

                    persist();
                    renderFeedback();
                    refreshIcons();
                });

                row.appendChild(del);
            }

            list.appendChild(row);
        });

        const approval = settings.approval[monthKey()];

        $('approveIntro').textContent =
            'The client approves the whole month from their own page, after you send it for review.';

        $('approveIntro').classList.toggle('hidden', !!approval);
        $('approveBtn').classList.toggle('hidden', !canApprove || !!approval);
        $('approvedBox').classList.toggle('hidden', !approval);
        $('revokeBtn').classList.toggle('hidden', !canApprove);

        if (approval) {
            $('approvedText').textContent =
                `${approval.name}${approval.email ? ` (${approval.email})` : ''} on ` +
                new Date(approval.at).toLocaleDateString('en-US', {
                    month: 'long',
                    day: 'numeric',
                    year: 'numeric'
                });
        }
    }

    // ===== ADD FEEDBACK =====
    $('addFeedbackBtn').addEventListener('click', () => {
        const box = $('feedbackText');
        const text = box.value.trim();

        if (!text) {
            box.focus();
            return;
        }

        const key = monthKey();

        settings.notes[key] = settings.notes[key] || [];

        settings.notes[key].push({
            id: String(Date.now()),
            text,
            at: new Date().toISOString(),
            by: me.name,
            byKey: myKey
        });

        if (!persist()) return;

        // PM notes go to the client and executives.
        // Executive notes go to the client and PM.
        const roles = me.role === 'pm'
            ? ['client', 'exec']
            : ['client', 'pm'];

        const snippet = text.length > 90
            ? text.slice(0, 90) + '…'
            : text;

        tell(
            roles,
            'New feedback',
            `${me.name} on ${monthLabel()}: “${snippet}”`,
            null,
            key
        );

        box.value = '';

        renderFeedback();
        refreshIcons();
    });

    // ===== PRINT MONTH REPORT =====
    // Builds a printable report in a hidden container.
    // Print CSS shows only this container.

    const printRoot = el('div');
    printRoot.id = 'printReport';
    document.body.appendChild(printRoot);

    // Counts items by one key or several keys.
    function tally(list, keyFn) {
        const t = {};

        list.forEach(i => {
            [].concat(keyFn(i)).forEach(k => {
                if (k) t[k] = (t[k] || 0) + 1;
            });
        });

        return Object.entries(t).sort(
            (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
        );
    }

    function breakdown(title, entries) {
        const box = el('div', 'pr-break');

        box.appendChild(el('h4', '', title));

        if (!entries.length) {
            box.appendChild(el('p', 'pr-muted', 'None'));
            return box;
        }

        entries.forEach(([name, count]) => {
            const row = el('div', 'pr-line');

            row.append(
                el('span', '', name),
                el('b', '', count)
            );

            box.appendChild(row);
        });

        return box;
    }

    function readinessLabel(s) {
        if (s.ready) return 'Ready to review';

        if (!s.hasCaption && !s.hasArt) {
            return 'Needs caption & artwork or video';
        }

        return s.hasCaption
            ? 'Needs artwork or video'
            : 'Needs caption';
    }

    function buildReport() {
        printRoot.innerHTML = '';

        const key = monthKey();

        const month = items
            .filter(i => i.date.startsWith(key))
            .sort((a, b) =>
                `${a.date} ${a.time || ''}`.localeCompare(
                    `${b.date} ${b.time || ''}`
                )
            );

        const ready = month.filter(i => status(i).ready).length;
        const noCaption = month.filter(i => !status(i).hasCaption).length;
        const noArtwork = month.filter(i => !status(i).hasArt).length;

        const byDay = {};

        month.forEach(i => {
            (byDay[i.date] = byDay[i.date] || []).push(i);
        });

        const dayKeys = Object.keys(byDay).sort();

        // ===== REPORT HEADER =====
        const head = el('header', 'pr-head');

        head.append(
            el('span', 'pr-eyebrow', `Content planner · ${client.name}`),
            el('h1', '', `${monthLabel()} content report`)
        );

        const theme = (settings.theme[key] || '').trim();
        const tagline = (settings.tagline[key] || '').trim();

        if (theme) {
            head.appendChild(
                el('p', 'pr-theme', `Campaign theme: ${theme}`)
            );
        }

        if (tagline) {
            head.appendChild(
                el('p', 'pr-theme', `Tagline: ${tagline}`)
            );
        }

        printRoot.appendChild(head);

        // ===== OVERALL STATS =====
        printRoot.appendChild(el('h2', '', 'Overall stats'));

        const stats = el('div', 'pr-stats');

        [
            ['Posts', month.length],
            ['Days with posts', dayKeys.length],
            ['Ready to review', ready],
            ['Captions needed', noCaption],
            ['Artwork or video needed', noArtwork]
        ].forEach(([label, value]) => {
            const s = el('div', 'pr-stat');

            s.append(
                el('strong', '', value),
                el('span', '', label)
            );

            stats.appendChild(s);
        });

        printRoot.appendChild(stats);

        // ===== BUDGET AND APPROVAL STATUS =====
        const mApproval = loadApprovals()[key];

        const allocated = month.reduce(
            (sum, i) => sum + (Number(i.budget) || 0),
            0
        );

        const facts = el('p', 'pr-facts');

        facts.textContent =
            `Media budget: ${settings.currency}${money(settings.budget[key])}` +
            (allocated
                ? ` (${settings.currency}${money(allocated)} allocated to posts)`
                : '') +
            '  ·  ' +
            (
                mApproval && mApproval.status === 'approved'
                    ? `Calendar approved by the client on ${new Date(mApproval.at).toLocaleDateString('en-US', {
                        month: 'long',
                        day: 'numeric',
                        year: 'numeric'
                    })}`
                    : mApproval && mApproval.status === 'submitted'
                        ? 'Calendar sent to the client for approval'
                        : 'Calendar not yet sent to the client'
            );

        printRoot.appendChild(facts);

        // ===== SUMMARY =====
        printRoot.appendChild(el('h2', '', 'Summary'));

        let summary;

        if (!month.length) {
            summary = `No content is planned for ${monthLabel()} yet.`;
        } else {
            const busiest = dayKeys.reduce(
                (best, d) =>
                    byDay[d].length > byDay[best].length ? d : best,
                dayKeys[0]
            );

            const topChannel = tally(month, i => i.channels || [])[0];

            const parts = [
                `${month.length} post${month.length === 1 ? ' is' : 's are'} planned across ${dayKeys.length} day${dayKeys.length === 1 ? '' : 's'} in ${monthLabel()}.`,
                `${ready} ${ready === 1 ? 'is' : 'are'} ready for review; ${noCaption} still ${noCaption === 1 ? 'needs a caption' : 'need captions'} and ${noArtwork} ${noArtwork === 1 ? 'needs artwork or a video' : 'need artwork or a video'}.`,
                `The busiest day is ${prettyDate(busiest)} with ${byDay[busiest].length} post${byDay[busiest].length === 1 ? '' : 's'}.`
            ];

            if (topChannel) {
                parts.push(
                    `The most used channel is ${topChannel[0]} (${topChannel[1]} post${topChannel[1] === 1 ? '' : 's'}).`
                );
            }

            summary = parts.join(' ');
        }

        printRoot.appendChild(
            el('p', 'pr-summary', summary)
        );

        // ===== BREAKDOWNS =====
        const goalCounts = {};

        goals().forEach(g => {
            goalCounts[g] = 0;
        });

        month.forEach(i => {
            if (i.goal) {
                goalCounts[i.goal] = (goalCounts[i.goal] || 0) + 1;
            }
        });

        const readiness = [
            ['Ready to review', ready],
            [
                'Needs caption only',
                month.filter(i => !status(i).hasCaption && status(i).hasArt).length
            ],
            [
                'Needs artwork or video only',
                month.filter(i => status(i).hasCaption && !status(i).hasArt).length
            ],
            [
                'Needs caption & artwork or video',
                month.filter(i => !status(i).hasCaption && !status(i).hasArt).length
            ]
        ];

        const grid = el('div', 'pr-grid');

        grid.append(
            breakdown('Posts by channel', tally(month, i => i.channels || [])),
            breakdown('Posts by category', tally(month, i => i.category)),
            breakdown('Posts by business goal', Object.entries(goalCounts)),
            breakdown('Readiness', readiness)
        );

        printRoot.appendChild(grid);

        // ===== DAILY CONTENT =====
        printRoot.appendChild(
            el('h2', 'pr-daily-title', 'Daily content')
        );

        if (!dayKeys.length) {
            printRoot.appendChild(
                el('p', 'pr-muted', 'Nothing has been planned for this month.')
            );
        }

        dayKeys.forEach(dateStr => {
            const list = byDay[dateStr];
            const d = new Date(`${dateStr}T00:00:00`);

            const day = el('section', 'pr-day');
            const dh = el('div', 'pr-day-head');

            dh.append(
                el('h3', '', d.toLocaleDateString('en-US', {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric'
                })),
                el('span', '', `${list.length} post${list.length === 1 ? '' : 's'}`)
            );

            day.appendChild(dh);

            list.forEach(it => {
                const s = status(it);
                const post = el('article', 'pr-post');

                if (it.artwork) {
                    const img = document.createElement('img');
                    img.src = it.artwork;
                    img.alt = '';
                    post.appendChild(img);
                }

                const body = el('div', 'pr-post-body');
                const top = el('div', 'pr-post-top');

                top.append(
                    el('strong', '', it.title || 'Untitled content'),
                    el(
                        'span',
                        'pr-badge' + (s.ready ? ' ok' : ''),
                        readinessLabel(s)
                    )
                );

                const meta = [
                    formatTime(it.time),
                    (it.channels || []).join(', ') || 'No channels',
                    it.category,
                    it.goal ? `Goal: ${it.goal}` : '',
                    it.budget ? `Budget: ${settings.currency}${money(it.budget)}` : '',
                    it.videoUrl ? `Video: ${it.videoUrl}` : ''
                ].filter(Boolean).join(' · ');

                body.append(
                    top,
                    el('p', 'pr-meta', meta),
                    el(
                        'p',
                        'pr-caption' + (s.hasCaption ? '' : ' pr-muted'),
                        s.hasCaption ? it.caption : 'No caption yet.'
                    )
                );

                post.appendChild(body);
                day.appendChild(post);
            });

            printRoot.appendChild(day);
        });

        // ===== REPORT FOOTER =====
        printRoot.appendChild(
            el(
                'footer',
                'pr-foot',
                `Generated ${new Date().toLocaleString('en-US', {
                    month: 'long',
                    day: 'numeric',
                    year: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit'
                })} · OnePoint`
            )
        );
    }

    // ===== PRINT REPORT =====
    function printReport() {
        buildReport();

        const prevTitle = document.title;

        document.title = `${client.name} - ${monthLabel()} content report`;

        const restore = () => {
            document.title = prevTitle;
            window.removeEventListener('afterprint', restore);
        };

        window.addEventListener('afterprint', restore);

        // Wait for artwork thumbnails to decode before printing.
        const imgs = [...printRoot.querySelectorAll('img')].map(img =>
            img.decode ? img.decode().catch(() => {}) : null
        );

        Promise.all(imgs).then(() => window.print());
    }

    $('printReportBtn').addEventListener('click', printReport);

    // ===== INITIALIZE CALENDAR =====
    renderAll();

    // If opened from the post page's Edit Content button,
    // jump to that post's month and open it.
    const postParam = params.get('post');
    const target = postParam && items.find(i => i.id === postParam);

    if (target) {
        const d = new Date(`${target.date}T00:00:00`);

        viewYear = d.getFullYear();
        viewMonth = d.getMonth();

        renderAll();
        openModal(null, target);
    }
});