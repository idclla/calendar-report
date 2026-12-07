/* Review bar for the project manager's calendar.
   The project manager presses one button when the month is ready; that is what notifies the client.
   Saving or creating individual content sends nothing.

   Uses the same storage as the client page:
   localStorage['onepoint-content-approvals:<clientId>'] = { "2026-12": { status, note, at, by, round } }
   status: 'submitted' (waiting for the client) | 'approved'
   The client only approves the month; change requests arrive as messages in each post's discussion.

   Usage (in calendar.js, every time the calendar is drawn):
     ReviewBar.render(document.getElementById('reviewBar'), {
         clientId, month: 'YYYY-MM', items: allItemsOfThisClient, me, onChange: renderCalendar
     });
*/
window.ReviewBar = (() => {
    const KEY = (id) => 'onepoint-content-approvals:' + id;
    const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const isReady = (i) => !!(i.caption && i.caption.trim()) && !!(i.artwork || i.videoUrl);
    const load = (id) => { try { return JSON.parse(localStorage.getItem(KEY(id))) || {}; } catch (e) { return {}; } };
    const day = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

    let last = null;   // the most recent render() arguments, so clicks and live updates use fresh data

    // styles are added once, so no extra CSS file is needed
    if (!document.getElementById('rbStyle')) {
        const st = document.createElement('style');
        st.id = 'rbStyle';
        st.textContent = `
        .rb { display:flex; align-items:center; flex-wrap:wrap; gap:12px; background:#fff; border:1px solid #eee; border-radius:14px; padding:12px 16px; margin:10px 0 14px; font-size:13px; }
        .rb-msg { flex:1 1 260px; margin:0; color:#555; }
        .rb-msg b { color:#111; }
        .rb-pill { display:inline-block; padding:4px 10px; border-radius:999px; font-size:12px; font-weight:600; margin-right:8px; }
        .rb-pill.idle { background:#f0f0f0; color:#666; }
        .rb-pill.wait { background:#fdf0e0; color:#d9780f; }
        .rb-pill.ok { background:#e4f6ea; color:#1f8f4a; }
        .rb-btn { border:0; border-radius:999px; padding:9px 18px; font:inherit; font-weight:600; background:#dc1e2d; color:#fff; cursor:pointer; }
        .rb-btn:hover { background:#c01926; }
        .rb-btn[disabled] { background:#e5e5e5; color:#999; cursor:not-allowed; }
        .rb-btn.ghost { background:#fff; color:#333; border:1px solid #ddd; }`;
        document.head.appendChild(st);
    }

    function render(el, opts) {
        if (!el) return;
        last = { el, opts };
        const { clientId, month, items, me } = opts;
        const [y, m] = month.split('-').map(Number);
        const name = new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long' });
        const posts = (items || []).filter(i => (i.date || '').startsWith(month));
        const notReady = posts.filter(i => !isReady(i)).length;
        const a = load(clientId)[month] || {};

        let pill, text, btn = '';
        if (!posts.length) {
            pill = ['idle', 'Not sent']; text = `Add content to ${esc(name)} before sending it to the client.`;
            btn = `<button class="rb-btn" disabled>Send ${esc(name)} for client review</button>`;
        } else if (notReady) {
            pill = ['idle', 'Not sent'];
            text = `<b>${notReady}</b> post${notReady === 1 ? ' still needs' : 's still need'} a caption and artwork or video before the calendar can be sent.`;
            btn = `<button class="rb-btn" disabled>Send ${esc(name)} for client review</button>`;
        } else if (a.status === 'approved') {
            pill = ['ok', 'Approved'];
            text = `The client approved ${esc(name)}${a.at ? ' on ' + day(a.at) : ''}. If you changed something since, send it again for approval.`;
            btn = `<button class="rb-btn ghost" data-rb-send>Send for approval again</button>`;
        } else if (a.status === 'submitted') {
            pill = ['wait', 'With the client'];
            text = `Sent to the client${a.at ? ' on ' + day(a.at) : ''}. Waiting for their approval. They can leave feedback in each post’s discussion.`;
        } else {
            pill = ['idle', 'Not sent'];
            text = `${esc(name)} is ready. The client can’t approve it until you send it.`;
            btn = `<button class="rb-btn" data-rb-send>Send ${esc(name)} for client review</button>`;
        }

        el.innerHTML = `<div class="rb"><p class="rb-msg"><span class="rb-pill ${pill[0]}">${pill[1]}</span>${text}</p>${btn}</div>`;

        if (!el._rb) {
            el._rb = true;
            el.addEventListener('click', (e) => {
                if (!e.target.closest('[data-rb-send]') || !last) return;
                send(last.opts);
            });
        }
    }

    function send({ clientId, month, me, onChange }) {
        const all = load(clientId);
        const prev = all[month] || {};
        const round = (prev.round || 0) + 1;
        all[month] = { status: 'submitted', at: new Date().toISOString(), by: me.name, round };
        try { localStorage.setItem(KEY(clientId), JSON.stringify(all)); }
        catch (e) { alert('Could not save. Browser storage is full.'); return; }

        const [y, m] = month.split('-').map(Number);
        const name = new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long' });
        // executives also tell the project manager; a project manager only tells the client
        const roles = me.role === 'exec' ? ['client', 'pm'] : ['client'];
        Auth.notify({
            to: Auth.audience(clientId, roles, me),
            clientId, month,
            title: round > 1 ? 'Updated calendar ready for review' : 'Your calendar is ready for review',
            message: `${me.name} sent the ${name} content calendar for your approval.`,
            dedupe: `submit:${month}:${round}`
        });
        if (typeof onChange === 'function') onChange(); else if (last) render(last.el, last.opts);
    }

    // the client approves in another tab: update the bar
    window.addEventListener('storage', (e) => {
        if (last && e.key === KEY(last.opts.clientId)) render(last.el, last.opts);
    });

    return { render };
})();