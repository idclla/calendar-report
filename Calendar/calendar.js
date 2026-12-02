document.addEventListener('DOMContentLoaded', () => {
    const $ = (id) => document.getElementById(id);

    // ===== CONSTANTS =====
    const STORAGE_KEY = 'onepoint-content-items';
    const SETTINGS_KEY = 'onepoint-content-settings';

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
    let viewYear = today.getFullYear();
    let viewMonth = today.getMonth();
    let view = 'calendar';
    let editingId = null;
    let draftArtwork = null;
    let draftChannels = new Set();
    let draggedId = null;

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
    function buildCard(item) {
        const s = status(item);
        const card = el('div', 'content-card' + (s.ready ? ' is-ready' : ''));
        card.setAttribute('role', 'button');
        card.tabIndex = 0;
        card.draggable = true;
        card.dataset.id = item.id;
        card.title = `${item.title || 'Untitled'}: click to edit, drag to move`;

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

        monthYear.textContent = new Date(viewYear, viewMonth, 1)
            .toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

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

            const addBtn = el('button', 'add-day');
            addBtn.type = 'button';
            addBtn.setAttribute('aria-label', `Add content on ${dateStr}`);
            addBtn.innerHTML = '<i data-lucide="plus"></i>';
            addBtn.addEventListener('click', () => openModal(dateStr));
            top.appendChild(addBtn);

            const events = el('div', 'day-events');
            visible
                .filter(it => it.date === dateStr)
                .sort((a, b) => (a.time || '').localeCompare(b.time || ''))
                .forEach(it => events.appendChild(buildCard(it)));

            cell.append(top, events);

            // drop target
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
                    if (persist()) renderAll();
                }
            });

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

            row.append(date, title, sub, chips);
            row.addEventListener('click', () => openModal(null, item));
            listView.appendChild(row);
        });
    }

    function renderAll() {
        renderStats();
        $('themeMonth').textContent =
            new Date(viewYear, viewMonth, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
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
        settings.theme[monthKey()] = e.target.value;
        persist();
    });
    $('tagline').addEventListener('input', (e) => {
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
            channelList.appendChild(el('div', 'channel-empty', 'No channels match. Add it below.'));
        }

        list.forEach(name => {
            const label = el('label');
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.checked = draftChannels.has(name);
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
        removeArtBtn.classList.toggle('hidden', !dataUrl);
        uploadLabel.textContent = dataUrl ? 'Replace artwork' : 'Upload artwork';
        if (dataUrl) artImg.src = dataUrl;
    }

    function openModal(dateStr, item) {
        editingId = item ? item.id : null;

        $('modalEyebrow').textContent = item ? 'EDIT YOUR CONTENT' : 'ADD TO YOUR CALENDAR';
        $('modalTitle').textContent = item ? 'Edit content' : 'Create new content';
        $('deleteBtn').classList.toggle('hidden', !item);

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
    $('uploadBtn').addEventListener('click', () => fArtwork.click());
    removeArtBtn.addEventListener('click', () => { fArtwork.value = ''; setArtwork(null); });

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

        if (editingId) {
            const item = items.find(i => i.id === editingId);
            Object.assign(item, data);
        } else {
            items.push({ id: String(Date.now()) + Math.random().toString(36).slice(2, 6), ...data });
        }

        if (!persist()) return;

        // jump to the saved month so the new card is visible
        const d = new Date(`${data.date}T00:00:00`);
        viewYear = d.getFullYear();
        viewMonth = d.getMonth();

        closeModal();
        renderAll();
    });

    fTitle.addEventListener('input', () => fTitle.classList.remove('invalid'));

    $('deleteBtn').addEventListener('click', () => {
        const item = items.find(i => i.id === editingId);
        if (!item) return;
        if (!confirm(`Delete "${item.title}"?`)) return;
        items = items.filter(i => i.id !== editingId);
        persist();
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
            box.textContent = 'Channel totals will appear when you add content.';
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
        $('addGoalBtn').classList.toggle('hidden', !draftGoals || draftGoals.length >= 8);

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
        settings.currency = e.target.value;
        persist();
    });

    $('budgetInput').addEventListener('focus', (e) => e.target.select());
    $('budgetInput').addEventListener('change', (e) => {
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
        if (draftGoals) finishGoals();
        else draftGoals = goals().map(name => ({ orig: name, name }));
        renderAll();
    });

    $('addGoalBtn').addEventListener('click', () => {
        if (!draftGoals || draftGoals.length >= 8) return;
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
            body.appendChild(el('span', 'note-date',
                new Date(note.at).toLocaleString('en-US', {
                    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'
                })));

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

            row.append(body, del);
            list.appendChild(row);
        });

        const approval = settings.approval[monthKey()];
        $('approveForm').classList.toggle('hidden', !!approval);
        $('approvedBox').classList.toggle('hidden', !approval);
        if (approval) {
            $('approvedText').textContent = `${approval.name} (${approval.email}) on ` +
                new Date(approval.at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
        }
    }

    $('addFeedbackBtn').addEventListener('click', () => {
        const box = $('feedbackText');
        const text = box.value.trim();
        if (!text) { box.focus(); return; }
        const key = monthKey();
        settings.notes[key] = settings.notes[key] || [];
        settings.notes[key].push({ id: String(Date.now()), text, at: new Date().toISOString() });
        if (!persist()) return;
        box.value = '';
        renderFeedback();
        refreshIcons();
    });

    $('approveForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const nameEl = $('approveName');
        const emailEl = $('approveEmail');
        const name = nameEl.value.trim();
        const email = emailEl.value.trim();
        const error = $('approveError');

        nameEl.classList.toggle('invalid', !name);
        emailEl.classList.remove('invalid');

        if (!name || !email) {
            error.textContent = 'Please enter your full name and email address.';
            if (!email) emailEl.classList.add('invalid');
            return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            error.textContent = 'Please enter a valid email address.';
            emailEl.classList.add('invalid');
            return;
        }
        error.textContent = '';
        settings.approval[monthKey()] = { name, email, at: new Date().toISOString() };
        if (!persist()) return;
        nameEl.value = '';
        emailEl.value = '';
        renderFeedback();
        refreshIcons();
    });

    $('revokeBtn').addEventListener('click', () => {
        if (!confirm('Remove the approval for this month?')) return;
        delete settings.approval[monthKey()];
        persist();
        renderFeedback();
        refreshIcons();
    });

    // ===== INIT =====
    renderAll();
});