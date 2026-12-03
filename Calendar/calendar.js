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
    const me = Auth.requireRole(['pm', 'exec', 'client'], LOGIN_URL);
    if (!me) return;

    // A client always sees their own calendar. PMs and executives choose one with ?client=ID.
    const params = new URLSearchParams(window.location.search);
    const clientId = me.role === 'client' ? me.id : Number(params.get('client'));
    const client = Auth.load().clients.find(c => c.id === clientId);
    // PMs can only open their own clients' calendars.
    if (!client || (me.role === 'pm' && client.pmId !== me.id)) {
        window.location.replace(DASHBOARD_URL);
        return;
    }

    const canEdit = me.role === 'pm' || me.role === 'exec';   // clients view, give feedback and approve
    const canApprove = me.role === 'client';
    const myKey = `${me.role}:${me.id}`;

    // ===== CONSTANTS =====
    // Each client has their own saved calendar.
    const STORAGE_KEY = 'onepoint-content-items:' + clientId;
    const SETTINGS_KEY = 'onepoint-content-settings:' + clientId;

    const DEFAULT_CHANNELS = [
        'Facebook', 'Instagram', 'LinkedIn', 'Threads', 'TikTok', 'YouTube',
        'X (Twitter)', 'Pinterest', 'Snapchat', 'WhatsApp', 'Messenger',
        'Telegram', 'Reddit', 'Viber'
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
    const fArtwork = $('fArtwork');
    const channelList = $('channelList');
    const channelSearch = $('channelSearch');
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
    const monthParam = (params.get('month') || '').match(/^(\d{4})-(\d{2})$/);   // from a notification link
    let viewYear = monthParam ? Number(monthParam[1]) : today.getFullYear();
    let viewMonth = monthParam ? Number(monthParam[2]) - 1 : today.getMonth();
    let view = 'calendar';
    let editingId = null;
    let draftArtwork = null;
    let draftChannels = new Set();
    let draggedId = null;
    const expandedDays = new Set();   // days where "+N more" was opened

    let items = load(STORAGE_KEY, []);
    let settings = load(SETTINGS_KEY, { theme: {}, tagline: {}, customChannels: [] });
    if (!Array.isArray(settings.customChannels)) settings.customChannels = [];
    settings.theme = settings.theme || {};
    settings.tagline = settings.tagline || {};
    settings.budget = settings.budget || {};
    settings.notes = settings.notes || {};
    settings.approval = settings.approval || {};
    settings.open = settings.open || {};
    settings.currency = settings.currency || '₱';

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
        const hasArt = !!item.artwork;
        return { hasCaption, hasArt, ready: hasCaption && hasArt };
    }
    function formatTime(t) {
        if (!t) return '';
        const [h, m] = t.split(':').map(Number);
        return `${((h + 11) % 12) + 1}:${pad(m)} ${h >= 12 ? 'PM' : 'AM'}`;
    }
    function refreshIcons() { if (window.lucide) window.lucide.createIcons(); }
    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    // ===== NOTIFICATIONS =====
    // roles: who should hear about it ('client', 'pm' = this client's PM, 'exec' = all executives).
    // The person who did the thing is never notified about their own action.
    function tell(roles, title, message, dedupe, month) {
        Auth.notify({
            to: Auth.audience(clientId, roles, me),
            clientId, month, title, message, dedupe
        });
    }

    // Content changes. The client only hears about posts that are ready for review;
    // an executive's changes are also passed on to the client's PM.
    function announce(kind, item, wasReady) {
        const verb = { added: 'added', updated: 'updated', moved: 'rescheduled', removed: 'removed' }[kind];
        const label = `“${item.title}” (${prettyDate(item.date)})`;
        const month = item.date.slice(0, 7);
        const nowReady = kind !== 'removed' && status(item).ready;

        if (nowReady && !wasReady) {
            tell(['client'], 'Post ready to review', `${label} is ready for your review.`, `post:${item.id}`, month);
        } else if (wasReady) {
            tell(['client'], `Post ${verb}`, `${me.name} ${verb} ${label}.`, `post:${item.id}`, month);
        }
        if (me.role === 'exec') {
            tell(['pm'], `Content ${verb} by an executive`, `${me.name} ${verb} ${label}.`, `exec:${item.id}`, month);
        }
    }

    // ===== PAGE CHROME: heading, account menu, view-only mode =====
    const eyebrow = document.querySelector('.cal-header .eyebrow');
    if (eyebrow) eyebrow.textContent = `CONTENT PLANNER · ${client.name.toUpperCase()}`;

    $('calInitials').textContent = me.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
    $('calName').textContent = me.name;
    $('calRole').textContent = ROLE_LABEL[me.role] || '';
    $('calSignOut').addEventListener('click', () => Auth.signOut(LOGIN_URL));
    $('calPassword').addEventListener('click', () => { $('calAccount').open = false; openPasswordModal(); });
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
            alert('Password updated.');
        });
    }

    if (!canEdit) {
        // Clients can look at everything, but not change the plan.
        $('openModalBtn').classList.add('hidden');
        $('uploadBtn').classList.add('hidden');
        $('saveBtn').classList.add('hidden');
        $('manageGoalsBtn').classList.add('hidden');
        document.querySelector('.add-channel').classList.add('hidden');
        $('cancelBtn').textContent = 'Close';
        $('campaignTheme').readOnly = true;
        $('tagline').readOnly = true;
        $('budgetInput').readOnly = true;
        $('currencySelect').disabled = true;
        fTitle.readOnly = true;
        fCaption.readOnly = true;
        [fDate, fTime, fCategory, fGoal].forEach(x => { x.disabled = true; });
        const hint = document.querySelector('.hint');
        if (hint) hint.innerHTML = '<i data-lucide="eye"></i> Click a post to see its caption and artwork';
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
    // compact = true shows a slim, title-only row (used when a day has 2+ posts)
    function buildCard(item, compact = false) {
        const s = status(item);
        const card = el('div', 'content-card' + (s.ready ? ' is-ready' : '') + (compact ? ' compact' : ''));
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
        const ch = item.channels || [];
        if (ch.length) {
            const chText = ch.length > 1 ? `${ch[0]} +${ch.length - 1}` : ch[0];
            const chEl = el('span', 'card-channels', chText);
            left.appendChild(chEl);
        }

        const chips = el('div', 'chips');
        chips.appendChild(el('b', 'chip ' + (s.hasCaption ? 'ok' : 'need'), s.hasCaption ? 'C✓' : 'C'));
        chips.appendChild(el('b', 'chip ' + (s.hasArt ? 'ok' : 'need'), s.hasArt ? 'A✓' : 'A'));

        meta.append(left, chips);
        card.appendChild(meta);

        card.addEventListener('click', () => openModal(null, item));
        card.addEventListener('keydown', (e) => {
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
            const multi = dayItems.length > 1;                      // 2+ posts → compact rows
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

            // drop target (only people who can edit can move content)
            if (canEdit) {
                cell.addEventListener('dragover', (e) => {
                    if (!draggedId) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    cell.classList.add('drop-target');
                });
                cell.addEventListener('dragleave', (e) => {
                    if (!cell.contains(e.relatedTarget)) cell.classList.remove('drop-target');
                });
                cell.addEventListener('drop', (e) => {
                    e.preventDefault();
                    cell.classList.remove('drop-target');
                    const id = draggedId || e.dataTransfer.getData('text/plain');
                    const item = items.find(x => x.id === id);
                    if (item && item.date !== dateStr) {
                        item.date = dateStr;
                        if (persist()) {
                            announce('moved', item, status(item).ready);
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
            empty.append(canEdit ? 'Use “Add content” to plan your first post.' : 'Nothing has been planned for this month yet.');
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

            row.append(date, title, sub, chips);
            row.addEventListener('click', () => openModal(null, item));
            listView.appendChild(row);
        });
    }

    function renderAll() {
        renderStats();
        $('themeMonth').textContent = monthLabel();
        $('campaignTheme').value = settings.theme[monthKey()] || '';
        $('tagline').value = settings.tagline[monthKey()] || '';

        calendarView.classList.toggle('hidden', view !== 'calendar');
        listView.classList.toggle('hidden', view !== 'list');

        if (view === 'calendar') renderCalendar(); else renderList();
        fillFilters();
        renderOverview();
        renderFeedback();
        refreshIcons();
    }

    // ===== NAVIGATION =====
    $('prevMonth').addEventListener('click', () => {
        viewMonth--;
        if (viewMonth < 0) { viewMonth = 11; viewYear--; }
        renderAll();
    });
    $('nextMonth').addEventListener('click', () => {
        viewMonth++;
        if (viewMonth > 11) { viewMonth = 0; viewYear++; }
        renderAll();
    });
    $('todayBtn').addEventListener('click', () => {
        viewYear = today.getFullYear();
        viewMonth = today.getMonth();
        renderAll();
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

    function renderChannelPicker() {
        const q = channelSearch.value.trim().toLowerCase();
        channelList.innerHTML = '';
        const list = allChannels().filter(c => c.toLowerCase().includes(q));

        if (!list.length) {
            channelList.appendChild(el('div', 'channel-empty', canEdit ? 'No channels match. Add it below.' : 'No channels match.'));
        }

        list.forEach(name => {
            const label = el('label');
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.checked = draftChannels.has(name);
            box.disabled = !canEdit;
            box.addEventListener('change', () => {
                if (box.checked) draftChannels.add(name); else draftChannels.delete(name);
                updateChannelCount();
            });
            label.append(box, name);
            channelList.appendChild(label);
        });
        updateChannelCount();
    }

    function updateChannelCount() {
        channelCount.textContent = `${draftChannels.size} selected`;
    }

    function setArtwork(dataUrl) {
        draftArtwork = dataUrl;
        artImg.classList.toggle('hidden', !dataUrl);
        artEmpty.classList.toggle('hidden', !!dataUrl);
        removeArtBtn.classList.toggle('hidden', !dataUrl || !canEdit);
        uploadLabel.textContent = dataUrl ? 'Replace artwork' : 'Upload artwork';
        if (dataUrl) artImg.src = dataUrl;
    }

    function openModal(dateStr, item) {
        if (!canEdit && !item) return;
        editingId = item ? item.id : null;

        $('modalEyebrow').textContent = !canEdit ? 'CONTENT DETAILS' : item ? 'EDIT YOUR CONTENT' : 'ADD TO YOUR CALENDAR';
        $('modalTitle').textContent = !canEdit ? 'View content' : item ? 'Edit content' : 'Create new content';
        $('deleteBtn').classList.toggle('hidden', !item || !canEdit);

        fTitle.value = item ? item.title : '';
        fDate.value = item ? item.date : (dateStr || toDateStr(new Date(viewYear, viewMonth,
            (viewYear === today.getFullYear() && viewMonth === today.getMonth()) ? today.getDate() : 1)));
        fTime.value = item ? (item.time || '') : '09:00';
        fCategory.value = item ? item.category : CATEGORIES[0];
        fillGoalSelect(item ? item.goal : goals()[0]);
        fCaption.value = item ? item.caption : '';

        draftChannels = new Set(item ? item.channels : ['Facebook', 'Instagram']);
        channelSearch.value = '';
        $('customChannel').value = '';
        renderChannelPicker();

        fArtwork.value = '';
        setArtwork(item ? item.artwork : null);

        fTitle.classList.remove('invalid');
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
    modal.addEventListener('mousedown', (e) => { if (e.target === modal) closeModal(); });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modal.classList.contains('show')) closeModal();
    });

    channelSearch.addEventListener('input', renderChannelPicker);

    $('addChannelBtn').addEventListener('click', addCustomChannel);
    $('customChannel').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); addCustomChannel(); }
    });

    function addCustomChannel() {
        if (!canEdit) return;
        const input = $('customChannel');
        const name = input.value.trim();
        if (!name) return;
        const existing = allChannels().find(c => c.toLowerCase() === name.toLowerCase());
        const finalName = existing || name;
        if (!existing) settings.customChannels.push(name);
        draftChannels.add(finalName);
        input.value = '';
        channelSearch.value = '';
        renderChannelPicker();
    }

    // ===== ARTWORK UPLOAD (resized to keep storage small) =====
    $('uploadBtn').addEventListener('click', () => { if (canEdit) fArtwork.click(); });
    removeArtBtn.addEventListener('click', () => { fArtwork.value = ''; setArtwork(null); });

    fArtwork.addEventListener('change', () => {
        if (!canEdit) return;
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

    // ===== COPY CAPTION =====
    $('copyCaptionBtn').addEventListener('click', async () => {
        const text = fCaption.value;
        if (!text.trim()) return;
        const btn = $('copyCaptionBtn');
        try {
            await navigator.clipboard.writeText(text);
        } catch (e) {
            fCaption.select();
            document.execCommand('copy');
        }
        const original = btn.innerHTML;
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.innerHTML = original; refreshIcons(); }, 1400);
    });

    // ===== SAVE / DELETE =====
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!canEdit) return;

        const title = fTitle.value.trim();
        if (!title) {
            fTitle.classList.add('invalid');
            fTitle.focus();
            return;
        }
        if (!fDate.value) { fDate.focus(); return; }

        const data = {
            title,
            date: fDate.value,
            time: fTime.value,
            category: fCategory.value,
            goal: fGoal.value,
            channels: [...draftChannels],
            caption: fCaption.value.trim(),
            artwork: draftArtwork
        };

        let item;
        let wasReady = false;
        const isNew = !editingId;
        if (editingId) {
            item = items.find(i => i.id === editingId);
            wasReady = status(item).ready;
            Object.assign(item, data);
        } else {
            item = { id: String(Date.now()) + Math.random().toString(36).slice(2, 6), ...data };
            items.push(item);
        }

        if (!persist()) return;
        announce(isNew ? 'added' : 'updated', item, wasReady);

        // jump to the saved month so the new card is visible
        const d = new Date(`${data.date}T00:00:00`);
        viewYear = d.getFullYear();
        viewMonth = d.getMonth();

        closeModal();
        renderAll();
    });

    fTitle.addEventListener('input', () => fTitle.classList.remove('invalid'));

    $('deleteBtn').addEventListener('click', () => {
        if (!canEdit) return;
        const item = items.find(i => i.id === editingId);
        if (!item) return;
        if (!confirm(`Delete "${item.title}"?`)) return;
        const wasReady = status(item).ready;
        items = items.filter(i => i.id !== editingId);
        persist();
        announce('removed', item, wasReady);
        closeModal();
        renderAll();
    });

    // ===== MONTHLY OVERVIEW / FEEDBACK PANELS =====
    const overviewPanel = document.querySelector('[data-acc="overview"]');
    const feedbackPanel = document.querySelector('[data-acc="feedback"]');
    const overviewTrigger = $('openOverviewBtn');
    const feedbackTrigger = $('openFeedbackBtn');

    function setAccordion(acc, open) {
        acc.classList.toggle('open', open);
        acc.querySelector('.acc-head').setAttribute('aria-expanded', String(open));
        const trigger = acc.dataset.acc === 'overview' ? overviewTrigger : feedbackTrigger;
        trigger.setAttribute('aria-expanded', String(open));
        if (open) {
            const other = acc === overviewPanel ? feedbackPanel : overviewPanel;
            other.classList.remove('open');
            other.querySelector('.acc-head').setAttribute('aria-expanded', 'false');
            const otherTrigger = other === overviewPanel ? overviewTrigger : feedbackTrigger;
            otherTrigger.setAttribute('aria-expanded', 'false');
        }
    }

    // Panels start closed so they never add height to the calendar page.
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
            if (e.target === panel) setAccordion(panel, false);
        });
    });

    // Close a utility panel when the user clicks outside its dialog surface.
    document.addEventListener('pointerdown', (e) => {
        const openPanel = document.querySelector('.panel-overlay.open');
        if (openPanel && !openPanel.contains(e.target) &&
            e.target !== overviewTrigger && !overviewTrigger.contains(e.target) &&
            e.target !== feedbackTrigger && !feedbackTrigger.contains(e.target)) {
            setAccordion(openPanel, false);
        }
    });

    // ===== MONTHLY OVERVIEW =====
    let draftGoals = null; // non-null while "Manage goals" is active

    function money(n) {
        return Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function renderOverview() {
        const month = items.filter(i => i.date.startsWith(monthKey()));

        // channel totals
        const totals = {};
        month.forEach(i => (i.channels || []).forEach(c => { totals[c] = (totals[c] || 0) + 1; }));
        const entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
        const box = $('channelTotals');
        box.innerHTML = '';
        if (!entries.length) {
            box.className = 'channel-totals empty';
            box.textContent = canEdit ? 'Channel totals will appear when you add content.' : 'Channel totals will appear once content is planned.';
        } else {
            box.className = 'channel-totals';
            entries.forEach(([name, count]) => {
                const row = el('div', 'total-row');
                row.append(el('span', '', name), el('strong', '', count));
                box.appendChild(row);
            });
        }

        // budget
        $('currencySelect').value = settings.currency;
        if (document.activeElement !== $('budgetInput')) {
            $('budgetInput').value = money(settings.budget[monthKey()]);
        }

        // goals
        const list = $('goalList');
        list.innerHTML = '';
        $('manageGoalsLabel').textContent = draftGoals ? 'Done' : 'Manage goals';
        $('addGoalBtn').classList.toggle('hidden', !canEdit || !draftGoals || draftGoals.length >= 8);

        if (draftGoals) {
            draftGoals.forEach((g, idx) => {
                const row = el('div', 'goal-row');
                row.appendChild(el('span', 'goal-num', pad(idx + 1)));
                const input = document.createElement('input');
                input.type = 'text';
                input.value = g.name;
                input.maxLength = 40;
                input.setAttribute('aria-label', `Goal ${idx + 1}`);
                input.addEventListener('input', () => { g.name = input.value; });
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
                row.append(el('span', 'goal-num', pad(idx + 1)), el('span', 'goal-name', name),
                    el('strong', 'goal-count', count));
                list.appendChild(row);
            });
        }
    }

    $('currencySelect').addEventListener('change', (e) => {
        if (!canEdit) return;
        settings.currency = e.target.value;
        persist();
    });

    $('budgetInput').addEventListener('focus', (e) => e.target.select());
    $('budgetInput').addEventListener('change', (e) => {
        if (!canEdit) return;
        const value = parseFloat(String(e.target.value).replace(/,/g, ''));
        settings.budget[monthKey()] = isFinite(value) && value > 0 ? value : 0;
        e.target.value = money(settings.budget[monthKey()]);
        persist();
    });
    $('budgetInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });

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
                if (g.orig && g.orig !== g.name) items.forEach(i => { if (i.goal === g.orig) i.goal = g.name; });
            });
            settings.goals = cleaned.map(g => g.name);
            persist();
        }
        draftGoals = null;
    }

    $('manageGoalsBtn').addEventListener('click', () => {
        if (!canEdit) return;
        if (draftGoals) finishGoals();
        else draftGoals = goals().map(name => ({ orig: name, name }));
        renderAll();
    });

    $('addGoalBtn').addEventListener('click', () => {
        if (!canEdit || !draftGoals || draftGoals.length >= 8) return;
        draftGoals.push({ orig: null, name: '' });
        renderOverview();
        refreshIcons();
        const inputs = $('goalList').querySelectorAll('input');
        if (inputs.length) inputs[inputs.length - 1].focus();
    });

    // ===== FEEDBACK & APPROVAL =====
    function renderFeedback() {
        const notes = settings.notes[monthKey()] || [];
        const list = $('noteList');
        list.innerHTML = '';

        notes.slice().reverse().forEach(note => {
            const row = el('div', 'note-item');
            const body = el('div');
            body.appendChild(el('div', 'note-text', note.text));
            const when = new Date(note.at).toLocaleString('en-US', {
                month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'
            });
            body.appendChild(el('span', 'note-date', (note.by ? `${note.by} · ` : '') + when));
            row.appendChild(body);

            // People can delete their own notes. Older notes with no author can be removed by the team.
            if (note.byKey === myKey || (!note.byKey && canEdit)) {
                const del = el('button', 'goal-remove');
                del.type = 'button';
                del.setAttribute('aria-label', 'Delete note');
                del.innerHTML = '<i data-lucide="trash-2"></i>';
                del.addEventListener('click', () => {
                    settings.notes[monthKey()] = notes.filter(n => n.id !== note.id);
                    persist();
                    renderFeedback();
                    refreshIcons();
                });
                row.appendChild(del);
            }
            list.appendChild(row);
        });

        // Only the client approves the month; everyone can see the result.
        const approval = settings.approval[monthKey()];
        $('approveIntro').textContent = canApprove
            ? 'Record your approval for this month’s calendar.'
            : 'Only the client can approve this month’s calendar.';
        $('approveIntro').classList.toggle('hidden', !!approval);
        $('approveBtn').classList.toggle('hidden', !canApprove || !!approval);
        $('approvedBox').classList.toggle('hidden', !approval);
        $('revokeBtn').classList.toggle('hidden', !canApprove);
        if (approval) {
            $('approvedText').textContent = `${approval.name}${approval.email ? ` (${approval.email})` : ''} on ` +
                new Date(approval.at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
        }
    }

    $('addFeedbackBtn').addEventListener('click', () => {
        const box = $('feedbackText');
        const text = box.value.trim();
        if (!text) { box.focus(); return; }
        const key = monthKey();
        settings.notes[key] = settings.notes[key] || [];
        settings.notes[key].push({
            id: String(Date.now()), text, at: new Date().toISOString(),
            by: me.name, byKey: myKey
        });
        if (!persist()) return;

        // A client's feedback goes to their PM and the executives; the team's notes go to the client.
        const roles = me.role === 'client' ? ['pm', 'exec'] : me.role === 'pm' ? ['client'] : ['client', 'pm'];
        const snippet = text.length > 90 ? text.slice(0, 90) + '…' : text;
        tell(roles, 'New feedback', `${me.name} on ${monthLabel()}: “${snippet}”`, null, key);

        box.value = '';
        renderFeedback();
        refreshIcons();
    });

    $('approveBtn').addEventListener('click', () => {
        if (!canApprove) return;
        settings.approval[monthKey()] = { name: me.name, email: me.email || '', at: new Date().toISOString() };
        if (!persist()) return;
        tell(['pm', 'exec'], 'Calendar approved', `${me.name} approved the ${monthLabel()} calendar.`, null, monthKey());
        renderFeedback();
        refreshIcons();
    });

    $('revokeBtn').addEventListener('click', () => {
        if (!canApprove) return;
        if (!confirm('Remove the approval for this month?')) return;
        delete settings.approval[monthKey()];
        persist();
        tell(['pm', 'exec'], 'Approval removed', `${me.name} removed their approval of the ${monthLabel()} calendar.`, null, monthKey());
        renderFeedback();
        refreshIcons();
    });

    // ===== PRINT MONTH REPORT =====
    // Builds a printable report in a hidden container; print CSS shows only this container.
    const printRoot = el('div');
    printRoot.id = 'printReport';
    document.body.appendChild(printRoot);

    // Counts items by one key (string) or several keys (array), biggest first.
    function tally(list, keyFn) {
        const t = {};
        list.forEach(i => [].concat(keyFn(i)).forEach(k => { if (k) t[k] = (t[k] || 0) + 1; }));
        return Object.entries(t).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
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
            row.append(el('span', '', name), el('b', '', count));
            box.appendChild(row);
        });
        return box;
    }

    function readinessLabel(s) {
        if (s.ready) return 'Ready to review';
        if (!s.hasCaption && !s.hasArt) return 'Needs caption & artwork';
        return s.hasCaption ? 'Needs artwork' : 'Needs caption';
    }

    function buildReport() {
        printRoot.innerHTML = '';

        const key = monthKey();
        const month = items
            .filter(i => i.date.startsWith(key))
            .sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`));

        const ready = month.filter(i => status(i).ready).length;
        const noCaption = month.filter(i => !status(i).hasCaption).length;
        const noArtwork = month.filter(i => !status(i).hasArt).length;

        const byDay = {};
        month.forEach(i => { (byDay[i.date] = byDay[i.date] || []).push(i); });
        const dayKeys = Object.keys(byDay).sort();

        // --- header ---
        const head = el('header', 'pr-head');
        head.append(
            el('span', 'pr-eyebrow', `Content planner · ${client.name}`),
            el('h1', '', `${monthLabel()} content report`)
        );
        const theme = (settings.theme[key] || '').trim();
        const tagline = (settings.tagline[key] || '').trim();
        if (theme) head.appendChild(el('p', 'pr-theme', `Campaign theme: ${theme}`));
        if (tagline) head.appendChild(el('p', 'pr-theme', `Tagline: ${tagline}`));
        printRoot.appendChild(head);

        // --- overall stats ---
        printRoot.appendChild(el('h2', '', 'Overall stats'));
        const stats = el('div', 'pr-stats');
        [
            ['Posts', month.length],
            ['Days with posts', dayKeys.length],
            ['Ready to review', ready],
            ['Captions needed', noCaption],
            ['Artworks needed', noArtwork]
        ].forEach(([label, value]) => {
            const s = el('div', 'pr-stat');
            s.append(el('strong', '', value), el('span', '', label));
            stats.appendChild(s);
        });
        printRoot.appendChild(stats);

        const approval = settings.approval[key];
        const facts = el('p', 'pr-facts');
        facts.textContent =
            `Media budget: ${settings.currency}${money(settings.budget[key])}  ·  ` +
            (approval
                ? `Approved by ${approval.name} on ${new Date(approval.at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`
                : 'Not yet approved by the client');
        printRoot.appendChild(facts);

        // --- summary ---
        printRoot.appendChild(el('h2', '', 'Summary'));
        let summary;
        if (!month.length) {
            summary = `No content is planned for ${monthLabel()} yet.`;
        } else {
            const busiest = dayKeys.reduce((best, d) => (byDay[d].length > byDay[best].length ? d : best), dayKeys[0]);
            const topChannel = tally(month, i => i.channels || [])[0];
            const parts = [
                `${month.length} post${month.length === 1 ? ' is' : 's are'} planned across ${dayKeys.length} day${dayKeys.length === 1 ? '' : 's'} in ${monthLabel()}.`,
                `${ready} ${ready === 1 ? 'is' : 'are'} ready for review; ${noCaption} still ${noCaption === 1 ? 'needs a caption' : 'need captions'} and ${noArtwork} ${noArtwork === 1 ? 'needs artwork' : 'need artwork'}.`,
                `The busiest day is ${prettyDate(busiest)} with ${byDay[busiest].length} post${byDay[busiest].length === 1 ? '' : 's'}.`
            ];
            if (topChannel) parts.push(`The most used channel is ${topChannel[0]} (${topChannel[1]} post${topChannel[1] === 1 ? '' : 's'}).`);
            summary = parts.join(' ');
        }
        printRoot.appendChild(el('p', 'pr-summary', summary));

        // --- breakdowns ---
        const goalCounts = {};
        goals().forEach(g => { goalCounts[g] = 0; });
        month.forEach(i => { if (i.goal) goalCounts[i.goal] = (goalCounts[i.goal] || 0) + 1; });

        const readiness = [
            ['Ready to review', ready],
            ['Needs caption only', month.filter(i => !status(i).hasCaption && status(i).hasArt).length],
            ['Needs artwork only', month.filter(i => status(i).hasCaption && !status(i).hasArt).length],
            ['Needs caption & artwork', month.filter(i => !status(i).hasCaption && !status(i).hasArt).length]
        ];

        const grid = el('div', 'pr-grid');
        grid.append(
            breakdown('Posts by channel', tally(month, i => i.channels || [])),
            breakdown('Posts by category', tally(month, i => i.category)),
            breakdown('Posts by business goal', Object.entries(goalCounts)),
            breakdown('Readiness', readiness)
        );
        printRoot.appendChild(grid);

        // --- daily content ---
        printRoot.appendChild(el('h2', 'pr-daily-title', 'Daily content'));
        if (!dayKeys.length) {
            printRoot.appendChild(el('p', 'pr-muted', 'Nothing has been planned for this month.'));
        }

        dayKeys.forEach(dateStr => {
            const list = byDay[dateStr];
            const d = new Date(`${dateStr}T00:00:00`);
            const day = el('section', 'pr-day');

            const dh = el('div', 'pr-day-head');
            dh.append(
                el('h3', '', d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })),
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
                    el('span', 'pr-badge' + (s.ready ? ' ok' : ''), readinessLabel(s))
                );
                const meta = [
                    formatTime(it.time),
                    (it.channels || []).join(', ') || 'No channels',
                    it.category,
                    it.goal ? `Goal: ${it.goal}` : ''
                ].filter(Boolean).join(' · ');

                body.append(
                    top,
                    el('p', 'pr-meta', meta),
                    el('p', 'pr-caption' + (s.hasCaption ? '' : ' pr-muted'), s.hasCaption ? it.caption : 'No caption yet.')
                );
                post.appendChild(body);
                day.appendChild(post);
            });

            printRoot.appendChild(day);
        });

        printRoot.appendChild(el('footer', 'pr-foot',
            `Generated ${new Date().toLocaleString('en-US', { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })} · OnePoint`));
    }

    function printReport() {
        buildReport();

        // The page title becomes the suggested file name when saving as PDF.
        const prevTitle = document.title;
        document.title = `${client.name} - ${monthLabel()} content report`;
        const restore = () => {
            document.title = prevTitle;
            window.removeEventListener('afterprint', restore);
        };
        window.addEventListener('afterprint', restore);

        // Wait for artwork thumbnails to decode so they show up in the print.
        const imgs = [...printRoot.querySelectorAll('img')].map(img => (img.decode ? img.decode().catch(() => {}) : null));
        Promise.all(imgs).then(() => window.print());
    }

    $('printReportBtn').addEventListener('click', printReport);

    // ===== INIT =====
    renderAll();
});