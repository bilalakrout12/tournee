// Faux Firebase (compat 10) pour les tests de l'appli iPhone : Auth, Firestore avec règles de sécurité,
// stockage dans localStorage. window.__remote(chemin, données) simule une modification venue d'un autre appareil.
(function(){
 if (window.firebase) return;
 const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
 const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
 let store = load('__mockfs', {}); window.__fs = () => store;
 const accounts = load('__mockacc', {});
 let user = load('__mockuser', null); const subs = [];
 const OWNER = 'adnBdZKvrmXzPfxF4fvBExWlWer1';
 const persist = () => save('__mockfs', store);
 const fire = () => { save('__mockuser', user); subs.forEach(f => f(user)); };
 const err = c => { const e = new Error(c); e.code = c; return e; };
 const off = () => !!localStorage.getItem('__mockoffline');
 const clone = o => JSON.parse(JSON.stringify(o));
 const isOwner = () => !!user && user.uid === OWNER;
 const member = (st) => !!user && (isOwner() || !!st['members/' + user.uid]);
 // évaluation des règles (copie de firestore.rules), before = état avant, after = état après le lot
 function allowed(op, path, before, after) {
   const seg = path.split('/');
   if (seg[0] === 'users') return !!user && member(before) && user.uid === seg[1];
   if (seg[0] === 'invites' && seg.length === 2) {
     if (op === 'get' || op === 'list' || op === 'create' || op === 'delete') return isOwner();
     if (op === 'update') { if (isOwner()) return true; const r = before[path], n = after[path]; if (!user || !r) return false;
       const changed = Object.keys({ ...r, ...n }).filter(k => JSON.stringify(r[k]) !== JSON.stringify(n[k]));
       return r.usedBy == null && changed.every(k => k === 'usedBy' || k === 'usedAt') && n.usedBy === user.uid && !!after['members/' + user.uid]; }
   }
   if (seg[0] === 'members' && seg.length === 2) {
     const uid = seg[1];
     if (op === 'get') return !!user && (user.uid === uid || isOwner());
     if (op === 'list') return isOwner();
     if (op === 'delete') return isOwner();
     if (op === 'create') { const d = after[path]; if (!user || user.uid !== uid || before[path]) return false;
       if (!Object.keys(d).every(k => ['code', 'email', 'at'].includes(k))) return false;
       const ip = 'invites/' + d.code; return !!before[ip] && before[ip].usedBy == null && !!after[ip] && after[ip].usedBy === uid; }
     if (op === 'update') { const r = before[path], n = after[path]; if (!user || user.uid !== uid || !r) return false;
       return Object.keys({ ...r, ...n }).filter(k => JSON.stringify(r[k]) !== JSON.stringify(n[k])).every(k => k === 'email'); }
   }
   return false;
 }
 const lsn = [];
 function notifyCols(paths, before, pending) {
   lsn.forEach(l => { const ch = paths.filter(p => p.startsWith(l.path + '/') && !p.slice(l.path.length + 1).includes('/')).map(p => ({ type: store[p] === undefined ? 'removed' : before[p] === undefined ? 'added' : 'modified', doc: { id: p.slice(l.path.length + 1), data: () => clone(store[p] || before[p]), metadata: { hasPendingWrites: pending } } }));
     if (ch.length) setTimeout(() => l.next({ docChanges: () => ch }), 0); });
 }
 window.__remote = (path, data) => { const before = clone(store); if (data === null) delete store[path]; else store[path] = clone(data); persist(); notifyCols([path], before, false); };
 function commit(ops) {
   if (off()) throw err('unavailable');
   const after = clone(store);
   for (const o of ops) { if (o.op === 'set') after[o.path] = clone(o.v); else if (o.op === 'update') { if (!after[o.path]) { /* règle évaluée avec resource null */ } after[o.path] = { ...(after[o.path] || {}), ...clone(o.v) }; } else if (o.op === 'delete') delete after[o.path]; }
   for (const o of ops) { const op = o.op === 'set' ? (store[o.path] ? 'update' : 'create') : o.op; if (o.op === 'update' && !store[o.path]) throw err('permission-denied'); if (!allowed(op, o.path, store, after)) throw err('permission-denied'); }
   const before = store; store = after; persist(); window.__writes = (window.__writes || 0) + 1; notifyCols(ops.map(o => o.path), before, true);
 }
 const docApi = path => ({
   get: async () => { if (off()) throw err('unavailable'); if (!allowed('get', path, store, store)) throw err('permission-denied'); const v = store[path]; return { exists: v !== undefined, data: () => v && clone(v) }; },
   set: async v => commit([{ op: 'set', path, v }]),
   update: async v => commit([{ op: 'update', path, v }]),
   delete: async () => commit([{ op: 'delete', path }]),
   _path: path
 });
 const colApi = path => ({ onSnapshot: (next, error) => { const l = { path, next }; lsn.push(l); const docs = Object.keys(store).filter(k => k.startsWith(path + '/') && !k.slice(path.length + 1).includes('/')); setTimeout(() => next({ docChanges: () => docs.map(k => ({ type: 'added', doc: { id: k.slice(path.length + 1), data: () => clone(store[k]), metadata: { hasPendingWrites: false } } })) }), 0); return () => { const i = lsn.indexOf(l); if (i >= 0) lsn.splice(i, 1); }; }, get: async () => { if (off()) throw err('unavailable'); const seg = path.split('/'); if (!allowed(seg[0] === 'users' ? 'get' : 'list', seg[0] === 'users' ? path + '/x' : path + '/x', store, store)) throw err('permission-denied');
   const docs = Object.keys(store).filter(k => k.startsWith(path + '/') && !k.slice(path.length + 1).includes('/')).map(k => ({ id: k.slice(path.length + 1), data: () => clone(store[k]) })); return { forEach: f => docs.forEach(f), docs, size: docs.length }; } });
 const fsI = { enablePersistence: async () => {}, doc: docApi, collection: colApi, batch: () => { const ops = []; return { set: (d, v) => ops.push({ op: 'set', path: d._path, v }), update: (d, v) => ops.push({ op: 'update', path: d._path, v }), delete: d => ops.push({ op: 'delete', path: d._path }), commit: async () => commit(ops) }; } };
 const mkUser = () => user && { uid: user.uid, email: user.email || null, isAnonymous: !!user.isAnonymous, getIdToken: async () => 'idtok-' + user.uid, linkWithCredential: async cred => { if (accounts[cred.email]) throw err('auth/email-already-in-use'); if ((cred.pw || '').length < 6) throw err('auth/weak-password'); accounts[cred.email] = { pw: cred.pw, uid: user.uid }; save('__mockacc', accounts); user = { uid: user.uid, email: cred.email, isAnonymous: false }; save('__mockuser', user); return { user: mkUser() }; } };
 let n = Object.keys(accounts).length + Math.floor(Math.random() * 1000);
 const auI = {
   get currentUser() { return mkUser(); },
   onAuthStateChanged: f => { subs.push(u => f(mkUser())); setTimeout(() => f(mkUser()), 0); },
   signInAnonymously: async () => { if (off()) throw err('auth/network-request-failed'); user = { uid: 'anon' + (++n), email: null, isAnonymous: true }; fire(); },
   signInWithEmailAndPassword: async (e, p) => { const a = accounts[e]; if (!a || a.pw !== p) throw err('auth/invalid-credential'); user = { uid: a.uid, email: e, isAnonymous: false }; fire(); },
   createUserWithEmailAndPassword: async () => { throw err('auth/operation-not-allowed'); },
   signOut: async () => { user = null; fire(); }, sendPasswordResetEmail: async () => {}
 };
 const app = { firestore: () => fsI, auth: () => auI };
 window.firebase = { apps: [], initializeApp: () => { window.firebase.apps.push(app); return app; }, app: () => app, firestore: true, auth: { EmailAuthProvider: { credential: (email, pw) => ({ email, pw }) } } };
})();
