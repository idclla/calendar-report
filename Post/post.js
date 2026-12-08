/* Post page: one post's details on the left, the discussion between the client and the team on the right.
   Used by clients (view, approve, ask for changes, write) and by project managers and executives
   (view, write, and edit the content right here on the page).
   Opened as post.html?post=ID (clients) or post.html?client=ID&post=ID (project managers, executives). */
document.addEventListener('DOMContentLoaded', () => {
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const pad = (n) => String(n).padStart(2, '0');

    // ===== WHO IS HERE, AND WHICH POST =====
    const LOGIN_URL = '../login/login.html';
    const ROLE_LABEL = { pm: 'Project manager', exec: 'Executive', client: 'Client' };

    // Suggestions for the edit form. Anything already used in this client's calendar is added automatically.
    const DEFAULT_CHANNELS = ['Facebook', 'Instagram', 'LinkedIn', 'TikTok', 'YouTube', 'X'];
    const DEFAULT_CATEGORIES = ['Campaign', 'Promotion', 'Product update', 'Announcement', 'Engagement'];
    const DEFAULT_GOALS = ['Website visits', 'Brand awareness', 'Engagement', 'Leads', 'Sales'];

    if (typeof Auth === 'undefined') {
        document.body.innerHTML = '<p style="padding:24px;font-family:sans-serif">auth.js is not loaded. Check the script paths in post.html.</p>';
        return;
    }
    const me = Auth.requireRole(['pm', 'exec', 'client'], LOGIN_URL);
    if (!me) return;

    const params = new URLSearchParams(window.location.search);
    const isClient = me.role === 'client';
    const clientId = isClient ? me.id : Number(params.get('client'));
    const postId = params.get('post');
    const client = Auth.load().clients.find(c => c.id === clientId);

    const HOME_URL = isClient ? '../Client/client.html' : '../Dashboard/dashboard.html';
    // PMs can only open posts of their own clients.
    if (!client || (me.role === 'pm' && client.pmId !== me.id)) {
        window.location.replace(HOME_URL);
        return;
    }

    const myKey = `${me.role}:${me.id}`;
    const STORAGE_KEY = 'onepoint-content-items:' + clientId;   // the client's calendar
    const APPROVAL_KEY = 'onepoint-content-approvals:' + clientId; // one approval per month
    const SEEN_KEY = 'onepoint-chat-seen:' + clientId + ':' + myKey; // last message this person has read, per post

    function getSeen() {
        try { return JSON.parse(localStorage.getItem(SEEN_KEY)) || {}; } catch (e) { return {}; }
    }
    function atBottom(t) { return t.scrollHeight - t.scrollTop - t.clientHeight < 8; }

    // Marks the discussion as read, but only when the chat is scrolled to the bottom and the tab is visible.
    function checkSeen() {
        if (document.visibilityState !== 'visible') return;
        const thread = $('poThread');
        if (!thread || !atBottom(thread)) return;
        const item = loadItems().find(i => i.id === postId);
        if (!item) return;
        const last = (item.comments || []).filter(c => c.byKey !== myKey).map(c => c.at).sort().pop();
        if (!last) return;
        const seen = getSeen();
        if ((seen[item.id] || '') >= last) return;
        seen[item.id] = last;
        try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch (e) { }
    }

    // ===== STATUS (same rules as the calendar and the client page) =====
    const STATE_LABEL = {
        awaiting: 'Awaiting calendar approval',
        working: 'Being worked on',
        scheduled: 'Scheduled',
        done: 'Done'
    };
    function toDateStr(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
    // A post is ready with a caption plus either artwork or a video link
    function isReady(item) { return !!(item.caption && item.caption.trim()) && !!(item.artwork || item.videoUrl); }
    function loadApprovals() {
        try { return JSON.parse(localStorage.getItem(APPROVAL_KEY)) || {}; }
        catch (e) { return {}; }
    }
    // Posts are not approved one by one: the client approves the whole month after the project manager sends it.
    function reviewState(item) {
        if (!isReady(item)) return 'working';
        const a = loadApprovals()[item.date.slice(0, 7)];
        if (a && a.status === 'approved') return item.date >= toDateStr(new Date()) ? 'scheduled' : 'done';
        if (a && a.status === 'submitted') return 'awaiting';
        return 'working';
    }

    // ===== STORAGE =====
    function loadItems() {
        try { const v = JSON.parse(localStorage.getItem(STORAGE_KEY)); return Array.isArray(v) ? v : []; }
        catch (e) { return []; }
    }
    // Re-read the calendar just before changing the post, so nothing saved in another tab is overwritten.
    function mutate(fn) {
        const items = loadItems();
        const item = items.find(i => i.id === postId);
        if (!item) return null;
        fn(item);
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(items)); }
        catch (e) { toast('Could not save. Browser storage is full.'); return null; }
        return item;
    }

    // ===== HELPERS =====
    function dateOf(s) { return new Date(`${s}T00:00:00`); }
    function fmtWhen(iso) {
        return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    }
    function labelOf(item) {
        return `“${item.title || 'Untitled content'}” (${dateOf(item.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})`;
    }
    function snippet(text) { return text.length > 90 ? text.slice(0, 90) + '…' : text; }
    function safeLink(u) { return /^https?:\/\//i.test(u || '') ? u : ''; }

    let toastTimer;
    function toast(message) {
        const t = $('poToast');
        t.textContent = message;
        t.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
    }

    // Who hears about what you do here: the client writes to their PM and the executives;
    // a PM writes to the client and the executives; an executive writes to the client and the PM.
    function audienceRoles() {
        return isClient ? ['pm', 'exec']
            : me.role === 'exec' ? ['client', 'pm']
            : ['client', 'exec'];
    }
    function tell(title, message, dedupe, item) {
        Auth.notify({
            to: Auth.audience(clientId, audienceRoles(), me),
            clientId, month: item.date.slice(0, 7), postId: item.id,
            title, message, dedupe
        });
    }
    function newEntry(kind, text) {
        return {
            id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
            kind, text, at: new Date().toISOString(),
            by: me.name, role: me.role, byKey: myKey
        };
    }

    // ===== PAGE CHROME =====
        // ===== STICKY BACK BUTTON =====
    (function stickyBack() {
        const s = document.createElement('style');
        s.textContent = `
.po-back{position:sticky;top:12px;z-index:60;align-self:flex-start;width:fit-content;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.08)}`;
        document.head.appendChild(s);
    })();

    // ===== PAGE CHROME =====
    $('poInitials').textContent = me.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
    $('poName').textContent = me.name;
    $('poRole').textContent = ROLE_LABEL[me.role] || '';
    $('poSignOut').addEventListener('click', () => Auth.signOut(LOGIN_URL));
    document.addEventListener('click', (e) => {
        const menu = $('poAccount');
        if (menu.open && !menu.contains(e.target)) menu.open = false;
    });

    // Back goes to wherever you came from, or to the calendar / client page
    $('poBack').addEventListener('click', () => {
        if (document.referrer && window.history.length > 1) { window.history.back(); return; }
        const item = loadItems().find(i => i.id === postId);
        window.location.href = isClient
            ? HOME_URL
            : `../Calendar/calendar.html?client=${clientId}${item ? '&month=' + item.date.slice(0, 7) : ''}`;
    });

    // Opening a post marks its notifications as read
    const unreadHere = Auth.notificationsFor(me).filter(n => n.postId === postId && !n.read).map(n => n.id);
    if (unreadHere.length) Auth.markRead(me, unreadHere);

    // ===== POST DETAILS (left) =====
    let editing = false;          // the edit form is showing (project manager / executive)
    let pendingArt;               // edit form artwork: undefined = unchanged, '' = removed, string = new image

    const CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>';

    // Only the project manager / executive has actions here. The client just reads and writes in the discussion.
    function actionsHtml(item, state) {
        const note = {
            working: 'This post isn’t finished yet. Add a caption and artwork (or a video link). The client reviews the whole month once you send the calendar.',
            awaiting: 'The calendar has been sent. The client approves the whole month, and asks for changes in the discussion.',
            scheduled: 'The client approved this month’s calendar.',
            done: 'The client approved this month’s calendar.'
        }[state];
        return `<p class="po-info">${esc(note)}</p><button type="button" class="po-btn primary" data-edit>Edit content</button>`;
    }

    // YouTube video id from a watch / short / embed link, or '' for anything else
    function youtubeId(u) {
        try {
            const x = new URL(u);
            let id = '';
            if (x.hostname.includes('youtu.be')) id = x.pathname.slice(1).split('/')[0];
            else if (x.hostname.includes('youtube.com')) {
                id = x.searchParams.get('v') || ((x.pathname.match(/\/(?:embed|shorts|live)\/([^/?]+)/) || [])[1] || '');
            }
            return /^[\w-]{6,15}$/.test(id) ? id : '';
        } catch (e) { return ''; }
    }
    // A play card that opens the video in a new tab (with a thumbnail for YouTube links)
    function videoCard(url) {
        const yt = youtubeId(url);
        const label = url.replace(/^https?:\/\/(www\.)?/i, '');
        return `
        <a class="po-video" href="${esc(url)}" target="_blank" rel="noopener">
            ${yt ? `<img src="https://img.youtube.com/vi/${yt}/hqdefault.jpg" alt="Video thumbnail">` : ''}
            <span class="po-play" aria-hidden="true">▶</span>
            <span class="po-video-label">Watch video · ${esc(label)}</span>
        </a>`;
    }

    function renderLeft(item) {
        const state = reviewState(item);
        const title = item.title || 'Untitled content';
        const when = dateOf(item.date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
        const chips = [item.category, ...(item.channels || [])].filter(Boolean)
            .map(c => `<span class="po-chip">${esc(c)}</span>`).join('');
        const video = safeLink(item.videoUrl);
        const hasCaption = item.caption && item.caption.trim();

        const details = [
            ['Business goal', item.goal ? esc(item.goal) : '—'],
            ['Video link', video ? `<a href="${esc(video)}" target="_blank" rel="noopener">${esc(video.replace(/^https?:\/\/(www\.)?/i, ''))}</a>` : '—'],
            !isClient && item.budget ? ['Post budget', esc(Number(item.budget).toLocaleString('en-US', { minimumFractionDigits: 2 }))] : null,
            item.version ? ['Version', esc(item.version)] : null
        ].filter(Boolean).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');

        $('poLeft').innerHTML = `
            <h1>${esc(title)}</h1>
            <p class="po-meta">${esc(client.name)} · ${esc(when)}${item.time ? ' at ' + esc(item.time) : ''}</p>
            <div class="po-badges">
                <span class="po-badge st-${state}">${state === 'awaiting' ? CLOCK : ''}${STATE_LABEL[state]}</span>
                ${chips}
            </div>
            ${item.artwork
                ? `<div class="po-art"><img src="${esc(item.artwork)}" alt="Artwork for ${esc(title)}"></div>`
                : (video ? '' : '<div class="po-art"><div class="po-art-empty">No artwork or video yet</div></div>')}
            ${video ? videoCard(video) : ''}

            <section class="po-card">
                <h2>Caption</h2>
                <div class="po-caption">${hasCaption ? esc(item.caption) : '<em>No caption yet</em>'}</div>
                ${hasCaption ? '<button type="button" class="po-btn" data-copy>Copy caption</button>' : ''}
            </section>

            <section class="po-card"><dl class="po-details">${details}</dl></section>

            ${isClient ? '' : `<section class="po-card po-actions">${actionsHtml(item, state)}</section>`}`;
    }

    // ===== EDIT FORM (project manager / executive) =====
    function artPreview(src) {
        return src ? `<img src="${esc(src)}" alt="Artwork preview">` : '<div class="po-art-empty">No artwork</div>';
    }

    function renderEdit(item) {
        const all = loadItems();
        const uniq = (...lists) => [...new Set(lists.flat().filter(Boolean))];
        const channels = uniq(DEFAULT_CHANNELS, all.map(i => i.channels || []), item.channels || []);
        const cats = uniq(DEFAULT_CATEGORIES, all.map(i => i.category));
        const goals = uniq(DEFAULT_GOALS, all.map(i => i.goal));
        const chosen = new Set(item.channels || []);
        const art = pendingArt !== undefined ? pendingArt : item.artwork;

        $('poLeft').innerHTML = `
            <h1>Edit post</h1>
            <p class="po-meta">${esc(client.name)} · changes are saved to the calendar when you press Save</p>

            <section class="po-card po-edit">
                <div class="po-field"><label for="edTitle">Title</label><input id="edTitle" type="text" value="${esc(item.title || '')}"></div>
                <div class="po-row2">
                    <div class="po-field"><label for="edDate">Date</label><input id="edDate" type="date" value="${esc(item.date || '')}"></div>
                    <div class="po-field"><label for="edTime">Time</label><input id="edTime" type="time" value="${esc(item.time || '')}"></div>
                </div>
                <div class="po-row2">
                    <div class="po-field"><label for="edCategory">Category</label><input id="edCategory" type="text" list="edCats" value="${esc(item.category || '')}"><datalist id="edCats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></div>
                    <div class="po-field"><label for="edGoal">Business goal</label><input id="edGoal" type="text" list="edGoals" value="${esc(item.goal || '')}"><datalist id="edGoals">${goals.map(g => `<option value="${esc(g)}">`).join('')}</datalist></div>
                </div>
                <div class="po-field"><label>Channels</label>
                    <div class="po-checks">${channels.map(c => `<label class="po-check"><input type="checkbox" name="edChannel" value="${esc(c)}"${chosen.has(c) ? ' checked' : ''}> ${esc(c)}</label>`).join('')}</div>
                </div>
            </section>

            <section class="po-card po-edit">
                <h2>Artwork and video</h2>
                <div class="po-art po-art-edit" id="poArtPreview">${artPreview(art)}</div>
                <div class="po-edit-btns">
                    <label class="po-btn" for="poArt">Choose image</label>
                    <input id="poArt" type="file" accept="image/*" hidden>
                    <button type="button" class="po-btn ghost" data-art-remove>Remove image</button>
                </div>
                <div class="po-field"><label for="edVideo">Video link</label><input id="edVideo" type="url" placeholder="https://" value="${esc(item.videoUrl || '')}"></div>
            </section>

            <section class="po-card po-edit">
                <h2>Caption</h2>
                <textarea id="edCaption" rows="6">${esc(item.caption || '')}</textarea>
            </section>

            <section class="po-card po-edit">
                <div class="po-field"><label for="edBudget">Post budget</label><input id="edBudget" type="number" min="0" step="0.01" value="${esc(item.budget ?? '')}"></div>
            </section>

            <section class="po-card po-actions">
                <p class="po-err" id="edErr" role="alert"></p>
                <div class="po-edit-btns">
                    <button type="button" class="po-btn" data-edit-cancel>Cancel</button>
                    <button type="button" class="po-btn primary" data-edit-save>Save changes</button>
                </div>
            </section>`;
    }

    // Shrink big photos so they fit in browser storage
    function readImage(file, done) {
        const reader = new FileReader();
        reader.onload = () => {
            const img = new Image();
            img.onload = () => {
                const s = Math.min(1, 1600 / Math.max(img.width, img.height));
                const c = document.createElement('canvas');
                c.width = Math.round(img.width * s);
                c.height = Math.round(img.height * s);
                const ctx = c.getContext('2d');
                ctx.fillStyle = '#fff';
                ctx.fillRect(0, 0, c.width, c.height);
                ctx.drawImage(img, 0, 0, c.width, c.height);
                done(c.toDataURL('image/jpeg', 0.85));
            };
            img.onerror = () => toast('Couldn’t read that image.');
            img.src = reader.result;
        };
        reader.onerror = () => toast('Couldn’t read that image.');
        reader.readAsDataURL(file);
    }

    document.addEventListener('change', (e) => {
        if (e.target.id !== 'poArt' || !e.target.files[0]) return;
        readImage(e.target.files[0], (data) => {
            pendingArt = data;
            $('poArtPreview').innerHTML = artPreview(data);
        });
        e.target.value = '';
    });

    function saveEdit() {
        const date = $('edDate').value;
        const video = $('edVideo').value.trim();
        const err = $('edErr');
        if (!date) { err.textContent = 'Please pick a date.'; $('edDate').focus(); return; }
        if (video && !safeLink(video)) { err.textContent = 'The video link must start with http:// or https://'; $('edVideo').focus(); return; }

        const values = {
            title: $('edTitle').value.trim(),
            date,
            time: $('edTime').value,
            category: $('edCategory').value.trim(),
            goal: $('edGoal').value.trim(),
            channels: [...document.querySelectorAll('input[name="edChannel"]:checked')].map(i => i.value),
            videoUrl: video,
            caption: $('edCaption').value,
            budget: $('edBudget').value.trim()
        };

        const item = mutate(it => {
            Object.assign(it, {
                title: values.title, date: values.date, time: values.time, category: values.category,
                goal: values.goal, channels: values.channels, caption: values.caption
            });
            if (values.videoUrl) it.videoUrl = values.videoUrl; else delete it.videoUrl;
            if (values.budget !== '') it.budget = Number(values.budget); else delete it.budget;
            if (pendingArt !== undefined) { if (pendingArt) it.artwork = pendingArt; else delete it.artwork; }
        });
        if (!item) return;

        editing = false;
        pendingArt = undefined;
        toast('Changes saved.');
        render(true);
    }

    // ===== DISCUSSION (right) =====
    function entryHtml(c) {
        const mine = c.byKey === myKey;
        if (c.kind && c.kind !== 'comment' && c.kind !== 'revision') {
            return `
            <div class="po-event" data-at="${esc(c.at)}">
                <span class="po-event-head"><b>Update</b> <time>${esc(fmtWhen(c.at))}</time></span>
                <p>${esc(mine ? 'You' : c.by)} ${esc(c.text)}.</p>
            </div>`;
        }
        const who = mine ? 'You' : `${c.by}${ROLE_LABEL[c.role] ? ' · ' + ROLE_LABEL[c.role] : ''}`;
        return `
        <div class="po-msg${mine ? ' mine' : ''}${c.kind === 'revision' ? ' revision' : ''}" data-at="${esc(c.at)}">
            <span class="po-msg-by">${esc(who)} · ${esc(fmtWhen(c.at))}</span>
            ${c.kind === 'revision' ? '<strong class="po-msg-tag">Requested changes</strong>' : ''}
            <p>${esc(c.text)}</p>
        </div>`;
    }

    let firstRender = true;

    function renderRight(item) {
        const list = item.comments || [];
        $('poCount').textContent = `Discussion (${list.length})`;
        const thread = $('poThread');
        const wasAtBottom = atBottom(thread);

        thread.innerHTML = list.length
            ? list.map(entryHtml).join('')
            : `<p class="po-empty">No messages yet. ${isClient ? 'Ask your project manager a question or share your thoughts.' : 'Start the conversation with the client.'}</p>`;

        if (firstRender) {
            firstRender = false;
            // Opening the post: jump to the first message you haven't seen, otherwise to the bottom.
            const seenAt = getSeen()[item.id] || '';
            const firstNew = list.find(c => c.byKey !== myKey && c.at > seenAt);
            const node = firstNew && thread.querySelector(`[data-at="${firstNew.at}"]`);
            thread.scrollTop = node
                ? Math.max(0, node.getBoundingClientRect().top - thread.getBoundingClientRect().top + thread.scrollTop - 8)
                : thread.scrollHeight;
        } else if (wasAtBottom) {
            thread.scrollTop = thread.scrollHeight;
        }

        checkSeen();
    }

    // forceLeft redraws the left side even while the edit form is open (used when opening or leaving it)
    function render(forceLeft) {
        const item = loadItems().find(i => i.id === postId);
        if (!item) {
            $('poLeft').innerHTML = '<p class="po-notfound">This post could not be found. It may have been removed.</p>';
            $('poRight').hidden = true;
            return;
        }
        document.title = `${item.title || 'Post'} | OnePoint`;

        // keep anything half-typed when the page redraws
        const draft = { msg: $('poText').value };
        if (editing) { if (forceLeft === true) renderEdit(item); }   // never wipe the form the person is typing in
        else renderLeft(item);
        renderRight(item);
        $('poText').value = draft.msg;
    }

    // ===== ACTIONS =====
    document.addEventListener('click', (e) => {
        if (e.target.closest('[data-copy]')) {
            const item = loadItems().find(i => i.id === postId);
            if (item && navigator.clipboard) navigator.clipboard.writeText(item.caption).then(() => toast('Caption copied.'), () => toast('Couldn’t copy the caption.'));
            return;
        }

        // project managers and executives: edit right here
        if (!isClient) {
            if (e.target.closest('[data-edit]')) {
                editing = true; pendingArt = undefined; render(true);
                window.scrollTo({ top: 0 });
            } else if (e.target.closest('[data-edit-cancel]')) {
                editing = false; pendingArt = undefined; render(true);
            } else if (e.target.closest('[data-edit-save]')) {
                saveEdit();
            } else if (e.target.closest('[data-art-remove]')) {
                pendingArt = '';
                $('poArtPreview').innerHTML = artPreview('');
            }
            return;
        }

    });

    function sendMessage() {
        const box = $('poText');
        const text = box.value.trim();
        if (!text) { box.focus(); return; }
        const item = mutate(it => { (it.comments = it.comments || []).push(newEntry('comment', text)); });
        if (!item) return;
        tell('New message', `${me.name} on ${labelOf(item)}: “${snippet(text)}”`, null, item);
        box.value = '';
        render();
        const thread = $('poThread');
        thread.scrollTop = thread.scrollHeight;
        checkSeen();
    }
    $('poSend').addEventListener('click', sendMessage);
    $('poText').addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); sendMessage(); }
    });

    // Updates live when the other person writes or acts in another tab
    window.addEventListener('storage', (e) => { if (e.key === STORAGE_KEY || e.key === APPROVAL_KEY) render(); });

    // The chat counts as read once it is scrolled to the bottom
    $('poThread').addEventListener('scroll', checkSeen);
    document.addEventListener('visibilitychange', checkSeen);

    render();
});