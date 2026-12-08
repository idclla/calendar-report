/* auth.js */

/* Shared sign-in + session helpers (Auth). Load after accounts.js.
   Uses the same data key and session shape as the original app, so everything stays compatible. */
(() => {
    'use strict';

    const KEY = 'cc-portal-v2';           // app data
    const SKEY = 'cc-session-v1';          // session (per browser tab)

    const admins = () => (typeof ADMIN_ACCOUNTS !== 'undefined' ? ADMIN_ACCOUNTS : []);
    const filePMs = () => (typeof PM_ACCOUNTS !== 'undefined' ? PM_ACCOUNTS : []);
    const fileExecs = () => (typeof EXEC_ACCOUNTS !== 'undefined' ? EXEC_ACCOUNTS : []);
    const fileClients = () => (typeof CLIENT_ACCOUNTS !== 'undefined' ? CLIENT_ACCOUNTS : []);

    function load() {
        let d; try { d = JSON.parse(localStorage.getItem(KEY)); } catch (e) { }
        d = d && typeof d === 'object' ? d : {};
        d.nextId = d.nextId || 1;
        ['pms', 'execs', 'clients', 'posts'].forEach(k => { if (!Array.isArray(d[k])) d[k] = []; });
        return d;
    }
    function save(d) {
        try { localStorage.setItem(KEY, JSON.stringify(d)); return true; } catch (e) { return false; }
    }

    const genPw = () => {
        const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const bytes = new Uint32Array(10);
        window.crypto.getRandomValues(bytes);
        return [...bytes].map(n => chars[n % chars.length]).join('');
    };

    const sameEmail = (a, b) => (a || '').toLowerCase() === (b || '').toLowerCase();

    /* ----- session ----- */
    function getSession() { try { return JSON.parse(sessionStorage.getItem(SKEY)); } catch (e) { return null; } }
    function setSession(s) { sessionStorage.setItem(SKEY, JSON.stringify(s)); }
    function signOut(loginUrl) { sessionStorage.removeItem(SKEY); if (loginUrl) window.location.replace(loginUrl); }

    /* ----- accounts.js logins -> saved data -----
       Adds every project manager, executive and client listed in accounts.js to the saved data
       if it isn't there yet (matched by email). Existing accounts are never changed, so changed
       passwords stick. Project managers go first so clients can be linked to their PM. */
    function seed() {
        const d = load();
        let changed = false;
        const add = (list, a, extra = {}) => {
            if (!a || !a.email || list.some(x => sameEmail(x.email, a.email))) return;
            list.push({ id: d.nextId++, name: a.name, email: a.email, password: a.password, pwChanged: false, ...extra });
            changed = true;
        };
        filePMs().forEach(a => add(d.pms, a));
        fileExecs().forEach(a => add(d.execs, a));
        fileClients().forEach(a => {
            const owner = a.pm ? d.pms.find(m => sameEmail(m.email, a.pm)) : null;
            add(d.clients, a, { pmId: owner ? owner.id : null });
        });
        if (changed) save(d);
    }

    /* ----- sign in: returns { role, name } or null ----- */
    function login(email, password) {
        const e = String(email || '').trim().toLowerCase();
        const ok = a => (a.email || '').toLowerCase() === e && a.password === password;

        const ad = admins().find(ok);
        if (ad) { setSession({ role: 'admin', email: ad.email }); return { role: 'admin', name: ad.name }; }

        /* Make sure accounts.js logins exist in the saved data, then check only the saved data,
           so a changed password replaces the one in the file. */
        seed();
        const d = load();

        const pm = d.pms.find(ok);
        const ex = d.execs.find(ok);
        const c = d.clients.find(ok);

        if (pm) { setSession({ role: 'pm', id: pm.id }); return { role: 'pm', name: pm.name }; }
        if (ex) { setSession({ role: 'exec', id: ex.id }); return { role: 'exec', name: ex.name }; }
        if (c) { setSession({ role: 'client', id: c.id }); return { role: 'client', name: c.name }; }
        return null;
    }

    /* ----- who is signed in right now (checked against the saved data) ----- */
    function current() {
        const s = getSession(); if (!s) return null;
        if (s.role === 'admin') {
            const a = admins().find(x => x.email === s.email);
            return a ? { role: 'admin', name: a.name, email: a.email } : null;
        }
        const d = load();
        const list = s.role === 'pm' ? d.pms : s.role === 'exec' ? d.execs : s.role === 'client' ? d.clients : [];
        const u = list.find(x => x.id === s.id);
        return u ? { role: s.role, id: u.id, name: u.name, email: u.email } : null;
    }

    /* Change the signed-in user's password. Admins can't: their password lives in accounts.js. */
    function changePassword(newPassword) {
        const s = getSession();
        if (!s || s.role === 'admin' || !newPassword) return false;
        const d = load();
        const list = s.role === 'pm' ? d.pms : s.role === 'exec' ? d.execs : s.role === 'client' ? d.clients : [];
        const u = list.find(x => x.id === s.id);
        if (!u) return false;
        u.password = newPassword;
        u.pwChanged = true;
        return save(d);
    }

    /* Put at the top of a protected page: sends visitors without the right role to the login page */
    function requireRole(roles, loginUrl) {
        const u = current();
        if (!u || !roles.includes(u.role)) { window.location.replace(loginUrl); return null; }
        return u;
    }

    /* Where each role lands after signing in. base = path from the current page to the project root.
       Admins manage accounts, clients go to their own client page, PMs and execs use the dashboard. */
    function homeFor(role, base = '../') {
        return role === 'admin' ? base + 'Admin/admin.html'
            : role === 'client' ? base + 'Clients/client.html'
                : base + 'Dashboard/dashboard.html';
    }

    /* ----- notifications -----
       Stored in the app data (data.notifications). Each one lists who it is for ("pm:1", "client:3", ...)
       and who has already read it, so every person has their own read state. */
    const keyOf = (role, id) => role + ':' + id;
    const sameSet = (a, b) => a.length === b.length && a.every(k => b.includes(k));

    /* Who should hear about something on a client's calendar?
       roles: any of 'client', 'pm' (that client's PM), 'exec' (all executives). The person acting is left out. */
        function audience(clientId, roles, actor) {
        seed();   // make sure accounts.js executives exist in the saved data
        const d = load();
        const c = d.clients.find(x => x.id === clientId);
        const keys = [];
        if (roles.includes('client') && c) keys.push(keyOf('client', c.id));
        if (roles.includes('pm') && c && c.pmId) keys.push(keyOf('pm', c.pmId));
        if (roles.includes('exec')) d.execs.forEach(x => keys.push(keyOf('exec', x.id)));
        const self = actor ? keyOf(actor.role, actor.id) : null;
        return [...new Set(keys)].filter(k => k !== self);
    }

    /* n: { to: [keys], clientId, month, postId, title, message, dedupe }
       A repeat of the same "dedupe" event that nobody has read yet updates the existing notification
       instead of adding another one, so a flurry of edits doesn't spam anyone. */
    function notify(n) {
        const to = [...new Set(n.to || [])];
        if (!to.length) return;
        const d = load();
        if (!Array.isArray(d.notifications)) d.notifications = [];
        const c = d.clients.find(x => x.id === n.clientId);
        const dk = n.dedupe ? n.clientId + ':' + n.dedupe : null;
        const now = new Date().toISOString();

        const prior = dk && d.notifications.find(x => x.dedupe === dk && !(x.readBy || []).length && sameSet(x.to || [], to));
        if (prior) {
            Object.assign(prior, { title: n.title, message: n.message, month: n.month || '', postId: n.postId || '', at: now });
        } else {
            d.notifications.push({
                id: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
                to, clientId: n.clientId, clientName: c ? c.name : '', month: n.month || '', postId: n.postId || '',
                title: n.title, message: n.message, dedupe: dk, at: now, readBy: []
            });
        }
        d.notifications = d.notifications.slice(-300);
        save(d);
    }

    function notificationsFor(user) {
        if (!user || user.role === 'admin') return [];
        const k = keyOf(user.role, user.id);
        return (load().notifications || [])
            .filter(n => (n.to || []).includes(k))
            .sort((a, b) => b.at.localeCompare(a.at))
            .map(n => ({ ...n, read: (n.readBy || []).includes(k) }));
    }

    /* ids = array of notification ids, or omit to mark everything read */
    function markRead(user, ids) {
        if (!user || user.role === 'admin') return;
        const k = keyOf(user.role, user.id);
        const d = load();
        let changed = false;
        (d.notifications || []).forEach(n => {
            if ((n.to || []).includes(k) && !(n.readBy || []).includes(k) && (!ids || ids.includes(n.id))) {
                n.readBy = [...(n.readBy || []), k];
                changed = true;
            }
        });
        if (changed) save(d);
    }

    window.Auth = {
        KEY, load, save, genPw, seed, login, current, changePassword, requireRole, homeFor, signOut,
        audience, notify, notificationsFor, markRead
    };
})();