/* Notification bell (shared by the calendar, dashboard and client pages).
   Load after accounts.js and auth.js, then put <span id="notifMount"></span> where the bell should appear.
   It draws itself, injects its own styles, and does nothing for administrators or signed-out visitors. */
(() => {
    'use strict';
    if (typeof Auth === 'undefined') return;

    const CSS = `
.nf{position:relative}
.nf-btn{position:relative;display:grid;place-items:center;width:38px;height:38px;padding:0;border:1px solid #e8e8e8;border-radius:10px;background:#fff;color:#444;cursor:pointer;transition:border-color .15s,color .15s}
.nf-btn:hover,.nf-btn[aria-expanded="true"]{border-color:#e5b6ba;color:#a8161f}
.nf-btn svg{width:17px;height:17px}
.nf-badge{position:absolute;top:-6px;right:-6px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:#d4202c;color:#fff;font-family:inherit;font-size:10px;font-weight:700;line-height:18px;text-align:center;box-sizing:border-box}
.nf-badge[hidden]{display:none}
.nf-pop{display:none;position:absolute;right:0;top:calc(100% + 8px);z-index:600;width:350px;max-width:calc(100vw - 32px);border:1px solid #ececec;border-radius:12px;background:#fff;box-shadow:0 12px 36px rgba(0,0,0,.16);overflow:hidden;text-align:left}
.nf.open .nf-pop{display:block}
.nf-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:13px 16px;border-bottom:1px solid #f0f0f0}
.nf-head strong{font-size:13px;font-weight:600;color:#1f1f1f}
.nf-all{padding:0;border:0;background:none;color:#a8161f;font-family:inherit;font-size:11px;font-weight:600;cursor:pointer}
.nf-all:disabled{color:#b5b5b5;cursor:default}
.nf-list{max-height:380px;overflow-y:auto}
.nf-item{display:block;width:100%;padding:12px 16px 12px 28px;position:relative;border:0;border-bottom:1px solid #f4f4f4;background:#fff;text-align:left;font-family:inherit;cursor:pointer}
.nf-item:hover{background:#fafafa}
.nf-item.unread{background:#fff7f7}
.nf-item.unread::before{content:"";position:absolute;left:12px;top:17px;width:7px;height:7px;border-radius:50%;background:#d4202c}
.nf-title{display:block;color:#1f1f1f;font-size:12px;font-weight:600}
.nf-msg{display:block;margin-top:3px;color:#555;font-size:12px;line-height:1.45;word-break:break-word}
.nf-meta{display:block;margin-top:5px;color:#959595;font-size:10px}
.nf-empty{padding:30px 16px;color:#959595;font-size:12px;text-align:center}`;

    const BELL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"></path><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"></path></svg>';

    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    function ago(iso) {
        const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
        if (s < 60) return 'Just now';
        if (s < 3600) return Math.floor(s / 60) + ' min ago';
        if (s < 86400) return Math.floor(s / 3600) + ' h ago';
        if (s < 172800) return 'Yesterday';
        return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }

    function mount(host) {
        const me = Auth.current();
        if (!me || me.role === 'admin' || !host) return;

        if (!document.getElementById('nf-styles')) {
            const st = document.createElement('style');
            st.id = 'nf-styles';
            st.textContent = CSS;
            document.head.appendChild(st);
        }

        host.innerHTML = `
            <div class="nf">
                <button type="button" class="nf-btn" aria-label="Notifications" aria-expanded="false" aria-haspopup="true">
                    ${BELL}<span class="nf-badge" hidden></span>
                </button>
                <div class="nf-pop" role="region" aria-label="Notifications">
                    <div class="nf-head"><strong>Notifications</strong><button type="button" class="nf-all">Mark all as read</button></div>
                    <div class="nf-list"></div>
                </div>
            </div>`;

        const root = host.querySelector('.nf');
        const btn = host.querySelector('.nf-btn');
        const badge = host.querySelector('.nf-badge');
        const list = host.querySelector('.nf-list');
        const markAll = host.querySelector('.nf-all');

        /* Where a notification takes you.
           Clients: their client page, with the post open.
           PMs and executives: that client's calendar, on the right month, with the post open. */
        function linkFor(n) {
            const path = window.location.pathname.toLowerCase();

            if (me.role === 'client') {
                const base = /\/clients?\//.test(path) ? 'client.html' : '../Client/client.html';
                return base + (n.postId ? '?post=' + encodeURIComponent(n.postId) : '');
            }

            const base = /\/calendar\//.test(path) ? 'calendar.html' : '../Calendar/calendar.html';
            const q = [];
            if (n.clientId) q.push('client=' + encodeURIComponent(n.clientId));
            if (n.month) q.push('month=' + encodeURIComponent(n.month));
            if (n.postId) q.push('post=' + encodeURIComponent(n.postId));
            return base + (q.length ? '?' + q.join('&') : '');
        }

        function render() {
            const items = Auth.notificationsFor(me);
            const unread = items.filter(n => !n.read).length;

            badge.hidden = unread === 0;
            badge.textContent = unread > 9 ? '9+' : String(unread);
            btn.setAttribute('aria-label', unread ? `Notifications, ${unread} unread` : 'Notifications');
            markAll.disabled = unread === 0;

            list.innerHTML = items.length
                ? items.slice(0, 40).map(n => `
                    <button type="button" class="nf-item${n.read ? '' : ' unread'}" data-id="${esc(n.id)}">
                        <span class="nf-title">${esc(n.title)}</span>
                        <span class="nf-msg">${esc(n.message)}</span>
                        <span class="nf-meta">${me.role !== 'client' && n.clientName ? esc(n.clientName) + ' · ' : ''}${esc(ago(n.at))}</span>
                    </button>`).join('')
                : '<div class="nf-empty">No notifications yet.</div>';
        }

        function setOpen(open) {
            root.classList.toggle('open', open);
            btn.setAttribute('aria-expanded', String(open));
            if (open) render();
        }

        btn.addEventListener('click', () => setOpen(!root.classList.contains('open')));
        markAll.addEventListener('click', () => { Auth.markRead(me); render(); });
        list.addEventListener('click', e => {
            const row = e.target.closest('[data-id]');
            if (!row) return;
            const n = Auth.notificationsFor(me).find(x => x.id === row.dataset.id);
            Auth.markRead(me, [row.dataset.id]);
            if (n) window.location.href = linkFor(n);
        });

        document.addEventListener('click', e => { if (!root.contains(e.target)) setOpen(false); });
        document.addEventListener('keydown', e => { if (e.key === 'Escape') setOpen(false); });

        /* Updates live when another tab (e.g. a PM signed in on a second tab) creates a notification */
        window.addEventListener('storage', e => { if (e.key === Auth.KEY) render(); });
        setInterval(render, 60000);   // keeps "2 min ago" labels fresh

        render();
    }

    window.Notifications = { mount };

    document.addEventListener('DOMContentLoaded', () => mount(document.getElementById('notifMount')));
})();