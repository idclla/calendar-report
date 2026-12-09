/* Post page: one post's details, with the client's revision request shown at the top.
   Used by clients (view, and see the status of their revision request) and by project managers and executives
   (view, edit the content right here, and mark a revision request as revised, which notifies the client).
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

    const myKey = `${me.role}:${me.id}`;                           // this person, as stored on comments
    const STORAGE_KEY = 'onepoint-content-items:' + clientId;      // the client's calendar
    const APPROVAL_KEY = 'onepoint-content-approvals:' + clientId; // one approval per month
    const SEEN_KEY = 'onepoint-chat-seen:' + clientId + ':' + myKey; // last message this person has read, per post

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
    function safeLink(u) { return /^https?:\/\//i.test(u || '') ? u : ''; }

    let toastTimer;
    function toast(message) {
        const t = $('poToast');
        t.textContent = message;
        t.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
    }

    // Tell the client about something the team did on this post.
    function tell(title, message, dedupe, item) {
        Auth.notify({
            to: Auth.audience(clientId, ['client'], me),
            clientId, month: item.date.slice(0, 7), postId: item.id,
            title, message, dedupe
        });
    }

    // Opening the post counts as reading it: this clears the message badge on the calendar.
    function getSeen() {
        try { return JSON.parse(localStorage.getItem(SEEN_KEY)) || {}; } catch (e) { return {}; }
    }
    function markSeen(item) {
        if (document.visibilityState !== 'visible') return;
        const last = (item.comments || []).filter(c => c.byKey !== myKey).map(c => c.at).sort().pop();
        if (!last) return;
        const seen = getSeen();
        if ((seen[item.id] || '') >= last) return;
        seen[item.id] = last;
        try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch (e) { }
    }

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

    // ===== REVISION REQUEST (top of the page) =====
    // The client's request is saved on the post as a comment with kind 'revision'.
    // "Mark as revised" stamps resolvedAt on the open requests and notifies the client.
    const ICON_PENCIL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
    const ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>';

    const revisionsOf = (item) => (item.comments || []).filter(c => c.kind === 'revision');
    const pendingRevisions = (item) => revisionsOf(item).filter(c => !c.resolvedAt && !c.withdrawnAt);

    function renderRevision(item) {
        const box = $('poRevision');
        const all = revisionsOf(item);
        if (!all.length) { box.hidden = true; box.innerHTML = ''; $('poGrid').classList.add('no-side'); return; }

        const pending = pendingRevisions(item);
        const waiting = pending.length > 0;
        const entries = all.slice().reverse();   // newest first

        const sub = waiting
            ? (isClient ? 'Your project manager has been notified.'
                        : `${esc(pending[pending.length - 1].by || 'The client')} has requested changes to this content.`)
            : 'No open revision requests.';

        // keep the scroll position when the list redraws
        const prev = box.querySelector('.po-rev-list');
        const keepTop = prev ? prev.scrollTop : 0;

        box.hidden = false;
        $('poGrid').classList.remove('no-side');
        box.className = 'po-revision ' + (waiting ? 'waiting' : 'done');
        box.innerHTML = `
            <div class="po-rev-top">
                <span class="po-rev-ico">${waiting ? ICON_PENCIL : ICON_CHECK}</span>
                <div>
                    <h2>Revision History</h2>
                    <p>${sub}</p>
                </div>
            </div>
            <ol class="po-rev-list">
                ${entries.map(r => `
                <li class="po-rev-item ${r.resolvedAt ? 'done' : r.withdrawnAt ? 'withdrawn' : 'wait'}">
                    <div class="po-rev-item-head">
                        <span class="po-rev-who">${esc(r.byKey === myKey ? 'You' : (r.by || 'Client'))}</span>
                        <time>${esc(fmtWhen(r.at))}</time>
                    </div>
                    <p class="po-rev-text">“${esc(r.text)}”</p>
                    ${(r.additions || []).map(a => `<p class="po-rev-more"><time>Added ${esc(fmtWhen(a.at))}</time>${esc(a.text)}</p>`).join('')}
                    <div class="po-rev-item-foot">
                        <b class="po-rev-badge ${r.resolvedAt ? 'ok' : r.withdrawnAt ? 'off' : 'wait'}">${r.resolvedAt ? 'Revised' : r.withdrawnAt ? 'Withdrawn' : 'Awaiting Revision'}</b>
                        ${r.resolvedAt ? `<span>by ${esc(r.resolvedBy || 'the team')} · ${esc(fmtWhen(r.resolvedAt))}</span>` : ''}
                    </div>
                </li>`).join('')}
            </ol>
            <div class="po-rev-foot">
                <div class="po-rev-status">
                    <span>Revision Status</span>
                    <b class="po-rev-badge ${waiting ? 'wait' : 'ok'}">${waiting ? `${pending.length} awaiting` : 'Up to date'}</b>
                </div>
                ${waiting && !isClient ? `<button type="button" class="po-btn primary" data-mark-revised>${ICON_CHECK} Mark as Revised</button>` : ''}
            </div>`;

        box.querySelector('.po-rev-list').scrollTop = keepTop;
    }

    function markRevised() {
        const at = new Date().toISOString();
        let count = 0;
        const item = mutate(it => {
            pendingRevisions(it).forEach(c => { c.resolvedAt = at; c.resolvedBy = me.name; count++; });
        });
        if (!item || !count) return;

        tell('Revision completed', `${me.name} updated ${labelOf(item)} based on your request.`, null, item);
        toast('Marked as revised. The client has been notified.');
        renderRevision(item);
    }

    // ===== POST DETAILS =====
    let editing = false;          // the edit form is showing (project manager / executive)
    let pendingArt;               // edit form artwork: undefined = unchanged, '' = removed, string = new image

    const CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>';

    // Only the project manager / executive has actions here. The client just reads.
    function actionsHtml(item, state) {
        const note = {
            // 'working' covers two cases: the post is incomplete, or it is complete but the month hasn't been sent to the client yet
            working: isReady(item)
                ? `This post is complete. The client will see it for approval once you send the ${dateOf(item.date).toLocaleDateString('en-US', { month: 'long' })} calendar for review.`
                : 'This post isn’t finished yet. Add a caption and artwork (or a video link). The client reviews the whole month once you send the calendar.',
            awaiting: 'The calendar has been sent. The client approves the whole month, and asks for changes with a revision request on each post.',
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

    // forceLeft redraws the left side even while the edit form is open (used when opening or leaving it)
    function render(forceLeft) {
        const item = loadItems().find(i => i.id === postId);
        if (!item) {
            $('poRevision').hidden = true;
            $('poGrid').classList.add('no-side');
            $('poLeft').innerHTML = '<p class="po-notfound">This post could not be found. It may have been removed.</p>';
            return;
        }
        document.title = `${item.title || 'Post'} | OnePoint`;

        renderRevision(item);
        markSeen(item);
        if (editing) { if (forceLeft === true) renderEdit(item); }   // never wipe the form the person is typing in
        else renderLeft(item);
    }

    // ===== ACTIONS =====
    document.addEventListener('click', (e) => {
        if (e.target.closest('[data-copy]')) {
            const item = loadItems().find(i => i.id === postId);
            if (item && navigator.clipboard) navigator.clipboard.writeText(item.caption).then(() => toast('Caption copied.'), () => toast('Couldn’t copy the caption.'));
            return;
        }

        // project managers and executives: mark the revision as done, or edit right here
        if (!isClient) {
            if (e.target.closest('[data-mark-revised]')) {
                markRevised();
            } else if (e.target.closest('[data-edit]')) {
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
        }
    });

    // Updates live when the other person acts in another tab
    window.addEventListener('storage', (e) => { if (e.key === STORAGE_KEY || e.key === APPROVAL_KEY) render(); });

    document.addEventListener('visibilitychange', () => {
        const item = loadItems().find(i => i.id === postId);
        if (item) markSeen(item);
    });

    render();
});