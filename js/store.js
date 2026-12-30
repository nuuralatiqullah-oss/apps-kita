// Data layer. Two versions with the same methods: Supabase (shared between two
// phones) and Demo (this phone only, used until config.js is filled in).
(function () {
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

  function demoStore() {
    const KEY = 'kita-demo';
    const read = () => JSON.parse(localStorage.getItem(KEY) || 'null');
    const write = db => localStorage.setItem(KEY, JSON.stringify(db));
    const edit = fn => { const db = read(); fn(db); write(db); };
    return {
      demo: true,
      async session() { return !!read(); },
      async start(name) {
        write({ me: { user_id: 'me', name, birthday: null }, couple: { together_since: null, invite_code: null }, items: [], answers: [] });
      },
      async signOut() { localStorage.removeItem(KEY); },
      async load() {
        const db = read();
        return { me: db.me, partner: null, couple: db.couple, items: db.items, answers: db.answers, claims: [], urls: {} };
      },
      async updateProfile(patch) { edit(db => Object.assign(db.me, patch)); },
      async updateCouple(patch) { edit(db => Object.assign(db.couple, patch)); },
      async add(kind, data) {
        const row = { id: uid(), kind, data, created_by: 'me', created_at: new Date().toISOString(), deleted_at: null };
        edit(db => db.items.push(row));
        return row;
      },
      async update(id, patch) { edit(db => Object.assign(db.items.find(i => i.id === id) || {}, patch)); },
      async purge(ids) { edit(db => { db.items = db.items.filter(i => !ids.includes(i.id)); }); },
      async uploadPhoto(dataUrl) { return dataUrl; },
      async removePhotos() {},
      async claim() {},
      async unclaim() {},
      async answer(day, body) {
        edit(db => {
          db.answers = db.answers.filter(a => a.day !== day);
          db.answers.push({ day, user_id: 'me', body });
        });
      },
      onChange() {}
    };
  }

  function cloudStore(url, key) {
    const sb = window.supabase.createClient(url, key);
    const must = ({ data, error }) => { if (error) throw error; return data; };
    let myId = null, coupleId = null, channel = null;
    const signed = {}; // photo path -> { url, until }
    async function photoUrls(paths) {
      const need = paths.filter(p => !signed[p] || signed[p].until < Date.now());
      if (need.length) {
        const { data } = await sb.storage.from('memories').createSignedUrls(need, 3600);
        for (const f of data || []) if (f.signedUrl) signed[f.path] = { url: f.signedUrl, until: Date.now() + 3000e3 };
      }
      return Object.fromEntries(paths.filter(p => signed[p]).map(p => [p, signed[p].url]));
    }
    const push = body => sb.functions.invoke('push', { body }).then(must);
    return {
      demo: false,
      async session() {
        const { data } = await sb.auth.getSession();
        myId = data.session ? data.session.user.id : null;
        return !!myId;
      },
      async signIn(email, password) { must(await sb.auth.signInWithPassword({ email, password })); },
      async signUp(email, password, name) {
        const data = must(await sb.auth.signUp({ email, password, options: { data: { name } } }));
        if (!data.session) throw new Error('confirm_email');
      },
      async signOut() {
        if (channel) { sb.removeChannel(channel); channel = null; }
        await sb.auth.signOut();
      },
      async join(code) { must(await sb.rpc('join_couple', { code })); },
      async load() {
        const { data } = await sb.auth.getUser();
        const user = data.user;
        if (!user) throw new Error('not signed in');
        myId = user.id;
        must(await sb.rpc('ensure_profile', { my_name: user.user_metadata.name || user.email.split('@')[0] }));
        const [profiles, couples, items, answers] = await Promise.all([
          sb.from('profiles').select('*'),
          sb.from('couples').select('*'),
          // newest first, so the newest rows survive the server's row limit
          sb.from('items').select('*').order('created_at', { ascending: false }).limit(1000),
          sb.from('answers').select('*').order('day', { ascending: false }).limit(800)
        ]).then(results => results.map(must));
        coupleId = couples[0].id;
        // Missing until supabase/update-2.sql has been run.
        const claims = await sb.from('wish_claims').select('*');
        return {
          needsUpdate: !!claims.error,
          claims: claims.data || [],
          urls: await photoUrls(items.filter(i => i.kind === 'memory' && i.data.path).map(i => i.data.path)).catch(() => ({})),
          me: profiles.find(p => p.user_id === myId),
          partner: profiles.find(p => p.user_id !== myId) || null,
          couple: couples[0],
          items: items.reverse(),
          answers
        };
      },
      async updateProfile(patch) { must(await sb.from('profiles').update(patch).eq('user_id', myId)); },
      async updateCouple(patch) { must(await sb.from('couples').update(patch).eq('id', coupleId)); },
      async add(kind, data) {
        return must(await sb.from('items').insert({ couple_id: coupleId, kind, data }).select().single());
      },
      async update(id, patch) { must(await sb.from('items').update(patch).eq('id', id)); },
      async purge(ids) { must(await sb.from('items').delete().in('id', ids)); },
      async uploadPhoto(dataUrl) {
        const path = `${myId}/${uid()}.jpg`;
        const blob = await (await fetch(dataUrl)).blob();
        must(await sb.storage.from('memories').upload(path, blob, { contentType: 'image/jpeg' }));
        return path;
      },
      async removePhotos(paths) { must(await sb.storage.from('memories').remove(paths)); },
      async claim(wishId) { must(await sb.from('wish_claims').insert({ wish_id: wishId })); },
      async unclaim(wishId) { must(await sb.from('wish_claims').delete().eq('wish_id', wishId)); },
      async resetPassword(email) { must(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname })); },
      async changePassword(password) { must(await sb.auth.updateUser({ password })); },
      async pushKey() { return (await push({ type: 'key' })).key; },
      async savePush(sub, lang) {
        must(await sb.from('push_subs').delete().eq('endpoint', sub.endpoint));
        must(await sb.from('push_subs').insert({ endpoint: sub.endpoint, sub, lang }));
      },
      async dropPush(endpoint) { must(await sb.from('push_subs').delete().eq('endpoint', endpoint)); },
      async notify(type) { return push({ type }); },
      async answer(day, body) {
        // Update first: the column grants do not allow a plain upsert.
        const changed = must(await sb.from('answers').update({ body })
          .eq('couple_id', coupleId).eq('day', day).eq('user_id', myId).select());
        if (!changed.length) must(await sb.from('answers').insert({ couple_id: coupleId, day, body }));
      },
      onChange(fn) {
        if (channel) return;
        let timer;
        const later = () => { clearTimeout(timer); timer = setTimeout(fn, 300); };
        channel = sb.channel('kita').on('postgres_changes', { event: '*', schema: 'public' }, later).subscribe();
      }
    };
  }

  const cfg = window.KITA_CONFIG || {};
  window.store = cfg.supabaseUrl && cfg.supabaseKey ? cloudStore(cfg.supabaseUrl.trim().replace(/(\/(rest|auth)\/v1.*|\/+)$/, ''), cfg.supabaseKey.trim()) : demoStore();
})();
