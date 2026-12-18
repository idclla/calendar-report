/* calendar.js */

// ===== ERROR BANNER =====
// If anything breaks, the reason is shown at the bottom of the page
// instead of the calendar silently going blank.
(function installErrorBanner() {
    function show(msg) {
        let box = document.getElementById('calErrorBanner');
        if (!box) {
            box = document.createElement('div');
            box.id = 'calErrorBanner';
            box.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:99999;padding:12px 16px;' +
                'border-radius:10px;background:#a8161f;color:#fff;font:600 12px/1.5 sans-serif;' +
                'box-shadow:0 8px 24px rgba(0,0,0,.3);white-space:pre-wrap;word-break:break-word';
            box.addEventListener('click', () => box.remove());
            (document.body || document.documentElement).appendChild(box);
        }
        box.textContent = 'Calendar error (click to dismiss):\n' + msg;
    }

    window.__calError = show;

    window.addEventListener('error', (e) => {
        if (e.target && e.target !== window && e.target.tagName === 'SCRIPT') {
            show('Could not load script: ' + (e.target.getAttribute('src') || ''));
            return;
        }

        // "Script error." with no file is the browser hiding an error from a script on another site
        // (the icon library or the optional chat widget). It says nothing useful, so only log it.
        if (e.message === 'Script error.' && !e.filename) {
            console.warn('A script from another site reported an error (details hidden by the browser).');
            return;
        }

        const file = String(e.filename || '').split('/').pop();
        show(`${e.message}${file ? ` (${file}:${e.lineno})` : ''}`);
    }, true);

    window.addEventListener('unhandledrejection', (e) => {
        show(String((e.reason && e.reason.message) || e.reason || 'Unknown error'));
    });
})();

// Load the AI Chat widget (works in light mode only).
// If it is missing or fails, the calendar still works.
import('./ai-chat.js')
    .then((mod) => { if (mod && mod.AIWidget) new mod.AIWidget(); })
    .catch((err) => console.warn('AI chat widget unavailable:', err));

