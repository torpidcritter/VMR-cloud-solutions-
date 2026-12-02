const { chromium } = require('playwright');
const fs = require('fs');
const { B, SHOTS, FIX, OUT, SERVER_LOG, ok } = require('./env');
const shot = async (p, name) => p.screenshot({ path: `${SHOTS}/admin/${name}.png`, fullPage: true });
const log = (...a) => console.log(...a);
async function login(b, email, password, xff, extra = {}) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { 'x-forwarded-for': xff }, ...extra });
  const p = await ctx.newPage();
  await p.goto(B + '/admin/login'); await p.fill('#email', email); await p.fill('#password', password); await p.click('button[type=submit]');
  await p.waitForURL(/\/admin(\?.*)?$|change-password/, { timeout: 8000 }).catch(() => {});
  return { ctx, p };
}
const toast = (p, text) => p.waitForSelector(`text=${text}`, { timeout: 10000 });

(async () => {
  const b = await chromium.launch();
  // Failed attempts first: wrong password, unknown account, a password typed into the email box
  const bad = await login(b, 'viewer@example.test', 'wrong-password-9', '203.0.113.61');
  ok('wrong password stays on sign-in', bad.p.url().includes('/admin/login'));
  await login(b, 'ghost@example.test', 'whatever-123', '203.0.113.61');
  await login(b, 'hunter2-secret', 'whatever-123', '203.0.113.61');

  const { ctx, p } = await login(b, 'owner@example.test', 'test-pass-1234', '203.0.113.62');
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(`${p.url()}: ${m.text()}`));

  // ---- Sign-ins tab
  await p.goto(B + '/admin/activity?tab=signins');
  const s = await p.textContent('main');
  ok('failed sign-ins card', (await p.locator('text=Failed sign-ins, last 24 hours').locator('xpath=..').textContent()).replace(/\s+/g, ' ').trim(), (t) => /^[1-9]\d*\s?Failed sign-ins/.test(t));
  ok('sign-ins show the outcome', [s.includes('Wrong password'), s.includes('No such account')], [true, true]); ok('a password typed as the email is masked', [s.includes('(not an email address)'), s.includes('hunter2')], [true, false]);
  await p.selectOption('#outcome', 'failed'); await p.click('button:has-text("Apply filters")'); await p.waitForURL(/outcome=failed/);
  ok('failed filter', await p.locator('tbody tr').count(), 3); ok('failed filter hides successes', await p.locator('tbody >> text=Signed in').count(), 0);
  await shot(p, '81-signins');

  // ---- Client and candidate views are logged; audit trail link
  await p.goto(B + '/admin/clients'); await p.click('tbody tr a >> nth=0'); await p.waitForURL(/clients\/[0-9a-f-]{36}/);
  const clientName = (await p.textContent('h1')).trim();
  await p.reload(); // a second look within 30 minutes is not logged again
  await p.click('a:has-text("Audit trail")'); await p.waitForURL(/activity\?entity=client&id=/);
  const trail = await p.locator('tbody tr').allTextContents();
  ok('one client\'s audit trail', [trail.length >= 3, trail.filter((t) => t.includes('Viewed client')).length >= 1, await p.locator('text=Showing the history of one record').count()], [true, true, 1]);
  await p.goto(B + '/admin/candidates'); await p.click('tbody tr a >> nth=0'); await p.waitForURL(/candidates\/[0-9a-f-]{36}/);
  await p.goto(B + '/admin/activity?action=view'); ok('record views logged', await p.locator('tbody tr').count(), (n) => n >= 1);

  // ---- Filters on the activity log
  await p.goto(B + '/admin/activity');
  await p.selectOption('#entity', 'client'); await p.fill('#q', clientName.slice(0, 6)); await p.click('button:has-text("Apply filters")'); await p.waitForURL(/entity=client/);
  ok('record type filter', await p.locator('tbody tr').count(), (n) => n >= 1);
  const r = await p.request.get(B + '/admin/activity?from=2026-02-31&to=2026-99-99&user=junk&action=%27%3B--'); ok('junk filters are harmless', r.status(), 200);
  await p.goto(B + '/admin/activity'); await shot(p, '82-activity');
  const csv = await p.request.get(B + '/admin/api/activity-export?action=view'); const csvText = await csv.text();
  ok('activity csv', [csv.status(), csvText.split('\r\n').length - 1 >= 1], [200, true]);
  const csv2 = await p.request.get(B + '/admin/api/activity-export?tab=signins&outcome=failed'); ok('sign-ins csv', [csv2.status(), (await csv2.text()).split('\r\n').length - 1], [200, 3]);

  // ---- User page: recent sign-ins
  await p.goto(B + '/admin/users'); await p.click('a:has-text("View Only")'); await p.waitForURL(/users\/[0-9a-f-]{36}/);
  ok('user page lists their sign-ins', (await p.locator('text=Recent sign-ins').locator('xpath=ancestor::section[1]').textContent().catch(async () => await p.textContent('main'))).includes('Wrong password'));
  await shot(p, '83-user-signins');

  // ---- Retention setting
  await p.goto(B + '/admin/settings'); await p.selectOption('#auditRetentionDays', '365'); await p.click('button:has-text("Save settings")'); await toast(p, 'Settings saved.');
  await p.goto(B + '/admin/activity'); ok('activity page states the retention', (await p.textContent('main')).includes('kept for 365 days'));
  ok('settings change logged', await p.locator('text=/auditRetentionDays 730 → 365/').count(), 1);
  const cron = await p.request.get(B + '/api/cron/reminders', { headers: { authorization: 'Bearer test-cron-secret-1234567' } }); ok('cron runs (the clean-up already ran today)', [cron.status(), (await cron.json()).daily], [200, false]);

  // ---- Sign out is recorded
  await p.click('header details summary'); await p.click('button:has-text("Sign out")'); await p.waitForURL(/\/admin\/login/);

  // ---- Viewer: no audit access
  const { p: v } = await login(b, 'viewer@example.test', 'blue-river-4821', '203.0.113.63');
  await v.goto(B + '/admin/activity'); ok('viewer cannot open the audit log', v.url().replace(B, ''), '/admin?denied=1');
  ok('viewer cannot export the audit log', (await v.request.get(B + '/admin/api/activity-export')).status(), 403);
  await v.goto(B + '/admin/candidates'); await v.click('tbody tr a >> nth=0'); await v.waitForURL(/candidates\/[0-9a-f-]{36}/);
  ok('viewer has no audit trail button', await v.locator('a:has-text("Audit trail")').count(), 0);

  // ---- Final QA crawl: every admin page as owner, desktop and phone, light and dark
  const { ctx: c2, p: q } = await login(b, 'owner@example.test', 'test-pass-1234', '203.0.113.64');
  const qErr = []; q.on('pageerror', e => qErr.push(`${q.url()}: ${e.message}`)); q.on('console', m => m.type() === 'error' && qErr.push(`${q.url()}: ${m.text()}`));
  await q.goto(B + '/admin/activity?tab=signins&outcome=signout'); ok('sign-out recorded', await q.locator('tbody >> text=Signed out').count(), (n) => n >= 1);
  const ids = {};
  for (const [k, list] of [['application', '/admin/applications'], ['candidate', '/admin/candidates'], ['client', '/admin/clients'], ['enquiry', '/admin/enquiries'], ['interview', '/admin/interviews'], ['opening', '/admin/openings'], ['pool', '/admin/talent-pools'], ['user', '/admin/users']]) {
    await q.goto(B + list);
    const href = await q.locator(`main a[href^="${list}/"]`).evaluateAll((as) => as.map((a) => a.getAttribute('href')).find((h) => /\/[0-9a-f-]{36}$/.test(h)));
    ids[k] = href;
  }
  const pages = ['/admin', '/admin/my-work', '/admin/analytics', '/admin/pipeline', '/admin/applications', '/admin/interviews', '/admin/tasks', '/admin/candidates', '/admin/candidates/new', '/admin/talent', '/admin/talent-pools', '/admin/clients', '/admin/clients/new', '/admin/openings', '/admin/openings/new', '/admin/enquiries', '/admin/users', '/admin/activity', '/admin/activity?tab=signins', '/admin/settings', '/admin/settings/email-templates', '/admin/notifications', ...Object.values(ids).filter(Boolean)];
  if (ids.opening) pages.push(ids.opening + '/matches');
  const results = [];
  for (const scheme of ['light', 'dark']) {
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      const pg = await (await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, storageState: await c2.storageState(), extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.64' } })).newPage();
      pg.on('pageerror', e => qErr.push(`${pg.url()}: ${e.message}`)); pg.on('console', m => m.type() === 'error' && qErr.push(`${pg.url()}: ${m.text()}`));
      for (const u of pages) {
        const res = await pg.goto(B + u);
        const over = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        const h1 = await pg.locator('h1').count();
        if (res.status() !== 200 || over > 0 || !h1 || pg.url().includes('denied')) results.push(`${scheme} ${w}px ${u}: status ${res.status()} overflow ${over} h1 ${h1} url ${pg.url().replace(B, '')}`);
      }
      await pg.context().close();
    }
  }
  ok(`crawl of ${pages.length} pages x 4 views finds no problems`, results.length ? results : 'none', 'none');
  // Public site still fine
  for (const u of ['/', '/careers', '/upload-cv', '/contact', '/sitemap.xml', '/robots.txt']) { const res = await q.request.get(B + u); ok(`public ${u}`, res.status(), 200); }
  const robots = await (await q.request.get(B + '/robots.txt')).text(); ok('robots.txt blocks the API', /Disallow: \/api\//.test(robots));
  const hdr = (await q.request.get(B + '/admin/activity')).headers(); ok('admin pages are noindex and never cached', [hdr['x-robots-tag'], /no-store/.test(hdr['cache-control'])], ['noindex, nofollow', true]);

  // Mobile + dark shots of the audit pages
  const m = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, storageState: await c2.storageState(), extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.64' } })).newPage();
  await m.goto(B + '/admin/activity?tab=signins'); await shot(m, '84-signins-mobile');
  const d = await (await b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', storageState: await c2.storageState(), extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.64' } })).newPage();
  await d.goto(B + '/admin/activity'); await shot(d, '85-activity-dark');
  ok('no page errors', [...errs, ...qErr].join(' | ') || 'none', 'none');
  await b.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
