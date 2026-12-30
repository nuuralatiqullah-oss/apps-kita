// Clicks through demo mode in a phone-sized browser. Usage: node tests/ui.js [screenshot-dir]
const http = require('http'), fs = require('fs'), path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const root = path.join(__dirname, '..');
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const shots = process.argv[2];

(async () => {
  const server = http.createServer((req, res) => {
    let file = path.join(root, decodeURIComponent(req.url.split('?')[0]));
    if (file.endsWith(path.sep)) file += 'index.html';
    // The test always runs in demo mode, whatever config.js holds.
    if (file === path.join(root, 'config.js')) { res.writeHead(200, { 'content-type': types['.js'] }); return res.end('window.KITA_CONFIG = {};'); }
    fs.readFile(file, (err, body) => {
      res.writeHead(err ? 404 : 200, { 'content-type': types[path.extname(file)] || 'text/plain' });
      res.end(body);
    });
  }).listen(0);
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const context = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined, locale: 'en-MY' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', d => d.accept());
  const click = (act, id) => page.click(`[data-act="${act}"]${id ? `[data-id="${id}"]` : ''}`);
  const save = async () => { await page.click('dialog button[type=submit]'); await page.waitForSelector('dialog[open]', { state: 'detached' }); };
  const choose = (name, value) => page.click(`label.choice:has(input[name=${name}][value=${value}])`);
  const has = async text => assert((await page.textContent('#app')).includes(text), 'missing: ' + text);
  const shot_now = async name => shots && page.screenshot({ path: path.join(shots, name + '.png') });
  const shot = async name => shots && await page.waitForTimeout(3800) === undefined && page.screenshot({ path: path.join(shots, name + '.png') });

  await page.goto(url);
  await page.fill('input[name=name]', 'Aina <b>');
  await page.click('#auth .primary');
  await has('Hi, Aina <b>');

  await click('since'); await page.fill('input[name=since]', '2020-01-01'); await save();
  await has('days together');
  await click('answer'); await page.fill('textarea[name=body]', 'Teh tarik'); await save();
  await has('Teh tarik'); await has('1 day streak');
  await click('note'); await page.fill('textarea[name=text]', 'Drive safe'); await save();
  await has('Drive safe');
  await click('planIdea'); await save();

  await click('tab', 'tasks'); await click('newTask');
  await page.fill('input[name=title]', 'Pay water bill');
  await choose('repeat', 'monthly'); await save();
  await click('toggleTask');
  assert.strictEqual(await page.locator('.todo').count(), 2, 'repeating task makes the next one');
  assert.strictEqual(await page.locator('.todo.ticked').count(), 1);
  await shot('tasks');

  await click('tab', 'lists'); await click('newList'); await page.fill('input[name=name]', 'Groceries'); await save();
  await page.fill('#addItem input', 'Eggs'); await page.press('#addItem input', 'Enter'); await has('Eggs');
  await page.fill('#addItem input', 'Fresh milk'); await page.click('#addItem button'); await has('Fresh milk'); await has('2 left');
  await page.click('.item .check:has-text("Fresh milk")'); await has('Done (1)'); await has('1 left'); await shot('listdetail');
  await page.click('.item.ticked .check'); await has('2 left');
  await page.click('.item:has-text("Fresh milk") .x'); await has('1 left');
  await click('toggleItem'); assert.strictEqual(await page.locator('.todo.ticked').count(), 1);
  await click('trash'); assert.strictEqual(await page.locator('.todo').count(), 0);

  await click('tab', 'calendar'); await click('newEvent');
  await page.fill('input[name=title]', 'Anniversary dinner'); await page.click('summary'); await page.fill('input[name=time]', '20:00'); await save();
  await has('Anniversary dinner');
  const download = page.waitForEvent('download');
  await page.locator('[data-act=ics]').first().click();
  assert(fs.readFileSync(await (await download).path(), 'utf8').includes('BEGIN:VEVENT'));
  // birthdays repeat every year; the anniversary appears by itself
  await click('calTab', 'bday'); await click('quickEvent', 'bday');
  assert(await page.isChecked('input[name=repeat][value=yearly]'));
  await shot('form');
  await page.fill('input[name=title]', 'Mak birthday'); await page.fill('input[name=date]', '1970-12-31'); await save();
  await has('Mak birthday'); await has('Age ');
  await shot('birthdays');
  await click('calTab', 'anniversary'); await has('Our anniversary');
  await click('calTab', 'month');
  await click('newEvent'); await choose('type', 'trip');
  await page.fill('input[name=title]', 'Langkawi'); await page.fill('input[name=date]', '2030-05-01'); await page.click('summary'); await page.fill('input[name=end]', '2030-05-03'); await save();
  await click('pickDay', '2030-05-02'); await has('Langkawi');
  await click('goToday');
  const soonCard = page.locator('.card', { has: page.locator('h3', { hasText: 'Coming up' }) });
  assert(!(await soonCard.textContent()).includes('Langkawi'), 'coming up stops at three months');
  const whole = page.waitForEvent('download'); await click('icsAll');
  const ics = fs.readFileSync(await (await whole).path(), 'utf8');
  assert(ics.includes('RRULE:FREQ=YEARLY') && ics.includes('DTSTART;VALUE=DATE:19701231') && ics.includes('DTEND;VALUE=DATE:20300504') && ics.includes('BEGIN:VALARM'));
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('calendar');
  if (shots) await page.screenshot({ path: path.join(shots, 'calfull.png'), fullPage: true });

  await click('tab', 'money'); await click('startMoney');
  await click('entry', 'income'); await page.fill('input[name=amount]', '3000'); await save();
  await click('entry', 'expense'); await page.fill('input[name=amount]', '12,50'); await save();
  await has('RM2,987.50'); await has('RM12.50');
  await click('entry', 'transfer'); await page.fill('input[name=amount]', '100'); await save();
  await has('RM2,987.50');
  await shot('money');

  await click('tab', 'home'); await click('tab', 'memories'); await click('newMemory');
  const snap = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 500; const g = c.getContext('2d'); g.fillStyle = '#58a'; g.fillRect(0, 0, 800, 500); g.fillStyle = '#fb7'; g.fillRect(0, 320, 800, 180); return c.toDataURL('image/png').split(',')[1]; });
  await page.setInputFiles('dialog input[type=file]', { name: 'sea.png', mimeType: 'image/png', buffer: Buffer.from(snap, 'base64') });
  await page.fill('input[name=title]', 'Sunset in Melaka'); await save();
  await has('Sunset in Melaka'); await page.waitForSelector('.memory img');
  await shot('memories');
  await click('tab', 'home'); await click('tab', 'wishes'); await click('newWish');
  await page.fill('input[name=title]', 'Running shoes'); await page.fill('input[name=price]', '250');
  await page.fill('input[name=link]', 'https://example.com/shoes'); await save();
  await has('Running shoes'); await has('RM250.00'); await shot('wishes');
  await click('wishTab', 'theirs'); await has('has not added a wish');

  // calendar: today's memory is listed under its date; more can be added from there
  await click('tab', 'calendar'); await click('calTab', 'month');
  await has('Sunset in Melaka');
  await click('addOn'); await page.waitForSelector('dialog [data-act=newEvent]'); await shot_now('choose');
  await page.click('dialog [data-act=newMemory]'); await page.fill('input[name=title]', 'Last year picnic');
  await page.fill('input[name=date]', await page.evaluate(() => { const d = new Date(); d.setFullYear(d.getFullYear() - 1); return d.toLocaleDateString('en-CA'); }));
  await save();
  await click('tab', 'memories'); await has('Last year picnic');
  await click('tab', 'calendar'); await has('Sunset in Melaka');

  // a new event can also be put on a list, new or existing
  await click('tab', 'calendar'); await click('newEvent');
  if (await page.isVisible('input[name=listName]')) throw new Error('list name should be hidden until "new list" is chosen');
  await page.fill('input[name=title]', 'Zoo day'); await choose('list', 'new'); await page.fill('input[name=listName]', 'Outings');
  await shot_now('eventlist'); await save();
  await click('newEvent'); await page.fill('input[name=title]', 'Cinema night');
  await page.click('dialog label.choice:has-text("Outings")'); await save();
  await click('tab', 'lists'); await shot('lists'); await page.click('text=Outings'); await has('Zoo day ·'); await has('Cinema night ·');

  await click('tab', 'profile'); await has('Recently deleted'); await has('version 14');
  const picture = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 600;
    const g = c.getContext('2d'); g.fillStyle = '#7ab'; g.fillRect(0, 0, 900, 600); g.fillStyle = '#fc9'; g.beginPath(); g.arc(450, 300, 180, 0, 7); g.fill();
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.setInputFiles('#photo', { name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(picture, 'base64') });
  await page.waitForSelector('.photo img');
  assert.deepStrictEqual(await page.$eval('.photo img', i => [i.naturalWidth, i.naturalHeight]), [320, 320]);
  await shot('profile');
  await click('tab', 'home'); await page.waitForSelector('.pair img'); await click('tab', 'profile');
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  await click('theme', 'dark'); assert.strictEqual(await theme(), 'dark');
  await click('theme', 'light'); assert.strictEqual(await theme(), 'light');
  assert((await page.getAttribute('meta[name=viewport]', 'content')).includes('maximum-scale=1'));
  const reloaded = page.waitForEvent('load');
  await page.click('[data-act=refresh]');
  await page.waitForSelector('.veil .sync');
  if (shots) { await page.waitForTimeout(350); await shot_now('refresh'); }
  await reloaded;
  await page.waitForSelector('text=Hi, Aina'); assert.strictEqual(await theme(), 'light', 'theme is remembered');
  await click('tab', 'profile');
  await click('restore');
  await click('lang', 'ms'); await has('Bahasa');
  await click('tab', 'home'); await has('Soalan hari ini');
  await shot('home');
  await click('tab', 'profile'); await click('theme', 'dark'); await click('tab', 'home'); await shot('dark');
  await click('tab', 'profile'); await click('theme', 'light'); await click('signOut'); await shot('login');
  await page.fill('input[name=name]', 'Aina'); await page.click('#auth .primary');
  await page.reload(); await page.waitForSelector('text=Soalan hari ini');

  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true); await page.reload(); await page.waitForSelector('text=Soalan hari ini');
  assert.deepStrictEqual(errors, []);
  console.log('UI checks passed');
  await browser.close(); server.close();
})().catch(e => { console.error(e); process.exit(1); });