document.addEventListener('DOMContentLoaded', () => {
    // A missing element never crashes the page: it gets a harmless stand-in.
    const $ = (id) => {
        const found = document.getElementById(id);
        if (found) return found;
        console.warn(`calendar.html is missing #${id}`);
        return document.createElement('select');
    };

    // ===== WHO IS HERE, AND WHOSE CALENDAR IS THIS =====
    const LOGIN_URL = '../login/login.html';
    const DASHBOARD_URL = '../Dashboard/dashboard.html';
    const ROLE_LABEL = { pm: 'Account Manager', exec: 'Executive', client: 'Client' };

    if (typeof Auth === 'undefined') {
        document.body.innerHTML = '<p style="padding:24px;font-family:sans-serif">auth.js is not loaded. Add ../accounts.js and ../auth.js to calendar.html.</p>';
        return;
    }
    // Clients have their own page (Client/client.html). This page is for Account Managers and executives.
    const me = Auth.requireRole(['pm', 'exec'], LOGIN_URL);
    if (!me) return;

    // PMs and executives choose a client's calendar with ?client=ID.
    const params = new URLSearchParams(window.location.search);
    const clientId = Number(params.get('client'));
    let client = Auth.load().clients.find(c => c.id === clientId);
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
    const GOALS_KEY = 'onepoint-content-goals:' + clientId;   // goals the client sets on their portal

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
    const fCta = $('fCta');
    const fBudgetCur = $('fBudgetCur');
    const fArtwork = $('fArtwork');
    const channelList = $('channelList');
    const channelCount = $('channelCount');
    const hashtagList = $('hashtagList');
    const hashtagCount = $('hashtagCount');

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
    let draftHashtags = new Set();
    let draftBudgets = {};   // { "Facebook": 100, "Instagram": 50 }
    let draggedId = null;
    const expandedDays = new Set();

    let items = load(STORAGE_KEY, []);
    let settings = load(SETTINGS_KEY, { theme: {}, tagline: {}, customChannels: [], customHashtags: [] });
    if (!Array.isArray(settings.customChannels)) settings.customChannels = [];
    if (!Array.isArray(settings.customHashtags)) settings.customHashtags = [];
    if (!Array.isArray(settings.hiddenChannels)) settings.hiddenChannels = [];
    if (!Array.isArray(settings.hiddenHashtags)) settings.hiddenHashtags = [];
    settings.theme = settings.theme || {};
    settings.tagline = settings.tagline || {};
    settings.budget = settings.budget || {};
    settings.notes = settings.notes || {};
    settings.approval = settings.approval || {};
    settings.open = settings.open || {};
    if (!settings.currency || settings.currency === 'AUD') settings.currency = 'A$';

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
    function allHashtags() {
        const used = items.flatMap(i => Array.isArray(i.hashtags) ? i.hashtags : []);
        return [...new Set([...settings.customHashtags, ...used])];
    }
    // What the pickers in the content form show: everything except removed items.
    // Anything already selected on the post being edited is always kept visible.
    function pickerChannels() {
        const hidden = new Set(settings.hiddenChannels.map(c => c.toLowerCase()));
        const list = allChannels().filter(c => !hidden.has(c.toLowerCase()));
        draftChannels.forEach(c => { if (!list.includes(c)) list.push(c); });
        return list;
    }
    function pickerHashtags() {
        const hidden = new Set(settings.hiddenHashtags.map(h => h.toLowerCase()));
        const list = allHashtags().filter(h => !hidden.has(h.toLowerCase()));
        draftHashtags.forEach(h => { if (!list.includes(h)) list.push(h); });
        return list;
    }
    function saveSettingsOnly() {
        try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { }
    }
    function removeChannel(name) {
        const low = name.toLowerCase();
        settings.customChannels = settings.customChannels.filter(c => c.toLowerCase() !== low);
        if (!settings.hiddenChannels.some(c => c.toLowerCase() === low)) settings.hiddenChannels.push(name);
        draftChannels.delete(name);
        saveSettingsOnly();
    }
    function removeHashtag(tag) {
        const low = tag.toLowerCase();
        settings.customHashtags = settings.customHashtags.filter(h => h.toLowerCase() !== low);
        if (!settings.hiddenHashtags.some(h => h.toLowerCase() === low)) settings.hiddenHashtags.push(tag);
        if (draftHashtags.has(tag)) syncCaptionHashtag(tag, false);
        draftHashtags.delete(tag);
        saveSettingsOnly();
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
        try {
            if (window.lucide) window.lucide.createIcons();
        } catch (e) {
            console.warn('Icons could not be drawn:', e);
        }
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    // ===== CHANNEL ICONS + COPY CAPTION =====
    const S = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';

    const F = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">';

    const CHANNEL_ICONS = {
        facebook: F + '<path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>',
        instagram: F + '<path fill-rule="evenodd" d="M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zm5 5.2a4.8 4.8 0 1 0 0 9.6 4.8 4.8 0 0 0 0-9.6zm0 2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6zm5.4-3.6a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2z"/></svg>',
        linkedin: F + '<path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>',
        youtube: F + '<path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>',
        tiktok: F + '<path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/></svg>',
        threads: F + '<path d="M12.186 24h-.007c-3.581-.024-6.334-1.205-8.184-3.509C2.35 18.44 1.5 15.586 1.472 12.01v-.017c.03-3.579.879-6.43 2.525-8.482C5.845 1.205 8.6.024 12.18 0h.014c2.746.02 5.043.725 6.826 2.098 1.677 1.29 2.858 3.13 3.509 5.467l-2.04.569c-1.104-3.96-3.898-5.984-8.304-6.015-2.91.022-5.11.936-6.54 2.717C4.307 6.504 3.616 8.914 3.589 12c.027 3.086.718 5.496 2.057 7.164 1.43 1.783 3.631 2.698 6.54 2.717 2.623-.02 4.358-.631 5.8-2.045 1.647-1.613 1.618-3.593 1.09-4.798-.31-.71-.873-1.3-1.634-1.75-.192 1.352-.622 2.446-1.284 3.272-.886 1.102-2.14 1.704-3.73 1.79-1.202.065-2.361-.218-3.259-.801-1.063-.689-1.685-1.74-1.752-2.964-.065-1.19.408-2.285 1.33-3.082.88-.76 2.119-1.207 3.583-1.291a13.853 13.853 0 0 1 3.02.142c-.126-.742-.375-1.332-.75-1.757-.513-.586-1.308-.883-2.359-.89h-.029c-.844 0-1.992.232-2.721 1.32L7.734 7.847c.98-1.454 2.568-2.256 4.478-2.256h.044c3.194.02 5.097 1.975 5.287 5.388.108.046.216.094.321.142 1.49.7 2.58 1.761 3.154 3.07.797 1.82.871 4.79-1.548 7.158-1.85 1.81-4.094 2.628-7.277 2.65Zm1.003-11.69c-.242 0-.487.007-.739.021-1.836.103-2.98.946-2.916 2.143.067 1.256 1.452 1.839 2.784 1.767 1.224-.065 2.818-.543 3.086-3.71a10.5 10.5 0 0 0-2.215-.221z"/></svg>',
        x: F + '<path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"/></svg>'
    };

    // Aliases so common short names and variants find the right icon.
    const CHANNEL_KEYS = {
        'x (twitter)': 'x', 'twitter': 'x', 'x': 'x',
        'fb': 'facebook', 'ig': 'instagram', 'insta': 'instagram',
        'yt': 'youtube', 'linked in': 'linkedin', 'tik tok': 'tiktok'
    };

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
.card-copy.copied::after{background:#1a8f3c}
.channel-chip .chip-x{display:inline-block;margin-left:8px;font-size:15px;line-height:1;opacity:.5;cursor:pointer;border-radius:50%}
.channel-chip .chip-x:hover,.channel-chip .chip-x:focus-visible{opacity:1;color:#d4202c;outline:none}
html[data-theme="dark"] .channel-chip .chip-x:hover,html[data-theme="dark"] .channel-chip .chip-x:focus-visible{color:#FF7180}`;
        document.head.appendChild(s);
    })();

    // "Facebook Page", "Instagram Reels", "YouTube Shorts" etc. resolve to the real icon.
    function resolveChannelKey(name) {
        const lower = String(name).trim().toLowerCase();
        if (CHANNEL_KEYS[lower]) return CHANNEL_KEYS[lower];
        if (CHANNEL_ICONS[lower]) return lower;
        return Object.keys(CHANNEL_ICONS).find(k => k.length >= 4 && lower.includes(k)) || null;
    }

    function channelIcon(name) {
        const key = resolveChannelKey(name);
        const span = el('span', 'ch-icon');

        span.title = name;
        span.setAttribute('aria-label', name);

        if (key) {
            span.innerHTML = CHANNEL_ICONS[key];
            span.style.color = CHANNEL_COLORS[key];
            span.dataset.brand = key;
        } else {
            // Unknown channel: show its initial.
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

    function normalizePostCurrency(c) {
        return c === '₱' || c === 'PHP' ? '₱' : 'A$';
    }

    function postCurrencyOf(item, fallbackCur) {
        const c = item && item.budgetCurrency;
        if (!c) return fallbackCur;
        return c === 'AUD' ? 'A$' : c;
    }

    function allocatedSummary(posts, fallbackCur) {
        const totals = new Map();
        posts.forEach(i => {
            const amt = Number(i.budget) || 0;
            if (!amt) return;
            const c = postCurrencyOf(i, fallbackCur);
            totals.set(c, (totals.get(c) || 0) + amt);
        });
        return [...totals.entries()].map(([c, amt]) => `${c}${money(amt)}`).join(' + ');
    }

    function syncBudgetCurrency(item) {
        fBudgetCur.value = item && item.budgetCurrency ? normalizePostCurrency(item.budgetCurrency) : 'A$';
    }

    fCta.addEventListener('input', () => fCta.classList.remove('invalid'));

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
    const clientLogo = document.getElementById('calClientLogo');

    function renderClientHeader() {
        if (eyebrow) eyebrow.textContent = `CONTENT PLANNER · ${client.name.toUpperCase()}`;
        if (!clientLogo) return;

        clientLogo.innerHTML = '';
        if (client.logo) {
            clientLogo.classList.add('has-logo');
            clientLogo.setAttribute('aria-hidden', 'false');
            const img = document.createElement('img');
            img.src = client.logo;
            img.alt = `${client.name} logo`;
            clientLogo.appendChild(img);
        } else {
            clientLogo.classList.remove('has-logo');
            clientLogo.setAttribute('aria-hidden', 'true');
            clientLogo.textContent = (client.name || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
        }
    }

    renderClientHeader();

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
            const hay = `${item.title} ${item.caption} ${(item.channels || []).join(' ')} ${(item.hashtags || []).join(' ')}`.toLowerCase();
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

        // Display caption preview inside the calendar card.
        if (item.caption && item.caption.trim() && !compact) {
            const caption = el('span', 'card-caption', item.caption.trim());
            caption.title = item.caption.trim();
            card.appendChild(caption);
        }

        const meta = el('div', 'card-meta');
        const left = el('div');
        left.style.minWidth = '0';

        // Display post time.
        left.appendChild(el('span', 'card-time', formatTime(item.time)));

        // Restore selected social media channel icons.
        // Show up to 4 icons, then +N for additional channels.
        const ch = item.channels || [];

        if (ch.length) {
            const wrap = el('span', 'card-ch-icons');

            ch.slice(0, 4).forEach(name => {
                wrap.appendChild(channelIcon(name));
            });

            if (ch.length > 4) {
                wrap.appendChild(el('span', 'ch-more', `+${ch.length - 4}`));
            }

            left.appendChild(wrap);
        }

        // Show only ONE A$ indicator when this individual post has a budget.
        if (Number(item.budget) > 0) {
            const budgetIndicator = el('span', 'card-budget-indicator', 'A$');
            budgetIndicator.title = 'This post has an allocated budget';
            left.appendChild(budgetIndicator);
        }

        // Caption / artwork status sits at the top right of the card.
        const chips = el('div', 'chips card-status');

        chips.appendChild(
            el('b', 'chip ' + (s.hasCaption ? 'ok' : 'need'),
                s.hasCaption ? 'C✓' : 'C')
        );

        chips.appendChild(
            el('b', 'chip ' + (s.hasArt ? 'ok' : 'need'),
                s.hasArt ? 'A✓' : 'A')
        );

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
                e.stopPropagation();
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

                document.querySelectorAll('.drop-target')
                    .forEach(c => c.classList.remove('drop-target'));
            });
        }

        return card;
    }


    // ===== CALENDAR =====
    // Draws the cells of ONE month into a container.
    // stacked = true is used by the 3-month campaign view.
    function buildMonthCells(year, month, container, visible, todayStr, stacked) {
        const firstDay = new Date(year, month, 1).getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const totalCells = Math.ceil((firstDay + daysInMonth) / 7) * 7;

        for (let i = 0; i < totalCells; i++) {
            const date = new Date(year, month, i - firstDay + 1);
            const dateStr = toDateStr(date);
            const inMonth = date.getMonth() === month;
            const dow = date.getDay();

            // In the stacked view, days from other months stay empty
            // so no post is shown twice.
            if (stacked && !inMonth) {
                container.appendChild(el('div', 'day-cell muted'));
                continue;
            }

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
            const collapsed = dayItems.length > MAX_SHOWN && !expandedDays.has(dateStr);
            const shown = collapsed ? dayItems.slice(0, MAX_SHOWN) : dayItems;
            const compactDay = dayItems.length >= 4 && !expandedDays.has(dateStr);

            shown.forEach(it => {
                events.appendChild(buildCard(it, compactDay));
            });

            if (collapsed) {
                const more = el('button', 'more-btn', `Show ${dayItems.length - shown.length} more`);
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

            container.appendChild(cell);
        }
    }

    function renderCalendar() {
        calendarDays.innerHTML = '';

        const todayStr = toDateStr(today);
        const visible = items.filter(matches);
        const start = campaignStart();
        const stacked = campaignMode && !!start;

        calendarDays.classList.toggle('campaign-stack', stacked);

        if (stacked) {
            const [sy, sm] = start.split('-').map(Number);
            monthYear.textContent = campaignRangeLabel(start);

            for (let i = 0; i < 3; i++) {
                const d = new Date(sy, sm - 1 + i, 1);
                const block = el('section', 'cm-block');

                block.appendChild(el('h3', 'cm-head',
                    `${d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })} · Month ${i + 1} of 3`));

                const grid = el('div', 'cm-grid');
                buildMonthCells(d.getFullYear(), d.getMonth(), grid, visible, todayStr, true);

                block.appendChild(grid);
                calendarDays.appendChild(block);
            }
        } else {
            monthYear.textContent = monthLabel();
            buildMonthCells(viewYear, viewMonth, calendarDays, visible, todayStr, false);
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

    // ===== CLIENT GOALS (read-only: the client sets them on their own page) =====
    function renderMonthGoals() {
        const box = document.getElementById('monthGoals');
        if (!box) return;   // calendar.html doesn't have the goals section yet

        try {
            const saved = (load(GOALS_KEY, {})[monthKey()] || [])
                .map(g => String(g || '').trim())
                .filter(Boolean);

            box.innerHTML = '';

            const head = el('div', 'mg-head');
            head.append(
                el('span', 'mg-label', 'Client goals'),
                el('span', 'mg-sub', `${monthLabel()} · set by the client`)
            );
            box.appendChild(head);

            if (!saved.length) {
                box.appendChild(el('p', 'mg-empty', 'The client hasn’t set goals for this month yet.'));
                return;
            }

            const row = el('div', 'mg-row');
            saved.forEach((g, i) => {
                const item = el('p', 'mg-goal');
                item.append(el('span', 'mg-num', String(i + 1)), document.createTextNode(g));
                row.appendChild(item);
            });
            box.appendChild(row);
        } catch (err) {
            // Goals are an extra: if anything goes wrong here, the calendar must keep working.
            console.warn('Client goals could not be shown:', err);
        }
    }

    // ===== RENDER ALL =====
    function renderAll() {
        renderStats();

        $('themeMonth').textContent = monthLabel();
        $('campaignTheme').value = settings.theme[monthKey()] || '';
        $('tagline').value = settings.tagline[monthKey()] || '';
        renderMonthGoals();
        renderCampaignStrip();

        calendarView.classList.toggle('hidden', view !== 'calendar');
        listView.classList.toggle('hidden', view !== 'list');

        if (view === 'calendar') renderCalendar();
        else renderList();

        fillFilters();
        renderOverview();

        // The review bar comes from another file. If it fails, the calendar still shows.
        try {
            if (window.ReviewBar) {
                ReviewBar.render($('reviewBar'), {
                    clientId,
                    month: monthKey(),
                    items,
                    me,
                    onChange: renderAll
                });
            }
        } catch (err) {
            console.error('Review bar failed:', err);
        }

        refreshIcons();
    }

    // ===== NAVIGATION =====
    $('prevMonth').addEventListener('click', () => {
        campaignMode = false;
        viewMonth--;

        if (viewMonth < 0) {
            viewMonth = 11;
            viewYear--;
        }

        renderAll();
    });

    $('nextMonth').addEventListener('click', () => {
        campaignMode = false;
        viewMonth++;

        if (viewMonth > 11) {
            viewMonth = 0;
            viewYear++;
        }

        renderAll();
    });

    $('todayBtn').addEventListener('click', () => {
        campaignMode = false;
        viewYear = today.getFullYear();
        viewMonth = today.getMonth();

        // Switch to List view's month, or Calendar view's grid, then find today's cell.
        renderAll();

        const cell = document.querySelector('.day-cell.today');
        if (!cell) return;   // List view has no day cells

        cell.scrollIntoView({ behavior: 'smooth', block: 'center' });

        cell.classList.remove('today-flash');
        void cell.offsetWidth;   // restart the animation if clicked again
        cell.classList.add('today-flash');
        setTimeout(() => cell.classList.remove('today-flash'), 1600);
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
                campaignMode = false;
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

    // ===== 3 MONTH CAMPAIGN =====
    const campaignBtn = $('campaignBtn');
    const campaignStrip = $('campaignStrip');
    let campaignMode = !!campaignStart();   // true = show all 3 months stacked

    function campaignStart() {
        const s = settings.campaign && settings.campaign.start;
        return /^\d{4}-\d{2}$/.test(s || '') ? s : null;
    }

    // 0, 1 or 2 when (y, m) is inside the campaign. m is 0 to 11.
    function campaignIndex(startKey, y, m) {
        const [sy, sm] = startKey.split('-').map(Number);
        return (y * 12 + m) - (sy * 12 + sm - 1);
    }

    function campaignRangeLabel(startKey) {
        const [sy, sm] = startKey.split('-').map(Number);
        const first = new Date(sy, sm - 1, 1);
        const last = new Date(sy, sm + 1, 1);
        const a = first.toLocaleDateString('en-US', { month: 'short' });
        const b = last.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
        return first.getFullYear() === last.getFullYear()
            ? `${a} – ${b}`
            : `${a} ${first.getFullYear()} – ${b}`;
    }

    function setCampaign(startKey) {
        if (startKey) settings.campaign = { start: startKey };
        else delete settings.campaign;
        campaignMode = !!startKey;   // picking a month shows all 3 months
        saveSettingsOnly();
    }

    function renderCampaignStrip() {
        const start = campaignStart();

        campaignStrip.innerHTML = '';
        campaignStrip.classList.toggle('hidden', !start);
        campaignBtn.classList.toggle('active', !!start);
        if (!start) return;

        const idx = campaignIndex(start, viewYear, viewMonth);
        const inside = idx >= 0 && idx < 3;

        const segs = el('span', 'cs-segs');
        for (let i = 0; i < 3; i++) {
            segs.appendChild(el('span', 'cs-seg' + ((campaignMode || (inside && i === idx)) ? ' on' : '')));
        }

        campaignStrip.append(
            el('strong', 'cs-badge', '3-MONTH CAMPAIGN'),
            segs,
            el('span', 'cs-text', campaignMode
                ? `Showing all 3 months · ${campaignRangeLabel(start)}`
                : inside
                    ? `Month ${idx + 1} of 3 · ${campaignRangeLabel(start)}`
                    : `Runs ${campaignRangeLabel(start)}`),
            el('span', 'spacer')
        );

        const toggle = el('button', 'cs-link', campaignMode ? 'View single month' : 'View all 3 months');
        toggle.type = 'button';
        toggle.addEventListener('click', () => {
            campaignMode = !campaignMode;

            // Leaving the 3-month view: land on the campaign's first month if needed.
            if (!campaignMode && !inside) {
                const [sy, sm] = start.split('-').map(Number);
                viewYear = sy;
                viewMonth = sm - 1;
            }

            renderAll();
        });
        campaignStrip.appendChild(toggle);

        if (canEdit) {
            const change = el('button', 'cs-link', 'Change');
            change.type = 'button';
            change.addEventListener('click', openCampaignPicker);

            const clear = el('button', 'cs-link danger', 'Clear');
            clear.type = 'button';
            clear.addEventListener('click', () => {
                if (!confirm('Clear the 3-month campaign?')) return;
                setCampaign(null);
                renderAll();
            });

            campaignStrip.append(change, clear);
        }
    }

    function openCampaignPicker() {
        if (!canEdit) return;

        const current = campaignStart();
        let pickYear = current ? Number(current.slice(0, 4)) : viewYear;

        const overlay = el('div', 'modal-overlay show');
        overlay.innerHTML = `
            <div class="modal campaign-modal" role="dialog" aria-modal="true" aria-labelledby="cpTitle" style="max-width:640px">
                <div class="modal-head">
                    <div>
                        <span class="eyebrow">CAMPAIGN PLANNER</span>
                        <h2 id="cpTitle">Start your 3-month campaign</h2>
                    </div>
                    <button class="close-btn" type="button" data-x aria-label="Close"><i data-lucide="x"></i></button>
                </div>
                <div class="cp-body">
                    <p class="help top">Pick the month your campaign begins. It runs for that month and the next two.</p>
                    <div class="cp-year">
                        <button type="button" class="mp-nav" id="cpPrev" aria-label="Previous year"><i data-lucide="chevron-left"></i></button>
                        <strong id="cpYear"></strong>
                        <button type="button" class="mp-nav" id="cpNext" aria-label="Next year"><i data-lucide="chevron-right"></i></button>
                    </div>
                    <div class="cp-grid" id="cpGrid"></div>
                    <p class="cp-preview" id="cpPreview"></p>
                </div>
                <div class="modal-foot">
                    <button type="button" class="btn-danger hidden" id="cpClear"><i data-lucide="trash-2"></i> Clear campaign</button>
                    <div class="spacer"></div>
                    <button type="button" class="btn-outline" data-x>Cancel</button>
                </div>
            </div>`;

        document.body.appendChild(overlay);

        const grid = overlay.querySelector('#cpGrid');
        const preview = overlay.querySelector('#cpPreview');
        const clearBtn = overlay.querySelector('#cpClear');

        const defaultPreview = () => {
            preview.textContent = current
                ? `Current campaign: ${campaignRangeLabel(current)}`
                : 'Hover a month to preview the 3 months.';
        };

        const close = () => {
            overlay.remove();
            document.removeEventListener('keydown', onKey);
        };

        const onKey = (e) => { if (e.key === 'Escape') close(); };
        document.addEventListener('keydown', onKey);

        overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
        overlay.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', close));

        clearBtn.classList.toggle('hidden', !current);
        clearBtn.addEventListener('click', () => {
            setCampaign(null);
            close();
            renderAll();
        });

        function draw() {
            overlay.querySelector('#cpYear').textContent = pickYear;
            grid.innerHTML = '';

            const buttons = [];

            for (let m = 0; m < 12; m++) {
                const key = `${pickYear}-${pad(m + 1)}`;
                const name = new Date(2000, m, 1).toLocaleDateString('en-US', { month: 'long' });

                const inCurrent = current && campaignIndex(current, pickYear, m) >= 0 && campaignIndex(current, pickYear, m) < 3;
                const isStart = current === key;

                const btn = el('button',
                    'cp-month' +
                    (inCurrent ? ' in-campaign' : '') +
                    (isStart ? ' is-start' : '') +
                    (monthHasContent(pickYear, m) ? ' has' : ''),
                    name
                );
                btn.type = 'button';
                btn.setAttribute('aria-label', `Start campaign in ${name} ${pickYear}`);

                const showPreview = () => {
                    buttons.forEach((b, j) => b.classList.toggle('preview', j >= m && j <= m + 2));
                    preview.textContent = `Campaign: ${campaignRangeLabel(key)}`;
                };
                const hidePreview = () => {
                    buttons.forEach(b => b.classList.remove('preview'));
                    defaultPreview();
                };

                btn.addEventListener('mouseenter', showPreview);
                btn.addEventListener('focus', showPreview);
                btn.addEventListener('mouseleave', hidePreview);
                btn.addEventListener('blur', hidePreview);

                btn.addEventListener('click', () => {
                    setCampaign(key);
                    viewYear = pickYear;
                    viewMonth = m;
                    close();
                    renderAll();
                });

                buttons.push(btn);
                grid.appendChild(btn);
            }

            defaultPreview();
            refreshIcons();
        }

        overlay.querySelector('#cpPrev').addEventListener('click', () => { pickYear--; draw(); });
        overlay.querySelector('#cpNext').addEventListener('click', () => { pickYear++; draw(); });

        draw();
        const first = grid.querySelector('.is-start') || grid.querySelector('.cp-month');
        if (first) first.focus();
    }

    campaignBtn.addEventListener('click', openCampaignPicker);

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
    let addingHashtag = false;

    function renderChipPicker({
        container,
        countEl,
        options,
        selectedSet,
        isAdding,
        setAdding,
        addChipLabel,
        placeholder,
        inputAriaLabel,
        iconMode,
        onAdd,
        onToggle,
        onRemove
    }) {
        if (!container || !countEl) return;
        container.innerHTML = '';

        const redraw = () => renderChipPicker({
            container, countEl, options, selectedSet, isAdding, setAdding,
            addChipLabel, placeholder, inputAriaLabel, iconMode, onAdd, onToggle, onRemove
        });
        const updateCount = () => {
            countEl.textContent = `${selectedSet.size} selected`;
        };

        options().forEach(name => {
            const chip = el('button',
                'channel-chip' + (selectedSet.has(name) ? ' on' : '')
            );

            chip.type = 'button';
            chip.setAttribute('aria-pressed', String(selectedSet.has(name)));

            if (iconMode) {
                chip.classList.add('icon-chip');
                chip.dataset.tip = name;
                chip.setAttribute('aria-label', name);
                chip.appendChild(channelIcon(name));
            } else {
                chip.appendChild(el('span', 'chip-label', name));
            }

            if (typeof onRemove === 'function') {
                const x = el('span', 'chip-x', '×');
                x.setAttribute('role', 'button');
                x.tabIndex = 0;
                x.title = `Remove ${name}`;
                x.setAttribute('aria-label', `Remove ${name}`);

                const doRemove = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onRemove(name);
                    redraw();
                };

                x.addEventListener('click', doRemove);
                x.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' || e.key === ' ') doRemove(e);
                });

                chip.appendChild(x);
            }

            chip.addEventListener('click', () => {
                const nowSelected = !selectedSet.has(name);
                if (nowSelected) {
                    selectedSet.add(name);
                } else {
                    selectedSet.delete(name);
                }

                chip.classList.toggle('on', nowSelected);
                chip.setAttribute('aria-pressed', String(nowSelected));
                updateCount();
                if (typeof onToggle === 'function') onToggle(name, nowSelected);
            });

            container.appendChild(chip);
        });

        // The last item is either the add chip or the inline box.
        if (isAdding()) {
            const wrap = el('span', 'channel-add-inline');

            const input = document.createElement('input');
            input.type = 'text';
            input.placeholder = placeholder;
            input.maxLength = 40;
            input.setAttribute('aria-label', inputAriaLabel);

            const add = el('button', 'channel-chip on', 'Add');
            add.type = 'button';

            const cancel = el('button', 'channel-chip', 'Cancel');
            cancel.type = 'button';

            const submit = () => {
                if (onAdd(input.value)) setAdding(false);
                redraw();
            };

            add.addEventListener('click', submit);

            cancel.addEventListener('click', () => {
                setAdding(false);
                redraw();
            });

            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    submit();
                }

                if (e.key === 'Escape') {
                    e.stopPropagation();
                    setAdding(false);
                    redraw();
                }
            });

            wrap.append(input, add, cancel);
            container.appendChild(wrap);
            input.focus();
        } else {
            const addChip = el('button', 'channel-chip add', addChipLabel);
            addChip.type = 'button';

            addChip.addEventListener('click', () => {
                setAdding(true);
                redraw();
            });

            container.appendChild(addChip);
        }

        updateCount();
    }

    // ===== PER-CHANNEL BUDGETS =====
    function currentBudgetTotal() {
        return [...draftChannels].reduce((s, n) => s + (Number(draftBudgets[n]) || 0), 0);
    }

    function updateBudgetTotal() {
        $('budgetTotal').textContent = `${fBudgetCur.value}${money(currentBudgetTotal())}`;
    }

    function renderChannelBudgets() {
        const box = $('channelBudgets');
        box.innerHTML = '';

        const names = [...draftChannels];

        if (!names.length) {
            box.appendChild(el('p', 'help', 'Select a channel above to give it a budget.'));
        }

        names.forEach(name => {
            const row = el('div', 'cb-row');

            const label = el('span', 'cb-name');
            label.append(channelIcon(name), el('span', '', name));

            const wrap = el('div', 'money-input');
            const cur = el('span', '', fBudgetCur.value);
            const input = document.createElement('input');
            input.type = 'text';
            input.inputMode = 'decimal';
            input.placeholder = '0';
            input.setAttribute('aria-label', `${name} budget`);
            input.value = draftBudgets[name] ? money(draftBudgets[name]) : '';

            input.addEventListener('focus', () => input.select());
            input.addEventListener('input', () => {
                draftBudgets[name] = parseBudget(input.value);
                updateBudgetTotal();
            });
            input.addEventListener('blur', () => {
                const n = parseBudget(input.value);
                input.value = n ? money(n) : '';
            });

            wrap.append(cur, input);
            row.append(label, wrap);
            box.appendChild(row);
        });

        updateBudgetTotal();
    }

    fBudgetCur.addEventListener('change', renderChannelBudgets);

    function renderChannelPicker() {
        renderChipPicker({
            container: channelList,
            countEl: channelCount,
            options: pickerChannels,
            selectedSet: draftChannels,
            isAdding: () => addingChannel,
            setAdding: (v) => { addingChannel = v; },
            addChipLabel: '+ Add channel',
            placeholder: 'Channel name',
            inputAriaLabel: 'New channel name',
            iconMode: true,
            onAdd: (v) => { const ok = addCustomChannel(v); renderChannelBudgets(); return ok; },
            onToggle: () => renderChannelBudgets(),
            onRemove: (n) => { removeChannel(n); delete draftBudgets[n]; renderChannelBudgets(); }
        });
        renderChannelBudgets();
    }

    function renderHashtagPicker() {
        renderChipPicker({
            container: hashtagList,
            countEl: hashtagCount,
            options: pickerHashtags,
            selectedSet: draftHashtags,
            isAdding: () => addingHashtag,
            setAdding: (v) => { addingHashtag = v; },
            addChipLabel: '+ Add a new hashtag',
            placeholder: '#hashtag',
            inputAriaLabel: 'New hashtag',
            onAdd: addCustomHashtags,
            onToggle: (tag, selected) => syncCaptionHashtag(tag, selected),
            onRemove: removeHashtag
        });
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
        fVideo.value = item ? (item.videoUrl || '') : '';

        fVideo.classList.remove('invalid');
        fCta.value = item ? (item.ctaUrl || '') : '';
        fCta.classList.remove('invalid');
        syncBudgetCurrency(item);

        draftChannels = new Set(item ? item.channels : ['Facebook', 'Instagram']);

        // Old posts with one budget: move it onto the first channel.
        draftBudgets = item
            ? (item.channelBudgets
                ? { ...item.channelBudgets }
                : (item.budget && item.channels && item.channels[0]
                    ? { [item.channels[0]]: item.budget } : {}))
            : {};

        addingChannel = false;
        renderChannelPicker();

        draftHashtags = new Set(item && Array.isArray(item.hashtags) ? item.hashtags : []);
        addingHashtag = false;
        renderHashtagPicker();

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

        // Typing a channel that was removed earlier brings it back.
        settings.hiddenChannels = settings.hiddenChannels.filter(c => c.toLowerCase() !== finalName.toLowerCase());
        saveSettingsOnly();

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

    // ===== ADD CUSTOM HASHTAGS =====
    function escapeRegExp(s) {
        return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    function syncCaptionHashtag(tag, added) {
        const raw = fCaption.value;
        const lines = raw.replace(/\r\n/g, '\n').split('\n');
        const isTagLine = (line) => {
            const trimmed = line.trim();
            return !!trimmed && trimmed.split(/\s+/).every(tok => /^#[^\s#]+$/.test(tok));
        };

        if (added) {
            const existsRe = new RegExp(`(^|\\s)${escapeRegExp(tag)}(?=\\s|$)`, 'i');
            if (existsRe.test(raw)) return;

            while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
            if (!lines.length) {
                fCaption.value = tag;
            } else if (isTagLine(lines[lines.length - 1])) {
                lines[lines.length - 1] = `${lines[lines.length - 1].trim()} ${tag}`;
                fCaption.value = lines.join('\n');
            } else {
                fCaption.value = `${lines.join('\n')}\n\n${tag}`;
            }
        } else {
            const removeRe = new RegExp(`(^|\\s)${escapeRegExp(tag)}(?=\\s|$)`, 'gi');
            for (let i = lines.length - 1; i >= 0; i--) {
                if (!lines[i].trim()) continue;
                if (isTagLine(lines[i])) {
                    lines[i] = lines[i].replace(removeRe, ' ').replace(/\s+/g, ' ').trim();
                }
                break;
            }
            while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
            fCaption.value = lines.join('\n');
        }
    }

    function normalizeHashtags(raw) {
        return String(raw || '')
            .split(/[\s,]+/)
            .map(t => t.replace(/^#+/, '').trim())
            .filter(Boolean)
            .map(t => '#' + t);
    }

    function addCustomHashtags(raw) {
        const tags = normalizeHashtags(raw);
        if (!tags.length) return false;

        let addedNew = false;
        tags.forEach(tag => {
            const existing = allHashtags().find(h => h.toLowerCase() === tag.toLowerCase());
            const finalTag = existing || tag;

            // Typing a hashtag that was removed earlier brings it back.
            settings.hiddenHashtags = settings.hiddenHashtags.filter(h => h.toLowerCase() !== finalTag.toLowerCase());
            addedNew = true;

            if (!existing) {
                settings.customHashtags.push(tag);
                addedNew = true;
            }
            draftHashtags.add(finalTag);
            syncCaptionHashtag(finalTag, true);
        });

        if (addedNew) {
            try {
                localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
            } catch (e) {
                // Saved with the post instead.
            }
        }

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

        if (file.size > 10 * 1024 * 1024) {
            alert('The maximum file size is 10 MB.');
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

        const ctaUrl = cleanVideoUrl(fCta.value);

        if (ctaUrl === null) {
            fCta.classList.add('invalid');
            fCta.focus();
            return;
        }

        // Only selected channels with an amount are saved.
        const channelBudgets = {};
        [...draftChannels].forEach(n => {
            if (draftBudgets[n] > 0) channelBudgets[n] = draftBudgets[n];
        });
        const budgetTotal = Object.values(channelBudgets).reduce((a, b) => a + b, 0);

        const data = {
            title,
            date: fDate.value,
            time: fTime.value,
            category: fCategory.value,
            goal: fGoal.value,
            channels: [...draftChannels],
            hashtags: [...draftHashtags],
            caption: fCaption.value.trim(),
            artwork: draftArtwork,
            budget: budgetTotal,
            channelBudgets,
            budgetCurrency: normalizePostCurrency(fBudgetCur.value),
            videoUrl,
            ctaUrl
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

        items = items.filter(i => i.id !== editingId);

        if (!persist()) return;

        announce('removed', item);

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
        if (e.key === Auth.KEY) {
            const latest = Auth.load().clients.find(c => c.id === clientId);
            if (latest) {
                client = latest;
                renderClientHeader();
            }
            return;
        }

        // The client edited their goals in another tab.
        if (e.key === GOALS_KEY) {
            renderMonthGoals();
            return;
        }

        if (e.key !== STORAGE_KEY && e.key !== APPROVAL_KEY && e.key !== SEEN_KEY) return;

        items = load(STORAGE_KEY, []);

        renderAll();

        if (modal.classList.contains('show')) {
            renderDiscussLink();
        }
    });

    // ===== MONTHLY OVERVIEW PANEL =====
    const overviewPanel = document.querySelector('[data-acc="overview"]');
    const overviewTrigger = $('openOverviewBtn');

    function setAccordion(acc, open) {
        acc.classList.toggle('open', open);
        acc.querySelector('.acc-head').setAttribute('aria-expanded', String(open));
        overviewTrigger.setAttribute('aria-expanded', String(open));
    }

    // Panel starts closed.
    setAccordion(overviewPanel, false);

    overviewTrigger.addEventListener('click', () => {
        setAccordion(overviewPanel, !overviewPanel.classList.contains('open'));
    });

    overviewPanel.querySelector('.acc-head').addEventListener('click', () => {
        setAccordion(overviewPanel, false);
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') setAccordion(overviewPanel, false);
    });

    overviewPanel.addEventListener('click', (e) => {
        if (e.target === overviewPanel) setAccordion(overviewPanel, false);
    });

    // Close the panel when clicking outside it.
    document.addEventListener('pointerdown', (e) => {
        if (
            overviewPanel.classList.contains('open') &&
            !overviewPanel.contains(e.target) &&
            !overviewTrigger.contains(e.target)
        ) {
            setAccordion(overviewPanel, false);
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
            (sum, i) => sum + (postCurrencyOf(i, settings.currency) === settings.currency ? (Number(i.budget) || 0) : 0),
            0
        );
        const allocatedText = allocatedSummary(month, settings.currency);

        const planned = settings.budget[monthKey()] || 0;
        const budgetNote = document.querySelector('.budget-text span');

        if (budgetNote) {
            budgetNote.textContent = allocatedText
                ? `Allocated to posts: ${allocatedText}` +
                (planned && allocated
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

    // ===== MONTH REPORT: PREVIEW, NAVIGATE, PRINT =====
    const rp = el('div', 'rp hidden');
    rp.id = 'reportPreview';
    rp.setAttribute('role', 'dialog');
    rp.setAttribute('aria-modal', 'true');
    rp.setAttribute('aria-label', 'Month report preview');
    rp.innerHTML = `
        <div class="rp-bar">
            <div class="rp-bar-left">
                <button class="rp-btn rp-icon" id="rpClose" type="button" aria-label="Close preview"><i data-lucide="x"></i></button>
                <div class="rp-bar-title"><strong>Month report</strong><span id="rpBarSub"></span></div>
            </div>
            <div class="rp-month-nav">
                <button class="rp-btn rp-icon" id="rpPrev" type="button" aria-label="Previous month"><i data-lucide="chevron-left"></i></button>
                <span id="rpMonthLabel"></span>
                <button class="rp-btn rp-icon" id="rpNext" type="button" aria-label="Next month"><i data-lucide="chevron-right"></i></button>
            </div>
            <div class="rp-bar-right">
                <button class="rp-btn rp-primary" id="rpPrint" type="button"><i data-lucide="printer"></i><span>Print / Save as PDF</span></button>
            </div>
        </div>
        <div class="rp-body">
            <nav class="rp-nav" id="rpNav" aria-label="Report sections"></nav>
            <div class="rp-scroll" id="rpScroll"><article class="rp-paper" id="rpPaper"></article></div>
        </div>`;
    document.body.appendChild(rp);

    const rpPaper = rp.querySelector('#rpPaper');
    const rpScroll = rp.querySelector('#rpScroll');
    const rpNav = rp.querySelector('#rpNav');
    let rpSections = [];

    // ----- small helpers -----
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
    const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

    function tally(list, keyFn) {
        const t = {};
        list.forEach(i => {
            [].concat(keyFn(i)).forEach(k => { if (k) t[k] = (t[k] || 0) + 1; });
        });
        return Object.entries(t).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    }

    function barChart(title, entries, withIcons) {
        const box = el('div', 'rp-card');
        box.appendChild(el('h4', '', title));

        if (!entries.length) {
            box.appendChild(el('p', 'rp-muted', 'Nothing to show yet.'));
            return box;
        }

        const max = Math.max(...entries.map(e => e[1]), 1);

        entries.forEach(([name, count]) => {
            const row = el('div', 'rp-bar-row');
            const label = el('span', 'rp-bar-label');
            if (withIcons) label.appendChild(channelIcon(name));
            label.appendChild(el('span', '', name));

            const track = el('span', 'rp-track');
            const fill = el('i', 'rp-fill');
            fill.style.width = `${(count / max) * 100}%`;
            track.appendChild(fill);

            row.append(label, track, el('b', '', String(count)));
            box.appendChild(row);
        });

        return box;
    }

    function goTo(id) {
        if (id === 'rp-cover') {
            rpScroll.scrollTo({ top: 0, behavior: 'smooth' });
            return;
        }
        const t = document.getElementById(id);
        if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // ----- highlight the section being read -----
    function updateSpy() {
        const top = rpScroll.getBoundingClientRect().top + 90;
        let cur = rpSections[0] && rpSections[0].id;

        rpSections.forEach(s => {
            const t = document.getElementById(s.id);
            if (t && t.getBoundingClientRect().top <= top) cur = s.id;
        });

        let curDay = null;
        rpPaper.querySelectorAll('.rp-day').forEach(d => {
            if (d.getBoundingClientRect().top <= top) curDay = d.id;
        });

        rpNav.querySelectorAll('.rp-nav-item').forEach(b => b.classList.toggle('active', b.dataset.target === cur));
        rpNav.querySelectorAll('.rp-nav-day').forEach(b => b.classList.toggle('active', b.dataset.target === curDay));
    }

    let spyQueued = false;
    rpScroll.addEventListener('scroll', () => {
        if (spyQueued) return;
        spyQueued = true;
        requestAnimationFrame(() => { spyQueued = false; updateSpy(); });
    });

    // ----- build the report -----
    function buildReport() {
        rpPaper.innerHTML = '';
        rpNav.innerHTML = '';
        rpSections = [];

        rp.querySelector('#rpMonthLabel').textContent = monthLabel();
        rp.querySelector('#rpBarSub').textContent = client.name;

        const key = monthKey();
        const cur = settings.currency;

        const month = items
            .filter(i => i.date.startsWith(key))
            .sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`));

        const total = month.length;
        const ready = month.filter(i => status(i).ready).length;
        const noCaption = month.filter(i => !status(i).hasCaption).length;
        const noArtwork = month.filter(i => !status(i).hasArt).length;

        const byDay = {};
        month.forEach(i => { (byDay[i.date] = byDay[i.date] || []).push(i); });
        const dayKeys = Object.keys(byDay).sort();

        const approval = loadApprovals()[key];
        const planned = Number(settings.budget[key]) || 0;
        const allocated = month.reduce((sum, i) => sum + (postCurrencyOf(i, cur) === cur ? (Number(i.budget) || 0) : 0), 0);
        const allocatedText = allocatedSummary(month, cur);
        const notes = settings.notes[key] || [];
        const theme = (settings.theme[key] || '').trim();
        const tagline = (settings.tagline[key] || '').trim();

        let secNo = 0;
        const section = (id, title, intro) => {
            const num = String(++secNo).padStart(2, '0');
            rpSections.push({ id, title, num });

            const sec = el('section', 'rp-sec');
            sec.id = id;

            const head = el('div', 'rp-sec-head');
            head.append(el('span', 'rp-sec-num', num), el('h2', '', title));
            sec.appendChild(head);

            if (intro) sec.appendChild(el('p', 'rp-sec-intro', intro));
            rpPaper.appendChild(sec);
            return sec;
        };

        // ===== COVER =====
        rpSections.push({ id: 'rp-cover', title: 'Cover', num: '' });

        const state = approval && approval.status === 'approved'
            ? ['ok', 'Approved by client']
            : approval && approval.status === 'submitted'
                ? ['wait', 'Awaiting client approval']
                : ['draft', 'Not yet sent to client'];

        const cover = el('header', 'rp-cover');
        cover.id = 'rp-cover';
        cover.append(
            el('span', 'rp-eyebrow', 'Monthly content report'),
            el('h1', '', client.name),
            el('p', 'rp-period', monthLabel())
        );

        const meta = el('div', 'rp-cover-meta');
        meta.append(
            el('span', 'rp-pill ' + state[0], state[1]),
            el('span', 'rp-meta-s', `Prepared by ${me.name}`),
            el('span', 'rp-meta-s', `Generated ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`)
        );
        cover.appendChild(meta);

        if (theme || tagline) {
            const t = el('div', 'rp-theme');
            [['Campaign theme', theme], ['Tagline', tagline]].forEach(([label, val]) => {
                if (!val) return;
                const b = el('div');
                b.append(el('span', '', label), el('strong', '', val));
                t.appendChild(b);
            });
            cover.appendChild(t);
        }

        rpPaper.appendChild(cover);

        // ===== 01 SUMMARY =====
        const sum = section('rp-summary', 'Summary');

        const kpis = el('div', 'rp-kpis');
        [
            ['Posts planned', total, `across ${plural(dayKeys.length, 'day')}`, ''],
            ['Ready to review', ready, `${pct(ready, total)}% of posts`, ' hl'],
            ['Captions needed', noCaption, noCaption ? 'waiting on copy' : 'all written', ''],
            ['Artwork or video needed', noArtwork, noArtwork ? 'waiting on visuals' : 'all attached', '']
        ].forEach(([label, value, note, hl]) => {
            const k = el('div', 'rp-kpi' + hl);
            k.append(el('span', 'rp-kpi-label', label), el('strong', '', String(value)), el('small', '', note));
            kpis.appendChild(k);
        });
        sum.appendChild(kpis);

        const prog = el('div', 'rp-progress');
        const progHead = el('div', 'rp-progress-head');
        progHead.append(el('span', '', 'Review readiness'), el('b', '', `${ready} of ${total} ready`));
        const progTrack = el('div', 'rp-track big');
        const progFill = el('i', 'rp-fill');
        progFill.style.width = `${pct(ready, total)}%`;
        progTrack.appendChild(progFill);
        prog.append(progHead, progTrack);
        sum.appendChild(prog);

        let summary;
        if (!total) {
            summary = `No content is planned for ${monthLabel()} yet.`;
        } else {
            const busiest = dayKeys.reduce((best, d) => (byDay[d].length > byDay[best].length ? d : best), dayKeys[0]);
            const topChannel = tally(month, i => i.channels || [])[0];

            summary = [
                `${plural(total, 'post')} ${total === 1 ? 'is' : 'are'} planned across ${plural(dayKeys.length, 'day')} in ${monthLabel()}.`,
                `${ready} ${ready === 1 ? 'is' : 'are'} ready for review; ${noCaption} ${noCaption === 1 ? 'needs a caption' : 'need captions'} and ${noArtwork} ${noArtwork === 1 ? 'needs artwork or a video' : 'need artwork or a video'}.`,
                `The busiest day is ${prettyDate(busiest)} with ${plural(byDay[busiest].length, 'post')}.`,
                topChannel ? `The most used channel is ${topChannel[0]} (${plural(topChannel[1], 'post')}).` : ''
            ].filter(Boolean).join(' ');
        }
        sum.appendChild(el('p', 'rp-lead', summary));

        const pending = month.filter(i => !status(i).ready);
        const attn = el('div', 'rp-card');
        attn.appendChild(el('h4', '', 'Needs attention'));

        if (!pending.length) {
            attn.appendChild(el('p', 'rp-good', total ? 'Every post is ready for review.' : 'Add content to see what needs attention.'));
        } else {
            const ul = el('ul', 'rp-attn');
            pending.slice(0, 8).forEach(i => {
                const s = status(i);
                const li = el('li');
                li.append(
                    el('strong', '', i.title || 'Untitled content'),
                    el('span', 'rp-meta-s', prettyDate(i.date)),
                    el('span', 'rp-tag', !s.hasCaption && !s.hasArt ? 'Caption + artwork' : !s.hasCaption ? 'Caption' : 'Artwork or video')
                );
                ul.appendChild(li);
            });
            attn.appendChild(ul);
            if (pending.length > 8) attn.appendChild(el('p', 'rp-muted', `+ ${pending.length - 8} more not shown`));
        }
        sum.appendChild(attn);

        // ===== 02 BREAKDOWN =====
        const goalCounts = {};
        goals().forEach(g => { goalCounts[g] = 0; });
        month.forEach(i => { if (i.goal) goalCounts[i.goal] = (goalCounts[i.goal] || 0) + 1; });

        const onlyCap = month.filter(i => !status(i).hasCaption && status(i).hasArt).length;
        const onlyArt = month.filter(i => status(i).hasCaption && !status(i).hasArt).length;
        const both = month.filter(i => !status(i).hasCaption && !status(i).hasArt).length;

        const brk = section('rp-breakdown', 'Channels, categories & goals', 'Where the month’s content is going.');
        const grid = el('div', 'rp-grid2');
        grid.append(
            barChart('Posts by channel', tally(month, i => i.channels || []), true),
            barChart('Posts by category', tally(month, i => i.category)),
            barChart('Posts by business goal', Object.entries(goalCounts))
        );

        const rd = el('div', 'rp-card');
        rd.appendChild(el('h4', '', 'Readiness'));
        if (!total) {
            rd.appendChild(el('p', 'rp-muted', 'Nothing to show yet.'));
        } else {
            const stack = el('div', 'rp-stack');
            const legend = el('div', 'rp-legend');
            [
                ['Ready to review', ready, 'c-ready'],
                ['Needs caption', onlyCap, 'c-cap'],
                ['Needs artwork or video', onlyArt, 'c-art'],
                ['Needs both', both, 'c-both']
            ].forEach(([label, n, cls]) => {
                if (n) {
                    const seg = el('i', cls);
                    seg.style.flexGrow = n;
                    seg.title = `${label}: ${n}`;
                    stack.appendChild(seg);
                }
                const li = el('span', 'rp-legend-item');
                li.append(el('i', cls), el('span', '', label), el('b', '', String(n)));
                legend.appendChild(li);
            });
            rd.append(stack, legend);
        }
        grid.appendChild(rd);
        brk.appendChild(grid);

        // ===== 03 CALENDAR AT A GLANCE =====
        const gl = section('rp-glance', 'Calendar at a glance', 'Select a day to jump to its content.');
        const glWrap = el('div', 'rp-glance');

        const mini = el('div', 'rp-mini');
        ['S', 'M', 'T', 'W', 'T', 'F', 'S'].forEach(d => mini.appendChild(el('span', 'rp-mini-dow', d)));

        const firstDow = new Date(viewYear, viewMonth, 1).getDay();
        const dim = new Date(viewYear, viewMonth + 1, 0).getDate();

        for (let i = 0; i < firstDow; i++) mini.appendChild(el('span', 'rp-mini-cell blank'));

        for (let d = 1; d <= dim; d++) {
            const ds = `${key}-${pad(d)}`;
            const n = (byDay[ds] || []).length;
            const cell = el(n ? 'button' : 'span', 'rp-mini-cell' + (n ? ` has lv${Math.min(n, 4)}` : ''));
            cell.appendChild(el('b', '', String(d)));

            if (n) {
                cell.type = 'button';
                cell.appendChild(el('small', '', String(n)));
                cell.title = `${prettyDate(ds)}: ${plural(n, 'post')}`;
                cell.addEventListener('click', () => goTo('rp-day-' + ds));
            }
            mini.appendChild(cell);
        }
        glWrap.appendChild(mini);

        const facts = el('div', 'rp-card rp-facts');
        facts.appendChild(el('h4', '', 'Highlights'));

        const topCh = tally(month, i => i.channels || [])[0];
        const busiestDay = dayKeys.length
            ? dayKeys.reduce((best, d) => (byDay[d].length > byDay[best].length ? d : best), dayKeys[0])
            : null;

        [
            ['Busiest day', busiestDay ? `${prettyDate(busiestDay)} · ${plural(byDay[busiestDay].length, 'post')}` : '—'],
            ['First post', dayKeys.length ? prettyDate(dayKeys[0]) : '—'],
            ['Last post', dayKeys.length ? prettyDate(dayKeys[dayKeys.length - 1]) : '—'],
            ['Average per active day', dayKeys.length ? (total / dayKeys.length).toFixed(1) : '—'],
            ['Top channel', topCh ? `${topCh[0]} · ${topCh[1]}` : '—']
        ].forEach(([label, value]) => {
            const row = el('div', 'rp-fact');
            row.append(el('span', '', label), el('b', '', value));
            facts.appendChild(row);
        });

        glWrap.appendChild(facts);
        gl.appendChild(glWrap);

        // ===== 04 DAILY CONTENT =====
        const daily = section('rp-daily', 'Daily content', total ? `${plural(total, 'post')} in date order.` : '');

        if (!dayKeys.length) {
            daily.appendChild(el('p', 'rp-muted', 'Nothing has been planned for this month.'));
        }

        dayKeys.forEach(ds => {
            const list = byDay[ds];
            const d = new Date(`${ds}T00:00:00`);

            const day = el('div', 'rp-day');
            day.id = 'rp-day-' + ds;

            const dh = el('div', 'rp-day-head');
            dh.append(
                el('h3', '', d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })),
                el('span', '', plural(list.length, 'post'))
            );
            day.appendChild(dh);

            list.forEach(it => {
                const s = status(it);
                const post = el('article', 'rp-post');

                if (it.artwork) {
                    const img = document.createElement('img');
                    img.className = 'rp-thumb';
                    img.src = it.artwork;
                    img.alt = '';
                    post.appendChild(img);
                } else {
                    post.appendChild(el('div', 'rp-thumb empty', it.videoUrl ? 'Video' : 'No artwork'));
                }

                const body = el('div', 'rp-post-body');

                const top = el('div', 'rp-post-top');
                top.append(
                    el('strong', '', it.title || 'Untitled content'),
                    el('span', 'rp-badge' + (s.ready ? ' ok' : ''), s.ready ? 'Ready' : (!s.hasCaption && !s.hasArt ? 'Needs caption & artwork' : !s.hasCaption ? 'Needs caption' : 'Needs artwork or video'))
                );
                body.appendChild(top);

                body.appendChild(el('p', 'rp-meta-s', [
                    formatTime(it.time),
                    it.category,
                    it.goal ? `Goal: ${it.goal}` : '',
                    it.budget ? `Budget: ${postCurrencyOf(it, cur)}${money(it.budget)}` : ''
                ].filter(Boolean).join(' · ')));

                const chs = el('div', 'rp-chs');
                (it.channels || []).forEach(name => {
                    const chip = el('span', 'rp-ch');
                    chip.append(channelIcon(name), el('span', '', name));
                    chs.appendChild(chip);
                });
                if (!(it.channels || []).length) chs.appendChild(el('span', 'rp-meta-s', 'No channels'));
                body.appendChild(chs);

                body.appendChild(el('p', 'rp-caption' + (s.hasCaption ? '' : ' empty'), s.hasCaption ? it.caption : 'No caption yet.'));

                if (Array.isArray(it.hashtags) && it.hashtags.length) {
                    body.appendChild(el('p', 'rp-tags', it.hashtags.join(' ')));
                }

                if (it.videoUrl) {
                    const a = el('a', 'rp-link', it.videoUrl);
                    a.href = it.videoUrl;
                    a.target = '_blank';
                    a.rel = 'noopener';
                    body.appendChild(a);
                }

                if (it.ctaUrl) {
                    const c = el('a', 'rp-link', 'CTA: ' + it.ctaUrl);
                    c.href = it.ctaUrl;
                    c.target = '_blank';
                    c.rel = 'noopener';
                    body.appendChild(c);
                }

                post.appendChild(body);
                day.appendChild(post);
            });

            daily.appendChild(day);
        });

        // ===== 05 BUDGET & APPROVAL =====
        const bud = section('rp-budget', 'Budget & approval');

        const remaining = planned - allocated;
        const bk = el('div', 'rp-kpis three');
        [
            ['Planned media budget', `${cur}${money(planned)}`, 'for the month', ''],
            ['Allocated to posts', allocatedText || `${cur}${money(0)}`, `${plural(month.filter(i => i.budget).length, 'post')} with a budget`, ''],
            [remaining < 0 ? 'Over budget by' : 'Remaining', `${cur}${money(Math.abs(remaining))}`, planned ? `${pct(allocated, planned)}% allocated` : 'no budget set', remaining < 0 ? ' warn' : '']
        ].forEach(([label, value, note, cls]) => {
            const k = el('div', 'rp-kpi' + cls);
            k.append(el('span', 'rp-kpi-label', label), el('strong', '', value), el('small', '', note));
            bk.appendChild(k);
        });
        bud.appendChild(bk);

        if (planned) {
            const bt = el('div', 'rp-track big' + (allocated > planned ? ' over' : ''));
            const bf = el('i', 'rp-fill');
            bf.style.width = `${Math.min(100, pct(allocated, planned))}%`;
            bt.appendChild(bf);
            bud.appendChild(bt);
        }

        const budgeted = month.filter(i => i.budget);
        if (budgeted.length) {
            const tbl = el('div', 'rp-card');
            tbl.appendChild(el('h4', '', 'Post budgets'));
            budgeted.forEach(i => {
                const row = el('div', 'rp-line');
                row.append(
                    el('span', '', `${prettyDate(i.date)} · ${i.title || 'Untitled content'}`),
                    el('b', '', `${postCurrencyOf(i, cur)}${money(i.budget)}`)
                );
                tbl.appendChild(row);

                // Per-channel breakdown
                Object.entries(i.channelBudgets || {}).forEach(([ch, amt]) => {
                    const sub = el('div', 'rp-line');
                    sub.append(
                        el('span', 'rp-meta-s', `   ↳ ${ch}`),
                        el('span', 'rp-meta-s', `${postCurrencyOf(i, cur)}${money(amt)}`)
                    );
                    tbl.appendChild(sub);
                });
            });
            bud.appendChild(tbl);
        }

        const ap = el('div', 'rp-card rp-approval');
        ap.appendChild(el('h4', '', 'Client approval'));
        const apRow = el('div', 'rp-approval-row');
        apRow.appendChild(el('span', 'rp-pill ' + state[0], state[1]));
        apRow.appendChild(el('span', 'rp-meta-s',
            approval && approval.status === 'approved' && approval.at
                ? `Approved on ${new Date(approval.at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`
                : approval && approval.status === 'submitted'
                    ? 'The calendar has been sent and is waiting for the client.'
                    : 'Send the calendar for review from the review bar.'));
        ap.appendChild(apRow);
        bud.appendChild(ap);

        if (notes.length) {
            const nt = el('div', 'rp-card');
            nt.appendChild(el('h4', '', 'Team notes'));
            notes.forEach(n => {
                const row = el('div', 'rp-note');
                row.appendChild(el('p', '', n.text));
                row.appendChild(el('span', 'rp-meta-s',
                    (n.by ? `${n.by} · ` : '') +
                    new Date(n.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })));
                nt.appendChild(row);
            });
            bud.appendChild(nt);
        }

        // ===== FOOTER =====
        rpPaper.appendChild(el('footer', 'rp-foot',
            `${client.name} · ${monthLabel()} content report · Generated ${new Date().toLocaleString('en-US', { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })} · OnePoint`));

        // ===== SIDEBAR NAV =====
        rpSections.forEach(s => {
            const b = el('button', 'rp-nav-item');
            b.type = 'button';
            b.dataset.target = s.id;
            if (s.num) b.appendChild(el('span', 'rp-nav-num', s.num));
            b.appendChild(el('span', '', s.title));
            b.addEventListener('click', () => goTo(s.id));
            rpNav.appendChild(b);

            if (s.id === 'rp-daily' && dayKeys.length) {
                const sub = el('div', 'rp-nav-days');
                dayKeys.forEach(ds => {
                    const d = new Date(`${ds}T00:00:00`);
                    const db = el('button', 'rp-nav-day');
                    db.type = 'button';
                    db.dataset.target = 'rp-day-' + ds;
                    db.append(
                        el('span', '', d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' })),
                        el('b', '', String(byDay[ds].length))
                    );
                    db.addEventListener('click', () => goTo('rp-day-' + ds));
                    sub.appendChild(db);
                });
                rpNav.appendChild(sub);
            }
        });

        refreshIcons();
        updateSpy();
    }

    // ----- open, close, month arrows, print -----
    function openReport() {
        buildReport();
        rp.classList.remove('hidden');
        document.body.style.overflow = 'hidden';
        rpScroll.scrollTop = 0;
        updateSpy();
        rp.querySelector('#rpClose').focus();
    }

    function closeReport() {
        rp.classList.add('hidden');
        document.body.style.overflow = '';
    }

    function shiftReportMonth(delta) {
        viewMonth += delta;
        if (viewMonth < 0) { viewMonth = 11; viewYear--; }
        if (viewMonth > 11) { viewMonth = 0; viewYear++; }
        renderAll();
        buildReport();
        rpScroll.scrollTop = 0;
    }

    function printReport() {
        const prevTitle = document.title;
        document.title = `${client.name} - ${monthLabel()} content report`;

        const restore = () => {
            document.title = prevTitle;
            window.removeEventListener('afterprint', restore);
        };
        window.addEventListener('afterprint', restore);

        // Wait for artwork thumbnails to decode before printing.
        const imgs = [...rpPaper.querySelectorAll('img')].map(img =>
            img.decode ? img.decode().catch(() => { }) : null
        );

        Promise.all(imgs).then(() => window.print());
    }

    rp.querySelector('#rpClose').addEventListener('click', closeReport);
    rp.querySelector('#rpPrev').addEventListener('click', () => shiftReportMonth(-1));
    rp.querySelector('#rpNext').addEventListener('click', () => shiftReportMonth(1));
    rp.querySelector('#rpPrint').addEventListener('click', printReport);

    document.addEventListener('keydown', (e) => {
        if (rp.classList.contains('hidden')) return;
        if (e.key === 'Escape') closeReport();
        if (e.key === 'ArrowLeft' && e.altKey) shiftReportMonth(-1);
        if (e.key === 'ArrowRight' && e.altKey) shiftReportMonth(1);
    });

    $('printReportBtn').addEventListener('click', openReport);

    // ===== INITIALIZE CALENDAR =====
    const calendarPage = document.querySelector('.calendar-page');
    const calHeader = document.querySelector('.cal-header');
    const calToolbar = document.querySelector('.cal-toolbar');
    const calCard = document.querySelector('.cal-card');
    function syncStickyOffset() {
        if (calendarPage && calHeader) {
            calendarPage.style.setProperty('--cal-page-head-h', `${calHeader.offsetHeight}px`);
        }
        if (calToolbar && calCard) {
            calCard.style.setProperty('--cal-toolbar-h', `${calToolbar.offsetHeight}px`);
        }
    }
    syncStickyOffset();
    if (window.ResizeObserver) {
        const ro = new ResizeObserver(syncStickyOffset);
        if (calHeader) ro.observe(calHeader);
        if (calToolbar) ro.observe(calToolbar);
    } else {
        window.addEventListener('resize', syncStickyOffset);
    }

    try {
        renderAll();
    } catch (err) {
        console.error(err);
        if (window.__calError) window.__calError(err && err.stack ? err.stack : String(err));
    }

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