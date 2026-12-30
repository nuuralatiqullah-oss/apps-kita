(function () {
  const $ = sel => document.querySelector(sel);
  const app = $('#app'), nav = $('#nav'), sheet = $('#sheet'), toastBox = $('#toast');
  const store = window.store;
  const VERSION = '15'; // shown in Profile, so you can tell which copy a phone runs
  // Arriving from a "reset password" email.
  let recovering = window.KITA_RECOVERY;

  // ---------- language ----------
  let lang = localStorage.getItem('kita-lang') || ((navigator.language || '').toLowerCase().startsWith('ms') ? 'ms' : 'en');
  const pick = pair => pair[lang === 'ms' ? 1 : 0];
  const t = (key, ...args) => pick(window.TEXT[key]).replace(/\{(\d)\}/g, (_, i) => args[i]);
  const locale = () => (lang === 'ms' ? 'ms-MY' : 'en-MY');

  // ---------- helpers ----------
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const fromIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const today = () => iso(new Date());
  const dayNumber = s => Math.round(Date.UTC(...s.split('-').map((n, i) => (i === 1 ? n - 1 : +n))) / 864e5);
  const fmtDate = (s, opts) => fromIso(s).toLocaleDateString(locale(), opts || { weekday: 'short', day: 'numeric', month: 'short' });
  const rm = sen => (sen < 0 ? '-' : '') + 'RM' + (Math.abs(sen) / 100).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const toSen = v => Math.round(parseFloat(String(v).replace(',', '.')) * 100);
  function addMonths(s, n, anchor) {
    const d = fromIso(s), target = new Date(d.getFullYear(), d.getMonth() + n, 1);
    const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(anchor || d.getDate(), last));
    return iso(target);
  }

  const ICONS = {
    home: 'M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z',
    tasks: 'M12 3a9 9 0 100 18 9 9 0 000-18zM8 12l3 3 5-6',
    lists: 'M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1',
    calendar: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5',
    money: 'M3 7h16a2 2 0 012 2v9H3zM3 7l13-3v3M16 13h1',
    profile: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c0-4 4-6 8-6s8 2 8 6'
  };
  const icon = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[n]}"/></svg>`;

  // Drawn around the centre of its box, so it turns without wobbling.
  const SYNC = '<svg class="sync" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 0 1 13.66-5.66L20 8.5"/><path d="M20 3.5v5h-5"/><path d="M20 12a8 8 0 0 1-13.66 5.66L4 15.5"/><path d="M4 20.5v-5h5"/></svg>';

  // ---------- state ----------
  let data = null, tab = 'home', openList = null;
  let wishTab = 'mine', backTo = 'home', pushOn = false, calTab = 'month', selected = today(), shownMonth = today().slice(0, 7), moneyMonth = today().slice(0, 7);
  let authMode = 'signup';

  const all = kind => data.items.filter(i => i.kind === kind && !i.deleted_at);
  const byId = id => data.items.find(i => i.id === id);
  const nameOf = id => (data.me.user_id === id ? data.me.name : data.partner && data.partner.user_id === id ? data.partner.name : t('partner'));

  function toast(msg, ms) {
    (sheet.open ? sheet : document.body).appendChild(toastBox);
    toastBox.textContent = msg;
    toastBox.classList.add('on');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => toastBox.classList.remove('on'), ms || 3500);
  }

  // ---------- loading ----------
  async function refresh() {
    try {
      data = await store.load();
      if (!store.demo) localStorage.setItem('kita-cache', JSON.stringify(data));
      const old = data.items.filter(i => i.deleted_at && Date.now() - Date.parse(i.deleted_at) > 7 * 864e5).map(i => i.id);
      const photos = old.map(byId).filter(i => i.data.path).map(i => i.data.path);
      if (photos.length) await store.removePhotos(photos);
      if (old.length) { await store.purge(old); data.items = data.items.filter(i => !old.includes(i.id)); }
    } catch (e) {
      console.error(e);
      const cache = localStorage.getItem('kita-cache');
      if (!data && cache) data = JSON.parse(cache);
      toast(t('offline'));
    }
    render();
  }

  // Run a change, then reload. Returns false if it failed.
  async function act(fn) {
    try { await fn(); } catch (e) {
      console.error(e);
      toast(window.TEXT[e.message] ? t(e.message) : t('failed'));
      return false;
    }
    await refresh();
    toast('✓ ' + t('saved'), 1500);
    return true;
  }
  const trash = id => act(() => store.update(id, { deleted_at: new Date().toISOString() }));
  const patch = (item, change) => store.update(item.id, { data: Object.assign({}, item.data, change) });

  // ---------- bottom sheet form ----------
  let submitSheet = null, removeSheet = null;
  function field(f) {
    const v = f.value == null ? '' : f.value;
    if (f.type === 'chips') return `<fieldset><legend>${esc(f.label)}</legend><div class="choices ${f.tiles ? 'tiles4' : ''}">${f.options.map(([val, text, mark], i) => `<label class="choice"><input type="radio" name="${f.name}" value="${esc(val)}" ${String(val) === String(v) || (!f.options.some(o => String(o[0]) === String(v)) && !i) ? 'checked' : ''}><span>${mark ? `<i aria-hidden="true">${mark}</i>` : ''}${esc(text)}</span></label>`).join('')}</div></fieldset>`;
    if (f.type === 'textarea') return `<label>${esc(f.label)}<textarea name="${f.name}" rows="${f.rows || 4}" maxlength="${f.max || 2000}" ${f.required ? 'required' : ''}>${esc(v)}</textarea></label>`;
    if (f.type === 'checkbox') return `<label class="switch"><span>${esc(f.label)}</span><input type="checkbox" role="switch" name="${f.name}" ${v ? 'checked' : ''}></label>`;
    if (f.type === 'file') return `<label class="pick wide">📷 <span>${esc(f.label)}</span><input type="file" name="${f.name}" accept="image/*"></label>`;
    if (f.type === 'money') return `<label class="amount">${esc(f.label)}<span><b aria-hidden="true">RM</b><input name="${f.name}" inputmode="decimal" placeholder="0.00" maxlength="12" value="${esc(v)}" ${f.required ? 'required' : ''} autocomplete="off"></span></label>`;
    if (f.type === 'more') return `<details ${f.fields.some(x => x.value) ? 'open' : ''}><summary>${t('more')}</summary>${f.fields.map(field).join('')}</details>`;
    return `<label>${esc(f.label)}<input name="${f.name}" type="${f.type || 'text'}" value="${esc(v)}" ${f.required ? 'required' : ''} maxlength="${f.max || 120}" ${f.mode ? `inputmode="${f.mode}"` : ''} ${f.hint ? `placeholder="${esc(f.hint)}"` : ''}></label>`;
  }
  function ask(title, fields, onSave, onRemove) {
    submitSheet = onSave; removeSheet = onRemove || null;
    sheet.innerHTML = `<form><header><h2 tabindex="-1" autofocus>${esc(title)}</h2><button type="button" class="round" data-act="closeSheet" aria-label="${t('cancel')}">✕</button></header>
      ${fields.map(field).join('')}
      <footer>${onRemove ? `<button type="button" class="danger" data-act="sheetDelete">🗑️ ${t('delete')}</button>` : ''}<button class="primary" type="submit">${t('save')}</button></footer></form>`;
    sheet.showModal();
    sheet.scrollTop = 0;
  }
  // A message raised while a form is open has to sit above the form.
  sheet.addEventListener('close', () => document.body.appendChild(toastBox));
  sheet.addEventListener('change', e => {
    if (e.target.type === 'file') { const name = e.target.files[0] && e.target.files[0].name; if (name) e.target.previousElementSibling.textContent = name; return; }
    if (e.target.name !== 'type' || !sheet.querySelector('input[name=end]')) return;
    const repeat = sheet.querySelector(`input[name=repeat][value=${YEARLY.includes(e.target.value) ? 'yearly' : 'none'}]`);
    if (repeat) repeat.checked = true;
  });
  sheet.addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target, values = {};
    for (const el of form.elements) {
      if (!el.name || (el.type === 'radio' && !el.checked)) continue;
      values[el.name] = el.type === 'checkbox' ? el.checked : el.type === 'file' ? el.files[0] : el.value.trim();
    }
    if (form.dataset.busy) return;
    form.dataset.busy = '1';
    const ok = await submitSheet(values);
    delete form.dataset.busy;
    if (ok !== false) sheet.close();
  });

  // ---------- forms ----------
  function whoOptions() {
    const list = [['both', t('both')], [data.me.user_id, t('me')]];
    if (data.partner) list.push([data.partner.user_id, data.partner.name]);
    return list;
  }
  function taskForm(item) {
    const d = item ? item.data : { who: 'both', repeat: 'none' };
    ask(t(item ? 'editTask' : 'newTask'), [
      { name: 'title', label: t('what'), value: d.title, required: true, max: 300 },
      { name: 'who', label: t('who'), type: 'chips', value: d.who, options: whoOptions() },
      { name: 'due', label: t('due'), type: 'date', value: d.due },
      { name: 'repeat', label: t('repeat'), type: 'chips', value: d.repeat, options: ['none', 'daily', 'weekly', 'monthly'].map(k => [k, t(k)]) },
      { name: 'important', label: t('important'), type: 'checkbox', value: d.important }
    ], v => {
      if (!v.title) return false;
      if (v.repeat !== 'none' && !v.due) v.due = today();
      v.anchor = v.due ? fromIso(v.due).getDate() : null;
      return act(() => (item ? patch(item, v) : store.add('task', v)));
    }, item && (() => trash(item.id)));
  }
  async function toggleTask(item) {
    const d = item.data;
    if (d.done) return act(() => patch(item, { done: null }));
    return act(async () => {
      const repeats = d.repeat && d.repeat !== 'none';
      // The next copy carries the repeat on, so ticking twice cannot duplicate it.
      await patch(item, { done: today(), doneBy: data.me.user_id, repeat: 'none' });
      if (!repeats) return;
      let due = d.due || today();
      do {
        if (d.repeat === 'monthly') due = addMonths(due, 1, d.anchor);
        else { const n = fromIso(due); n.setDate(n.getDate() + (d.repeat === 'daily' ? 1 : 7)); due = iso(n); }
      } while (due <= today());
      await store.add('task', Object.assign({}, d, { due, done: null }));
    });
  }

  const EMOJI = { date_night: '☕', trip: '✈️', anniversary: '💞', bday: '🎂', keydate: '⭐', appointment: '📍', bill: '🧾', other: '📌' };
  const TYPES = Object.keys(EMOJI);
  const YEARLY = ['bday', 'anniversary'];
  const emoji = type => EMOJI[type] || EMOJI.other;
  function eventForm(item, preset) {
    const base = Object.assign({ date: selected, type: 'date_night' }, preset);
    base.repeat = base.repeat || (YEARLY.includes(base.type) ? 'yearly' : 'none');
    const d = item ? item.data : base;
    ask(t(item ? 'editEvent' : 'newEvent'), [
      { name: 'type', label: t('type'), type: 'chips', tiles: true, value: d.type, options: TYPES.map(k => [k, t(k), emoji(k)]) },
      { name: 'title', label: t('title'), value: d.title, required: true, hint: t('titleHint') },
      { name: 'date', label: t('dateHint'), type: 'date', value: d.date, required: true },
      { name: 'repeat', label: t('repeat'), type: 'chips', value: d.repeat, options: ['none', 'weekly', 'monthly', 'yearly'].map(k => [k, t(k)]) },
      // Only for a new event, so saving an edit cannot add the same line twice.
      ...(item ? [] : [
        { name: 'list', label: t('addToList'), type: 'chips', value: 'no', options: [['no', t('noList')], ...all('list').map(l => [l.id, l.data.name]), ['new', '+ ' + t('newList')]] },
        { name: 'listName', label: t('listName'), hint: t('plans') }
      ]),
      { type: 'more', fields: [
        { name: 'time', label: t('time'), type: 'time', value: d.time },
        { name: 'end', label: t('endDate'), type: 'date', value: d.end },
        { name: 'place', label: t('place'), value: d.place },
        { name: 'memo', label: t('memo'), type: 'textarea', rows: 3, value: d.memo, max: 500 }
      ] }
    ], v => {
      if (!v.title || !v.date) return false;
      if (v.end && v.end < v.date) { toast(t('badEnd')); return false; }
      if (v.end === v.date || v.repeat !== 'none') v.end = '';
      // Show the month of the next time it happens, not the year of birth.
      selected = nextDay(v) || v.date; shownMonth = selected.slice(0, 7);
      const { list = 'no', listName = '', ...event } = v;
      return act(async () => {
        if (item) return patch(item, event);
        await store.add('event', event);
        if (list === 'no') return;
        const target = list === 'new' ? (await store.add('list', { name: listName || t('plans') })).id : list;
        const day = fmtDate(event.date, { day: 'numeric', month: 'short', year: 'numeric' });
        await store.add('listitem', { list: target, text: `${event.title} · ${day}` });
      });
    }, item && (() => trash(item.id)));
  }
  // Birthdays and the anniversary come from the profiles, so nobody types them twice.
  function autoEvents() {
    const out = [];
    for (const p of [data.me, data.partner]) {
      if (p && p.birthday) out.push({ id: 'auto-' + p.user_id, auto: p === data.me ? 'editProfile' : 'partnerDate', data: { title: t('birthdayOf', p.name), date: p.birthday, type: 'bday', repeat: 'yearly' } });
    }
    const since = data.couple.together_since;
    if (since) out.push({ id: 'auto-since', auto: 'since', data: { title: t('ourAnniversary'), date: since, type: 'anniversary', repeat: 'yearly' } });
    return out;
  }
  const events = () => autoEvents().concat(all('event'));
  function occursOn(d, day) {
    if (day < d.date) return false;
    if (day === d.date) return true;
    if (d.end && (!d.repeat || d.repeat === 'none')) return day <= d.end;
    const a = fromIso(d.date), b = fromIso(day);
    const lastDay = new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate();
    const sameDom = b.getDate() === Math.min(a.getDate(), lastDay);
    if (d.repeat === 'weekly') return (dayNumber(day) - dayNumber(d.date)) % 7 === 0;
    if (d.repeat === 'monthly') return sameDom;
    if (d.repeat === 'yearly') return sameDom && a.getMonth() === b.getMonth();
    return false;
  }
  // The next day (today or later) on which an event happens, or null.
  function nextDay(d) {
    if (d.date > today()) return d.date;
    const day = new Date();
    for (let i = 0; i < 400; i++, day.setDate(day.getDate() + 1)) if (occursOn(d, iso(day))) return iso(day);
    return null;
  }
  const upcoming = () => events().map(e => ({ e, day: nextDay(e.data) })).filter(o => o.day)
    .sort((a, b) => a.day.localeCompare(b.day) || (a.e.data.time || '').localeCompare(b.e.data.time || ''));
  // "Coming up" looks three months ahead; the date tabs still list everything.
  const comingUp = () => upcoming().filter(o => o.day <= addMonths(today(), 3));
  function countdown(day) {
    const n = dayNumber(day) - dayNumber(today());
    return n === 0 ? t('today') : n === 1 ? t('tomorrow') : t('inDays', n);
  }
  // Age on a birthday, or years of an anniversary.
  function years(d, day) {
    const n = +day.slice(0, 4) - +d.date.slice(0, 4);
    if (!YEARLY.includes(d.type) || d.repeat !== 'yearly' || n < 1) return '';
    return t(d.type === 'bday' ? 'turns' : 'yearsOf', n);
  }
  function eventRow({ e, day }, showCountdown) {
    const d = e.data;
    const full = x => fmtDate(x, x.slice(0, 4) === today().slice(0, 4) ? undefined : { day: 'numeric', month: 'short', year: 'numeric' });
    const when = [showCountdown ? full(day) : t(d.type), d.time, d.end ? '→ ' + full(d.end) : '', years(d, day), d.place].filter(Boolean).join(' · ');
    return `<div class="todo"><span class="mark" aria-hidden="true">${emoji(d.type)}</span>
      <button class="grow" data-act="${e.auto || 'editEvent'}" data-id="${e.id}"><span>${esc(d.title)}</span><span class="muted">${esc(when)}</span>${!showCountdown && d.memo ? `<span class="muted">${esc(d.memo)}</span>` : ''}</button>
      ${showCountdown ? `<span class="pill">${countdown(day)}</span>` : `<button class="x" data-act="ics" data-id="${e.id}" aria-label="${t('addToPhone')}" title="${t('addToPhone')}">⤓</button>`}</div>`;
  }
  function downloadFile(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  // Calendar file with a reminder the day before; the phone's calendar imports it.
  function exportEvents(list) {
    const clean = x => x.replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
    const plain = day => day.replace(/-/g, '');
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Apps Kita//EN'];
    for (const item of list) {
      const d = item.data;
      const after = fromIso(d.end || d.date); after.setDate(after.getDate() + 1);
      lines.push('BEGIN:VEVENT', `UID:${item.id}@apps-kita`, `DTSTAMP:${stamp}`);
      if (d.time && !d.end) lines.push(`DTSTART:${plain(d.date)}T${d.time.replace(':', '')}00`, 'DURATION:PT1H');
      else lines.push(`DTSTART;VALUE=DATE:${plain(d.date)}`, `DTEND;VALUE=DATE:${plain(iso(after))}`);
      if (d.repeat && d.repeat !== 'none') lines.push(`RRULE:FREQ=${d.repeat.toUpperCase()}`);
      lines.push(`SUMMARY:${clean(d.title)}`);
      if (d.place) lines.push(`LOCATION:${clean(d.place)}`);
      if (d.memo) lines.push(`DESCRIPTION:${clean(d.memo)}`);
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${clean(d.title)}`, 'TRIGGER:-P1D', 'END:VALARM', 'END:VEVENT');
    }
    lines.push('END:VCALENDAR', '');
    downloadFile('kita.ics', lines.join('\r\n'), 'text/calendar');
  }

  // ---------- money ----------
  const DEFAULTS = { account: ['cash', 'bank'], category: ['food', 'house', 'transport', 'leisure'] };
  const label = item => item.data.key ? t(item.data.key) : item.data.name;
  function accountBalance(id) {
    const acc = byId(id);
    return all('entry').reduce((sum, e) => sum + (e.data.to === id ? e.data.amount : 0) - (e.data.from === id ? e.data.amount : 0), acc.data.opening || 0);
  }
  function entryForm(type, category) {
    const accounts = all('account').map(a => [a.id, label(a)]);
    const categories = all('category').map(c => [c.id, label(c)]);
    const fields = [{ name: 'amount', label: t('amount'), type: 'money', required: true }];
    if (type === 'expense') fields.push({ name: 'category', label: t('category'), type: 'chips', value: category, options: categories }, { name: 'from', label: t('from'), type: 'chips', options: accounts });
    if (type === 'income') fields.push({ name: 'to', label: t('to'), type: 'chips', options: accounts });
    if (type === 'transfer') fields.push({ name: 'from', label: t('from'), type: 'chips', options: accounts }, { name: 'to', label: t('to'), type: 'chips', value: accounts[1] && accounts[1][0], options: accounts });
    fields.push({ name: 'date', label: t('date'), type: 'date', value: today(), required: true }, { name: 'memo', label: t('memo') });
    ask(t(type), fields, v => {
      const amount = toSen(v.amount);
      if (!(amount > 0)) { toast(t('badAmount')); return false; }
      if (type === 'transfer' && v.from === v.to) { toast(t('sameAccount')); return false; }
      moneyMonth = v.date.slice(0, 7);
      return act(() => store.add('entry', Object.assign(v, { type, amount })));
    });
  }

  // ---------- daily question ----------
  const question = day => pick(window.QUESTIONS[dayNumber(day) % window.QUESTIONS.length]);
  const myAnswer = day => data.answers.find(a => a.day === day && a.user_id === data.me.user_id);
  function streak() {
    const counted = day => {
      const rows = data.answers.filter(a => a.day === day);
      return data.partner ? rows.length >= 2 : rows.length >= 1;
    };
    const d = new Date();
    if (!counted(iso(d))) d.setDate(d.getDate() - 1);
    let n = 0;
    while (counted(iso(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  // ---------- screens ----------
  const card = (title, body, cls, emoji) => `<section class="card ${cls || ''}">${title ? `<h3>${emoji ? `<span class="emo" aria-hidden="true">${emoji}</span>` : ''}${title}</h3>` : ''}${body}</section>`;
  const empty = (msg, emoji) => `<p class="muted center"><span class="illus" aria-hidden="true">${emoji}</span>${msg}</p>`;
  const floaters = '<div class="floaters" aria-hidden="true"><i>💚</i><i>✨</i><i>🧡</i><i>🌸</i></div>';
  // Only ever show a picture that is embedded image data, never a remote address.
  const face = (name, photo) => /^data:image\/(jpeg|png|webp);base64,/.test(photo || '')
    ? `<img class="face" src="${esc(photo)}" alt="">`
    : `<span class="face" aria-hidden="true">${esc(Array.from(name || '?')[0].toUpperCase())}</span>`;
  const greeting = () => { const h = new Date().getHours(); return t(h < 12 ? 'morning' : h < 19 ? 'afternoon' : 'evening'); };
  const themeCard = () => {
    const now = window.applyTheme();
    return `<div class="split three">${[['auto', 'themeAuto', '📱'], ['light', 'themeLight', '☀️'], ['dark', 'themeDark', '🌙']].map(([k, key, e]) => `<button class="${now === k ? 'primary small' : ''}" data-act="theme" data-id="${k}" aria-pressed="${now === k}">${e} ${t(key)}</button>`).join('')}</div>`;
  };
  const fab = (action, text, extra = '') => `<button class="fab" data-act="${action}" ${extra}>+ ${text}</button>`;

  function homeScreen() {
    const since = data.couple.together_since;
    const day = today(), mine = myAnswer(day);
    const theirs = data.partner && data.answers.find(a => a.day === day && a.user_id === data.partner.user_id);
    const week = Math.floor((dayNumber(day) + 3) / 7);
    const idea = pick(window.IDEAS[(week + Number(localStorage.getItem('kita-idea') || 0)) % window.IDEAS.length]);
    const note = all('note').slice(-1)[0];
    const soon = comingUp().slice(0, 4);
    const todo = all('task').filter(i => !i.data.done).length;
    const month = day.slice(0, 7);
    const spent = all('entry').filter(e => e.data.type === 'expense' && e.data.date.startsWith(month)).reduce((s, e) => s + e.data.amount, 0);

    let pairing = '';
    if (!data.partner && !store.demo) pairing = card(t('invite'), `<p class="muted">${t('inviteHelp')}</p>
      <p class="code">${esc(data.couple.invite_code)}</p>
      <button class="primary" data-act="shareCode">${t('share')}</button>
      <button data-act="join">${t('haveCode')}</button>`);

    return `<header class="hero">
        ${floaters}
        <div class="top"><span class="muted">${fmtDate(day, { weekday: 'long', day: 'numeric', month: 'long' })}</span><button class="round glass" data-act="refresh" aria-label="${t('refresh')}" title="${t('refresh')}">${SYNC}</button></div>
        <div class="pair">${face(data.me.name, data.me.photo)}<span class="heart" aria-hidden="true">❤️</span>${face(data.partner ? data.partner.name : '+', data.partner && data.partner.photo)}</div>
        <p class="muted">${greeting()}</p>
        <h1>${esc(t('hello', data.me.name))}</h1>
        ${since && since <= day
          ? `<button class="days" data-act="since"><b>${dayNumber(day) - dayNumber(since)}</b> ${t('daysTogether')}${data.partner ? ' · ' + esc(data.partner.name) : ''}</button>`
          : `<button class="days" data-act="since">${t('sinceWhen')}</button>`}
      </header>
      ${store.demo ? `<p class="banner">${t('demoNote')}</p>` : ''}
      ${pairing}
      ${card(t('qotd'), `<p class="big">${esc(question(day))}</p>
        ${mine ? `<p class="bubble"><b>${t('me')}:</b> ${esc(mine.body)}</p>` : ''}
        ${mine && theirs ? `<p class="bubble alt"><b>${esc(data.partner.name)}:</b> ${esc(theirs.body)}</p>` : ''}
        ${data.partner && !theirs && mine ? `<p class="muted">${t('waiting')}</p>` : ''}
        ${data.partner && !mine ? `<p class="muted">${t('hidden')}</p>` : ''}
        <div class="split"><span class="muted">${t('streak', streak())}</span><button class="primary small" data-act="answer">${t(mine ? 'editAnswer' : 'answer')}</button></div>`, 'accent', '💬')}
      ${card(t('note'), `${note ? `<p class="big">${esc(note.data.text)}</p><p class="muted">${esc(nameOf(note.created_by))}</p>` : `<p class="muted">${t('noNote')}</p>`}<button data-act="note">${t('writeNote')}</button>`, '', '💌')}
      ${card(t('comingUp'), soon.length ? soon.map(o => eventRow(o, true)).join('') : `<p class="muted">${t('nothingSoon')}</p>`, '', '🗓️')}
      ${card(t('idea'), `<p class="big">${esc(idea)}</p><div class="split"><button data-act="planIdea" data-id="${esc(idea)}">${t('planIt')}</button><button data-act="nextIdea">${t('another')}</button></div>`, '', '🎈')}
      <div class="tiles">
        <button data-act="tab" data-id="tasks">${icon('tasks')}<b>${t('tasks')}</b><span class="muted">${t('todo', todo)}</span></button>
        <button data-act="tab" data-id="money">${icon('money')}<b>${t('money')}</b><span class="muted">${t('spentMonth', rm(spent))}</span></button>
        <button data-act="tab" data-id="memories"><i aria-hidden="true">📸</i><b>${t('memories')}</b><span class="muted">${t('count', all('memory').length)}</span></button>
        <button data-act="tab" data-id="wishes"><i aria-hidden="true">🎁</i><b>${t('wishes')}</b><span class="muted">${t('count', all('wish').length)}</span></button>
      </div>`;
  }

  function tasksScreen() {
    const tasks = all('task');
    const open = tasks.filter(i => !i.data.done).sort((a, b) => (b.data.important - a.data.important) || (a.data.due || '9999').localeCompare(b.data.due || '9999'));
    const done = tasks.filter(i => i.data.done).sort((a, b) => b.data.done.localeCompare(a.data.done)).slice(0, 20);
    const row = i => {
      const d = i.data, who = d.done ? nameOf(d.doneBy) : d.who === 'both' ? t('both') : nameOf(d.who);
      return `<div class="todo ${d.done ? 'ticked' : ''}"><button class="tick" data-act="toggleTask" data-id="${i.id}" aria-label="${t('done')}: ${esc(d.title)}">${d.done ? '✓' : ''}</button>
        <button class="grow" data-act="editTask" data-id="${i.id}"><span>${d.important ? '❗ ' : ''}${esc(d.title)}</span>
        <span class="muted">${esc(who)}${d.due && !d.done ? ' · ' + fmtDate(d.due) : ''}${d.repeat && d.repeat !== 'none' ? ' · ↻' : ''}</span></button></div>`;
    };
    return `<h1>${t('tasks')}</h1>
      ${open.length ? card('', open.map(row).join('')) : empty(t('noTasks'), '🌿')}
      ${done.length ? card(t('done'), done.map(row).join('')) : ''}
      ${fab('newTask', t('newTask'))}`;
  }

  // A picture for a list, guessed from its name.
  const LIST_ICONS = [
    [/grocer|shop|market|dapur|barang|beli/i, '🛒'], [/film|movie|wayang|drama|series/i, '🎬'],
    [/food|eat|makan|cafe|restaurant|resto/i, '🍜'], [/place|trip|travel|outing|tempat|jalan|cuti/i, '📍'],
    [/gift|hadiah/i, '🎁'], [/plan|event|rancang|date/i, '🗓️']
  ];
  const listIcon = name => (LIST_ICONS.find(([words]) => words.test(name)) || [0, '📝'])[1];
  const progress = (done, total) => `<span class="bar" aria-hidden="true"><span style="width:${total ? Math.round(done / total * 100) : 0}%"></span></span>`;
  const listState = (done, total) => (!total ? t('emptyList') : done === total ? '✓ ' + t('allDone') : t('left', total - done));

  function listsScreen() {
    const items = all('listitem');
    const inList = id => items.filter(i => i.data.list === id);
    const list = openList && all('list').find(l => l.id === openList);
    if (!list) {
      const lists = all('list');
      const cards = lists.map(l => {
        const mine = inList(l.id), done = mine.filter(i => i.data.done).length;
        const preview = mine.filter(i => !i.data.done).slice(0, 3).map(i => i.data.text).join(' · ');
        return `<button class="card listcard" data-act="openList" data-id="${l.id}">
          <i aria-hidden="true">${listIcon(l.data.name)}</i>
          <span class="grow"><b>${esc(l.data.name)}</b>${preview ? `<span class="muted one">${esc(preview)}</span>` : ''}${progress(done, mine.length)}<span class="muted">${listState(done, mine.length)}</span></span>
          <span class="chev" aria-hidden="true">›</span></button>`;
      }).join('');
      return `<h1>${t('lists')}</h1>
        ${cards || empty(t('noLists'), '🛒')}
        ${fab('newList', t('newList'))}`;
    }
    const mine = inList(list.id);
    const open = mine.filter(i => !i.data.done), done = mine.filter(i => i.data.done);
    const row = i => `<div class="todo item ${i.data.done ? 'ticked' : ''}">
      <button class="check" data-act="toggleItem" data-id="${i.id}" aria-pressed="${!!i.data.done}" aria-label="${t('done')}: ${esc(i.data.text)}"><span class="tick" aria-hidden="true">${i.data.done ? '✓' : ''}</span><span class="grow">${esc(i.data.text)}</span></button>
      <button class="x" data-act="trash" data-id="${i.id}" aria-label="${t('delete')}: ${esc(i.data.text)}">✕</button></div>`;
    return `<button data-act="closeList">‹ ${t('back')}</button>
      <section class="card accent listhead"><i aria-hidden="true">${listIcon(list.data.name)}</i><div class="grow"><h1>${esc(list.data.name)}</h1>${progress(done.length, mine.length)}<span class="muted">${listState(done.length, mine.length)}</span></div></section>
      <form class="addbar" id="addItem"><input name="text" placeholder="${t('newItem')}" aria-label="${t('newItem')}" maxlength="200" autocomplete="off" enterkeyhint="done"><button class="primary" aria-label="${t('add')}">+</button></form>
      ${open.length ? card('', open.map(row).join('')) : ''}
      ${done.length ? card(`${t('done')} (${done.length})`, done.map(row).join(''), 'finished') : ''}
      ${mine.length ? '' : empty(t('noItems'), '✍️')}
      <button class="danger wide" data-act="deleteList" data-id="${list.id}">🗑️ ${t('deleteList')}</button>`;
  }

  function monthHeader(month, action) {
    return `<div class="split"><button data-act="${action}" data-id="-1" aria-label="‹">‹</button><b>${fromIso(month + '-01').toLocaleDateString(locale(), { month: 'long', year: 'numeric' })}</b><button data-act="${action}" data-id="1" aria-label="›">›</button></div>`;
  }

  const CAL_TABS = [['month', 'tabMonth', '🗓️'], ['bday', 'tabBirthdays', '🎂'], ['anniversary', 'tabAnniversary', '💞'], ['keydate', 'tabImportant', '⭐']];
  const calTabs = () => `<div class="tabs" role="tablist">${CAL_TABS.map(([id, key, mark]) => `<button role="tab" aria-selected="${calTab === id}" data-act="calTab" data-id="${id}"><i aria-hidden="true">${mark}</i>${t(key)}</button>`).join('')}</div>`;

  // Every birthday (or anniversary, or important date), soonest first.
  function dateList(type) {
    const rows = events().filter(e => e.data.type === type).map(e => ({ e, next: nextDay(e.data) }))
      .sort((a, b) => (a.next || '9999').localeCompare(b.next || '9999'));
    const add = { bday: 'addBirthday', anniversary: 'addAnniversary', keydate: 'addImportant' }[type];
    const row = ({ e, next }) => {
      const d = e.data;
      const sub = [fmtDate(d.date, { day: 'numeric', month: 'long', year: 'numeric' }), next ? years(d, next) : ''].filter(Boolean).join(' · ');
      return `<button class="card datecard" data-act="${e.auto || 'editEvent'}" data-id="${e.id}">
        <span class="datebox" aria-hidden="true"><b>${fromIso(next || d.date).getDate()}</b>${fromIso(next || d.date).toLocaleDateString(locale(), { month: 'short' })}</span>
        <span class="grow"><b>${esc(d.title)}</b><span class="muted">${esc(sub)}</span></span>
        <span class="pill">${next ? countdown(next) : t('passed')}</span></button>`;
    };
    return `${rows.length ? rows.map(row).join('') : empty(t(type === 'bday' ? 'noBirthdays' : type === 'anniversary' ? 'noAnniversaries' : 'noImportant'), emoji(type))}
      <button class="primary wide" data-act="quickEvent" data-id="${type}">+ ${t(add)}</button>`;
  }

  function calendarScreen() {
    const title = `<div class="top"><h1>${t('calendar')}</h1><button class="pill" data-act="tab" data-id="memories">📸 ${t('memories')}</button></div>`;
    if (calTab !== 'month') return `${title}${calTabs()}${dateList(calTab)}`;
    const list = events(), first = fromIso(shownMonth + '-01');
    const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const offset = (first.getDay() + 6) % 7; // weeks start on Monday
    let cells = '';
    for (let i = 0; i < 7; i++) cells += `<span class="muted">${new Date(2024, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'narrow' })}</span>`;
    cells += '<span></span>'.repeat(offset);
    for (let n = 1; n <= count; n++) {
      const s = shownMonth + '-' + String(n).padStart(2, '0');
      const marks = list.filter(e => occursOn(e.data, s));
      const icons = marks.slice(0, 2).map(e => emoji(e.data.type));
      if (all('memory').some(m => m.data.date === s)) icons.splice(1, 1, '📸');
      cells += `<button class="${s === selected ? 'sel' : ''} ${s === today() ? 'now' : ''}" data-act="pickDay" data-id="${s}" aria-label="${esc(fmtDate(s) + (marks.length ? ': ' + marks.map(e => e.data.title).join(', ') : ''))}">${n}<small aria-hidden="true">${icons.join('')}</small></button>`;
    }
    const onDay = list.filter(e => occursOn(e.data, selected)).sort((a, b) => (a.data.time || '').localeCompare(b.data.time || ''));
    const next = comingUp();
    const memories = all('memory').filter(m => m.data.date === selected);
    const dayRows = onDay.map(e => eventRow({ e, day: selected })).join('') + memories.map(m => memoryRow(m, m.data.memo)).join('');
    return `${title}${calTabs()}
      ${card('', monthHeader(shownMonth, 'month') + `<div class="grid">${cells}</div>${shownMonth !== today().slice(0, 7) || selected !== today() ? `<button data-act="goToday">${t('today')}</button>` : ''}`)}
      ${card(fmtDate(selected, { weekday: 'long', day: 'numeric', month: 'long' }), (dayRows || `<p class="muted">${t('noEvents')}</p>`) + `<button data-act="addOn">+ ${t('addOnDay')}</button>`)}
      ${card(t('comingUp'), next.length ? next.map(o => eventRow(o, true)).join('') : `<p class="muted">${t('nothingSoon')}</p>`, '', '🗓️')}
      ${list.length ? card('', `<button class="primary" data-act="icsAll">${t('allToPhone')}</button><p class="muted center">${t('remindHint')}</p>`) : ''}
      ${fab('newMemory', t('newMemory'), `data-id="${selected}" data-second`)}
      ${fab('newEvent', t('newEvent'))}`;
  }

  function moneyScreen() {
    const accounts = all('account'), categories = all('category');
    if (!accounts.length) return `<h1>${t('money')}</h1>${card('', `<p class="center"><span class="illus" aria-hidden="true">💰</span>${t('startMoney')}</p><button class="primary" data-act="startMoney">${t('start')}</button>`)}`;
    const entries = all('entry').filter(e => e.data.date.startsWith(moneyMonth)).sort((a, b) => b.data.date.localeCompare(a.data.date));
    const total = type => entries.filter(e => e.data.type === type).reduce((s, e) => s + e.data.amount, 0);
    const balance = accounts.reduce((s, a) => s + accountBalance(a.id), 0);
    const describe = d => {
      const name = id => { const i = byId(id); return i ? label(i) : '?'; };
      return d.type === 'expense' ? name(d.category) : d.type === 'income' ? t('income') : `${name(d.from)} → ${name(d.to)}`;
    };
    return `<h1>${t('money')}</h1>
      ${card('', monthHeader(moneyMonth, 'moneyMonth') + `<div class="stats"><div><span class="muted">${t('balance')}</span><b>${rm(balance)}</b></div><div><span class="muted">${t('spent')}</span><b>${rm(total('expense'))}</b></div><div><span class="muted">${t('net')}</span><b>${rm(total('income') - total('expense'))}</b></div></div>`, 'accent')}
      <div class="split three"><button class="primary small" data-act="entry" data-id="expense">− ${t('expense')}</button><button data-act="entry" data-id="income">+ ${t('income')}</button><button data-act="entry" data-id="transfer">⇄ ${t('transfer')}</button></div>
      ${card(t('accounts'), accounts.map(a => `<div class="line"><span>${esc(label(a))}</span><b>${rm(accountBalance(a.id))}</b></div>`).join('') + `<button data-act="newAccount">+ ${t('newAccount')}</button>`)}
      ${card(t('categories'), `<div class="chips">${categories.map(c => `<button data-act="spend" data-id="${c.id}">${esc(label(c))}<b>${rm(entries.filter(e => e.data.category === c.id).reduce((s, e) => s + e.data.amount, 0))}</b></button>`).join('')}<button data-act="newCategory">+ ${t('newCategory')}</button></div>`)}
      ${card(t('history'), entries.length ? entries.map(e => `<div class="todo"><span class="grow"><span>${esc(describe(e.data))}</span><span class="muted">${fmtDate(e.data.date)} · ${esc(nameOf(e.created_by))}${e.data.memo ? ' · ' + esc(e.data.memo) : ''}</span></span><b class="${e.data.type}">${e.data.type === 'expense' ? '−' : e.data.type === 'income' ? '+' : ''}${rm(e.data.amount)}</b><button class="x" data-act="trash" data-id="${e.id}" aria-label="${t('delete')}">✕</button></div>`).join('') : `<p class="muted">${t('noEntries')}</p>`)}`;
  }

  // Let the partner know; never blocks or fails the save itself.
  function tell(ok, type) {
    if (ok && type && !store.demo) {
      if (!data.partner) toast(t('notLinked'), 7000);
      else {
        const name = data.partner.name;
        store.notify(type)
          .then(r => toast(r && r.sent ? t('partnerTold', `${name} (📱 ${r.sent})`) : t('partnerNotTold', name), r && r.sent ? 5000 : 7000))
          .catch(() => toast(t('partnerNotTold', name), 7000));
      }
    }
    return ok;
  }
  const backLink = () => `<button data-act="tab" data-id="${backTo}">‹ ${t('back')}</button>`;
  const needsUpdate = () => (data.needsUpdate ? `<p class="banner">${t('runUpdate')}</p>` : '');

  const MEMORY = { date_night: '☕', trip: '✈️', other: '📸' };
  const memorySrc = d => d.photo || (data.urls && data.urls[d.path]);
  function memoryRow(m, when) {
    const d = m.data, src = memorySrc(d);
    return `<button class="recall" data-act="editMemory" data-id="${m.id}">
      ${src ? `<img src="${esc(src)}" alt="" loading="lazy">` : `<i aria-hidden="true">${MEMORY[d.type] || MEMORY.other}</i>`}
      <span><b><span aria-hidden="true">📸 </span>${esc(d.title)}</b><span class="muted">${esc([when, d.place].filter(Boolean).join(' · '))}</span></span></button>`;
  }
  function memoryForm(item, date) {
    const d = item ? item.data : { date: date || today(), type: 'date_night' };
    ask(t(item ? 'editMemory' : 'newMemory'), [
      { name: 'file', label: t(d.path || d.photo ? 'changePhoto' : 'addPhoto'), type: 'file' },
      { name: 'type', label: t('type'), type: 'chips', value: d.type, options: Object.keys(MEMORY).map(k => [k, t(k), MEMORY[k]]) },
      { name: 'title', label: t('title'), value: d.title, required: true, hint: t('memoryHint') },
      { name: 'date', label: t('date'), type: 'date', value: d.date, required: true },
      { name: 'place', label: t('place'), value: d.place },
      { name: 'memo', label: t('memo'), type: 'textarea', rows: 3, value: d.memo, max: 500 }
    ], async v => {
      if (!v.title || !v.date) return false;
      let picture = null;
      if (v.file) {
        try { picture = await fit(v.file, store.demo ? 640 : 1280); } catch (e) { toast(t('badPhoto')); return false; }
      }
      delete v.file;
      const ok = await act(async () => {
        const keep = item ? { path: d.path, photo: d.photo } : {};
        if (picture) {
          const saved = await store.uploadPhoto(picture);
          if (store.demo) keep.photo = saved; else keep.path = saved;
          if (d.path) await store.removePhotos([d.path]);
        }
        const next = Object.assign(keep, v);
        return item ? store.update(item.id, { data: next }) : store.add('memory', next);
      });
      return tell(ok, item ? null : 'memory');
    }, item && (() => trash(item.id)));
  }
  function memoriesScreen() {
    const list = all('memory').sort((a, b) => b.data.date.localeCompare(a.data.date));
    let month = '';
    const cards = list.map(i => {
      const d = i.data, src = memorySrc(d);
      const head = d.date.slice(0, 7) !== month ? `<h2 class="month">${fromIso(d.date).toLocaleDateString(locale(), { month: 'long', year: 'numeric' })}</h2>` : '';
      month = d.date.slice(0, 7);
      return `${head}<button class="card memory" data-act="editMemory" data-id="${i.id}">
        ${src ? `<img src="${esc(src)}" alt="${esc(d.title)}" loading="lazy">` : ''}
        <b>${MEMORY[d.type] || MEMORY.other} ${esc(d.title)}</b>
        <span class="muted">${esc([fmtDate(d.date), d.place, nameOf(i.created_by)].filter(Boolean).join(' · '))}</span>
        ${d.memo ? `<span>${esc(d.memo)}</span>` : ''}</button>`;
    }).join('');
    return `${backLink()}<h1>${t('memories')}</h1>${needsUpdate()}
      ${cards || empty(t('noMemories'), '📸')}
      ${fab('newMemory', t('newMemory'))}`;
  }

  function wishForm(item) {
    const d = item ? item.data : {};
    ask(t(item ? 'editWish' : 'newWish'), [
      { name: 'title', label: t('wishWhat'), value: d.title, required: true },
      { name: 'price', label: t('price'), type: 'money', value: d.price },
      { name: 'link', label: t('link'), type: 'url', value: d.link, max: 500, hint: 'https://' },
      { name: 'memo', label: t('memo'), type: 'textarea', rows: 3, value: d.memo, max: 500 }
    ], v => (v.title ? act(() => (item ? patch(item, v) : store.add('wish', v))).then(ok => tell(ok, item ? null : 'wish')) : false),
    item && (() => trash(item.id)));
  }
  function wishesScreen() {
    const me = data.me.user_id, mine = wishTab === 'mine';
    const list = all('wish').filter(w => (w.created_by === me) === mine);
    const partnerName = data.partner ? data.partner.name : t('partner');
    const row = w => {
      const d = w.data;
      const claim = !mine && (data.claims || []).find(c => c.wish_id === w.id);
      const price = toSen(d.price);
      return `<section class="card">
        <p class="big">🎁 ${esc(d.title)}</p>
        ${price > 0 ? `<p>${rm(price)}</p>` : ''}
        ${d.memo ? `<p class="muted">${esc(d.memo)}</p>` : ''}
        ${/^https?:\/\//i.test(d.link || '') ? `<p><a href="${esc(d.link)}" target="_blank" rel="noopener noreferrer">${t('openLink')} ↗</a></p>` : ''}
        ${mine ? `<button data-act="editWish" data-id="${w.id}">${t('edit')}</button>`
          : claim ? `<button class="primary" data-act="unclaim" data-id="${w.id}">✓ ${t('claimed')}</button>`
          : `<button data-act="claim" data-id="${w.id}">🤫 ${t('claim')}</button>`}</section>`;
    };
    return `${backLink()}<h1>${t('wishes')}</h1>${needsUpdate()}
      <div class="tabs two" role="tablist">${[['mine', t('myWishes'), '🙋'], ['theirs', t('theirWishes', partnerName), '💝']].map(([id, text, mark]) => `<button role="tab" aria-selected="${wishTab === id}" data-act="wishTab" data-id="${id}"><i aria-hidden="true">${mark}</i>${esc(text)}</button>`).join('')}</div>
      ${mine ? '' : `<p class="muted center">${t('claimHint')}</p>`}
      ${list.length ? list.map(row).join('') : empty(t(mine ? 'noWishes' : 'noTheirWishes'), '🎁')}
      ${mine ? fab('newWish', t('newWish')) : ''}`;
  }

  // ---------- notifications ----------
  const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  async function subscription() {
    if (!canPush()) return null;
    const reg = await navigator.serviceWorker.getRegistration();
    return reg ? reg.pushManager.getSubscription() : null;
  }
  const keyBytes = key => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  function notifyCard() {
    if (store.demo) return '';
    const body = !canPush() ? `<p class="muted">${t('pushInstall')}</p>`
      : pushOn ? `<p>✓ ${t('pushIsOn')}</p><button data-act="testPush">${t('pushTest')}</button><button class="danger" data-act="pushOff">${t('pushTurnOff')}</button>`
      : `<p class="muted">${t('pushWhat')}</p><button class="primary" data-act="pushOn">${t('pushTurnOn')}</button>`;
    return card(t('notifications'), body, '', '🔔');
  }

  function recoveryScreen() {
    nav.hidden = true;
    app.innerHTML = `<div class="auth"><h1>${t('newPassword')}</h1><form id="recover">
      <label>${t('password')}<input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
      <button class="primary">${t('save')}</button></form></div>`;
  }

  function profileScreen() {
    const gone = data.items.filter(i => i.deleted_at);
    const title = i => i.data.title || i.data.name || i.data.text || i.data.memo || (i.data.key && t(i.data.key)) || (i.data.amount && rm(i.data.amount)) || i.kind;
    const p = data.partner;
    return `<h1>${t('profile')}</h1>
      ${card('', `<div class="photo">${face(data.me.name, data.me.photo)}<label class="pick">📷 ${t(data.me.photo ? 'changePhoto' : 'addPhoto')}<input type="file" id="photo" accept="image/*"></label>${data.me.photo ? `<button class="danger" data-act="removePhoto">${t('removePhoto')}</button>` : ''}</div>
        <p class="big">${esc(data.me.name)}</p><p class="muted">${t('birthday')}: ${data.me.birthday ? fmtDate(data.me.birthday, { dateStyle: 'medium' }) : '—'}</p>
        <p class="muted">${t('partnerIs')}: ${p ? esc(p.name) + (p.birthday ? ' · ' + fmtDate(p.birthday, { day: 'numeric', month: 'long' }) : '') : t('notJoined')}</p>
        <button data-act="editProfile">${t('editProfile')}</button><button data-act="since">${t('togetherSince')}: ${data.couple.together_since ? fmtDate(data.couple.together_since, { dateStyle: 'medium' }) : '—'}</button>`)}
      ${notifyCard()}
      ${card(t('language'), `<div class="split"><button class="${lang === 'en' ? 'primary small' : ''}" data-act="lang" data-id="en">English</button><button class="${lang === 'ms' ? 'primary small' : ''}" data-act="lang" data-id="ms">Bahasa Melayu</button></div>`)}
      ${card(t('appearance'), themeCard(), '', '🎨')}
      ${card(t('install'), `<p class="muted">${t('installAndroid')}</p><p class="muted">${t('installIos')}</p>`)}
      ${card(t('trash'), gone.length ? gone.map(i => `<div class="line"><span>${esc(title(i))}</span><button data-act="restore" data-id="${i.id}">${t('restore')}</button></div>`).join('') : `<p class="muted">${t('empty')}</p>`)}
      ${card('', `<button class="refresh-row" data-act="refresh">${SYNC}<span>${t('refresh')}</span></button>${store.demo ? '' : `<button data-act="changePassword">🔑 ${t('changePassword')}</button>`}<button data-act="export">${t('download')}</button><button class="danger" data-act="signOut">${t(store.demo ? 'wipeDemo' : 'signOut')}</button>`)}
      <p class="muted center">Apps Kita · ${t('version', VERSION)}</p>`;
  }

  function authScreen() {
    nav.hidden = true;
    const signup = authMode === 'signup';
    app.innerHTML = `<div class="auth enter">${floaters}<div class="top"><span></span><button class="round glass" data-act="refresh" aria-label="${t('refresh')}" title="${t('refresh')}">${SYNC}</button></div><img src="icons/icon-192.png" alt="" width="96" height="96"><h1>Apps Kita</h1><p class="muted">${t('tagline')}</p>
      <form id="auth">
        ${store.demo || signup ? `<label>${t('yourName')}<input name="name" required maxlength="60" autocomplete="name"></label>` : ''}
        ${store.demo ? '' : `<label>${t('email')}<input name="email" type="email" required autocomplete="email"></label>
        <label>${t('password')}<span class="pw"><input name="password" type="password" required minlength="8" autocomplete="${signup ? 'new-password' : 'current-password'}"><button type="button" data-act="showPassword" aria-label="${t('show')}">👁️</button></span></label>`}
        <button class="primary">${t(store.demo ? 'tryDemo' : signup ? 'signUp' : 'signIn')}</button>
      </form>
      ${store.demo ? `<p class="banner">${t('demoNote')}</p>` : `<button data-act="authMode">${t(signup ? 'haveAccount' : 'newHere')}</button>${signup ? '' : `<button data-act="forgot">${t('forgot')}</button>`}`}
      <div class="split"><button data-act="lang" data-id="en">English</button><button data-act="lang" data-id="ms">Bahasa Melayu</button></div>${themeCard()}</div>`;
  }

  const NAV = ['home', 'tasks', 'lists', 'calendar', 'money', 'profile'];
  const SCREENS = { memories: memoriesScreen, wishes: wishesScreen, home: homeScreen, tasks: tasksScreen, lists: listsScreen, calendar: calendarScreen, money: moneyScreen, profile: profileScreen };

  function render() {
    document.documentElement.lang = lang;
    if (recovering) return recoveryScreen();
    if (!data) return authScreen();
    nav.hidden = false;
    nav.innerHTML = NAV.map(k => `<button data-act="tab" data-id="${k}" ${k === tab ? 'aria-current="page"' : ''}>${icon(k)}<span>${t(k)}</span></button>`).join('');
    // Keep whatever is half-typed when the partner's change arrives.
    const input = $('#addItem input');
    const typed = input ? { value: input.value, focus: document.activeElement === input, list: openList } : null;
    app.innerHTML = SCREENS[tab]();
    const screen = tab + (openList || '') + (tab === 'calendar' ? calTab : tab === 'wishes' ? wishTab : '');
    app.classList.toggle('enter', screen !== render.last);
    render.last = screen;
    const again = $('#addItem input');
    if (typed && again && typed.list === openList) { again.value = typed.value; if (typed.focus) again.focus(); }
  }

  // ---------- actions ----------
  const shift = (month, n) => addMonths(month + '-01', n).slice(0, 7);
  const ACTIONS = {
    tab(id) { if ((id === 'memories' || id === 'wishes') && tab !== id) backTo = tab; tab = id; openList = null; render(); window.scrollTo(0, 0); },
    closeSheet() { sheet.close(); },
    async sheetDelete() { if (confirm(t('sure')) && await removeSheet()) sheet.close(); },
    lang(id) { lang = id; localStorage.setItem('kita-lang', id); render(); },
    theme(id) { window.applyTheme(id); render(); },
    showPassword() { const i = $('input[name=password]'); i.type = i.type === 'password' ? 'text' : 'password'; },
    async refresh(id, button) {
      button.classList.add('busy');
      const veil = document.createElement('div');
      veil.className = 'veil';
      veil.setAttribute('role', 'status');
      veil.innerHTML = `<div>${SYNC}<span>${t('updating')}</span></div>`;
      document.body.appendChild(veil);
      const shown = new Promise(done => setTimeout(done, 700)); // long enough to see, not to wait
      // Fetch a newer version of the app if there is one, then start afresh.
      try {
        const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
        if (reg) await Promise.race([reg.update(), new Promise(done => setTimeout(done, 4000))]);
      } catch (e) { /* offline: reload from the saved copy */ }
      await shown;
      location.reload();
    },
    authMode() { authMode = authMode === 'signup' ? 'signin' : 'signup'; render(); },
    async shareCode() {
      const text = t('shareText', data.couple.invite_code) + ' ' + location.href.split('#')[0];
      try {
        if (navigator.share) await navigator.share({ text });
        else { await navigator.clipboard.writeText(text); toast(t('copied')); }
      } catch (e) { /* share sheet closed */ }
    },
    join() {
      ask(t('haveCode'), [{ name: 'code', label: t('code'), required: true, max: 12 }], v => act(() => store.join(v.code)));
    },
    since() {
      ask(t('sinceWhen'), [{ name: 'since', label: t('date'), type: 'date', value: data.couple.together_since }],
        v => act(() => store.updateCouple({ together_since: v.since || null })));
    },
    editProfile() {
      ask(t('editProfile'), [
        { name: 'name', label: t('yourName'), value: data.me.name, required: true, max: 60 },
        { name: 'birthday', label: t('birthday'), type: 'date', value: data.me.birthday }
      ], v => (v.name ? act(() => store.updateProfile({ name: v.name, birthday: v.birthday || null })) : false));
    },
    answer() {
      const day = today(), mine = myAnswer(day);
      ask(question(day), [{ name: 'body', label: t('answer'), type: 'textarea', value: mine && mine.body, required: true }],
        v => (v.body ? act(() => store.answer(day, v.body)).then(ok => tell(ok, mine ? null : 'answer')) : false));
    },
    note() {
      ask(t('writeNote'), [{ name: 'text', label: t('note'), type: 'textarea', required: true, max: 300 }],
        v => (v.text ? act(() => store.add('note', v)).then(ok => tell(ok, 'note')) : false));
    },
    nextIdea() { localStorage.setItem('kita-idea', Number(localStorage.getItem('kita-idea') || 0) + 1); render(); },
    planIdea(title) { selected = today(); eventForm(null, { title }); },
    newTask() { taskForm(); },
    editTask(id) { taskForm(byId(id)); },
    toggleTask(id) { return toggleTask(byId(id)); },
    newList() {
      ask(t('newList'), [{ name: 'name', label: t('listName'), required: true }],
        v => (v.name ? act(async () => { openList = (await store.add('list', v)).id; }) : false));
    },
    openList(id) { openList = id; render(); },
    closeList() { openList = null; render(); },
    deleteList(id) { if (confirm(t('sure'))) { openList = null; return trash(id); } },
    toggleItem(id) { const i = byId(id); return act(() => patch(i, { done: !i.data.done })); },
    trash(id) { return trash(id); },
    restore(id) { return act(() => store.update(id, { deleted_at: null })); },
    newEvent() { eventForm(); },
    addOn() {
      sheet.innerHTML = `<header><h2 tabindex="-1" autofocus>${esc(fmtDate(selected, { weekday: 'long', day: 'numeric', month: 'long' }))}</h2><button type="button" class="round" data-act="closeSheet" aria-label="${t('cancel')}">✕</button></header>
        <div class="actions"><button type="button" class="primary" data-act="newEvent">🗓️ ${t('newEvent')}</button><button type="button" data-act="newMemory" data-id="${selected}">📸 ${t('newMemory')}</button></div>`;
      sheet.showModal();
    },
    editEvent(id) { eventForm(byId(id)); },
    ics(id) { exportEvents(events().filter(e => e.id === id)); },
    icsAll() { exportEvents(events().filter(e => nextDay(e.data))); },
    removePhoto() { if (confirm(t('sure'))) return savePhoto(null); },
    newMemory(date) { memoryForm(null, date); },
    editMemory(id) { memoryForm(byId(id)); },
    newWish() { wishForm(); },
    editWish(id) { wishForm(byId(id)); },
    wishTab(id) { wishTab = id; render(); },
    claim(id) { return act(() => store.claim(id)); },
    unclaim(id) { return act(() => store.unclaim(id)); },
    forgot() {
      ask(t('forgot'), [{ name: 'email', label: t('email'), type: 'email', required: true }], async v => {
        try { await store.resetPassword(v.email); } catch (e) { toast(e.message, 6000); return false; }
        sheet.close();
        toast(t('resetSent'), 8000);
      });
    },
    changePassword() {
      ask(t('changePassword'), [{ name: 'password', label: t('password'), type: 'password', required: true }], async v => {
        if (v.password.length < 8) { toast(t('shortPassword')); return false; }
        try { await store.changePassword(v.password); } catch (e) { toast(e.message, 6000); return false; }
        sheet.close();
        toast('✓ ' + t('saved'));
      });
    },
    async pushOn() {
      try {
        if (await Notification.requestPermission() !== 'granted') return toast(t('pushBlocked'), 6000);
        const reg = await navigator.serviceWorker.ready;
        const key = await store.pushKey();
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
        await store.savePush(sub.toJSON(), lang);
        pushOn = true;
        render();
      } catch (e) { console.error(e); toast(t('pushSetup'), 7000); }
    },
    async pushOff() {
      const sub = await subscription();
      if (sub) { await store.dropPush(sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
      pushOn = false;
      render();
    },
    async testPush() {
      try { toast(t((await store.notify('test')).sent ? 'pushSent' : 'pushSetup'), 6000); }
      catch (e) { toast(t('pushSetup'), 7000); }
    },
    calTab(id) { calTab = id; render(); },
    quickEvent(type) { eventForm(null, { type }); },
    goToday() { selected = today(); shownMonth = selected.slice(0, 7); render(); },
    partnerDate() { toast(t('partnerDate')); },
    pickDay(id) { selected = id; render(); },
    month(n) { shownMonth = shift(shownMonth, +n); selected = shownMonth === today().slice(0, 7) ? today() : shownMonth + '-01'; render(); },
    moneyMonth(n) { moneyMonth = shift(moneyMonth, +n); render(); },
    startMoney() {
      return act(async () => {
        for (const kind of ['account', 'category']) for (const key of DEFAULTS[kind]) await store.add(kind, { key });
      });
    },
    entry(type) { entryForm(type); },
    spend(id) { entryForm('expense', id); },
    newAccount() {
      ask(t('newAccount'), [{ name: 'name', label: t('name'), required: true }, { name: 'opening', label: t('opening'), type: 'money' }],
        v => (v.name ? act(() => store.add('account', { name: v.name, opening: toSen(v.opening) || 0 })) : false));
    },
    newCategory() {
      ask(t('newCategory'), [{ name: 'name', label: t('name'), required: true }],
        v => (v.name ? act(() => store.add('category', v)) : false));
    },
    export() { downloadFile('apps-kita-data.json', JSON.stringify(data, null, 2), 'application/json'); },
    async signOut() {
      if (!confirm(t('sure'))) return;
      if (pushOn) await ACTIONS.pushOff();
      await store.signOut();
      localStorage.removeItem('kita-cache');
      data = null; tab = 'home'; openList = null; authMode = 'signin';
      window.scrollTo(0, 0);
      render();
    }
  };

  let busy = false;
  document.addEventListener('click', async e => {
    const el = e.target.closest('[data-act]');
    if (!el || busy) return;
    busy = true; // ignore double taps while a change is being saved
    try { await ACTIONS[el.dataset.act](el.dataset.id, el); } finally { busy = false; }
  });

  // Cut a square from the middle and shrink it, so it stays small to store and sync.
  async function fit(file, max) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.8);
    } finally { URL.revokeObjectURL(url); }
  }
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 320;
      canvas.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 320, 320);
      return canvas.toDataURL('image/jpeg', 0.82);
    } finally { URL.revokeObjectURL(url); }
  }
  async function savePhoto(photo) {
    // A database set up before photos existed needs supabase/add-photo.sql once.
    if (!store.demo && data.me.photo === undefined) return toast(t('photoSetup'), 7000);
    await act(() => store.updateProfile({ photo }));
  }
  app.addEventListener('change', async e => {
    if (e.target.id !== 'photo' || !e.target.files[0]) return;
    let photo;
    try { photo = await shrink(e.target.files[0]); } catch (err) { return toast(t('badPhoto')); }
    await savePhoto(photo);
  });

  app.addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target;
    if (form.dataset.busy) return;
    form.dataset.busy = '1';
    if (form.id === 'addItem') {
      const text = form.text.value.trim(), list = openList;
      if (text) {
        form.text.value = '';
        if (!await act(() => store.add('listitem', { list, text }))) form.text.value = text;
        const input = $('#addItem input'); if (input) input.focus();
      }
    } else if (form.id === 'recover') {
      try {
        await store.changePassword(form.password.value);
        recovering = false;
        history.replaceState(null, '', location.pathname);
        await boot();
        toast('✓ ' + t('saved'));
      } catch (err) { toast(err.message, 6000); }
    } else if (form.id === 'auth') {
      try {
        const v = Object.fromEntries(new FormData(form));
        if (store.demo) await store.start(v.name.trim() || 'Kita');
        else if (authMode === 'signup') await store.signUp(v.email.trim(), v.password, v.name.trim());
        else await store.signIn(v.email.trim(), v.password);
        await boot();
      } catch (err) {
        toast(err.message === 'confirm_email' ? t('confirmEmail') : err.message);
      }
    }
    delete form.dataset.busy;
  });

  async function boot() {
    if (!await store.session()) return render();
    await refresh();
    store.onChange(refresh);
    if (!store.demo) subscription().then(sub => { if (sub && Notification.permission === 'granted') { pushOn = true; render(); } }).catch(() => {});
  }
  // Pick up the partner's changes when the app comes back to the front.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && data && !sheet.open) refresh(); });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
  boot();
})();
