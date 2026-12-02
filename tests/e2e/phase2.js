const { chromium, request } = require('playwright');
const { B, SHOTS, FIX, OUT, SERVER_LOG, ok } = require('./env');
const shot = async (p, name) => p.screenshot({ path: `${SHOTS}/admin/${name}.png`, fullPage: true });
const log = (...a) => console.log(...a);
const istDay = (plus) => new Date(Date.now() + 5.5 * 3600_000 + plus * 86_400_000).toISOString().slice(0, 10);
const T1 = istDay(1), T2 = istDay(2);

async function login(b, email, password, xff, extra = {}) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { 'x-forwarded-for': xff }, ...extra });
  const p = await ctx.newPage();
  await p.goto(B + '/admin/login'); await p.fill('#email', email); await p.fill('#password', password); await p.click('button[type=submit]');
  await p.waitForURL(/\/admin(\?.*)?$/);
  return { ctx, p };
}

(async () => {
  const b = await chromium.launch();
  const { ctx, p } = await login(b, 'owner@example.test', 'test-pass-1234', '203.0.113.21');
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));

  // Nav
  ok('nav has My work and Interviews', [(await p.textContent('aside nav')).includes('My work'), (await p.textContent('aside nav')).includes('Interviews')], [true, true]);

  // Schedule from an application
  await p.goto(B + '/admin/applications?q=candidate%40example.test');
  await p.click('tbody tr a >> nth=0'); await p.waitForURL(/applications\/[0-9a-f-]{36}/); const appA = p.url();
  ok('schedule form open by default', await p.locator('details#schedule[open]').count(), 1);
  await p.fill('#iv-round', 'Technical round 1'); await p.fill('#iv-date', T1); await p.fill('#iv-time', '11:00');
  await p.fill('#iv-location', 'zoom'); await p.click('button:has-text("Schedule interview")');
  await p.waitForSelector('p[role=alert]'); ok('bad meeting link refused', await p.textContent('p[role=alert]'), 'Please fix the highlighted fields.'); ok('round kept after an error', await p.inputValue('#iv-round'), 'Technical round 1');
  await p.fill('#iv-location', 'https://meet.example.test/abc-defg-hij');
  await p.click('button:has-text("Schedule interview")'); await p.waitForSelector('text=Interview scheduled.', { timeout: 8000 });
  await p.waitForTimeout(600);
  ok('application moves to Interview Scheduled', await p.locator('text=Interview Scheduled').count() > 0); ok('interview listed on the application', await p.locator('a[href^="/admin/interviews/"]').count(), 1);
  await shot(p, '30-application-interviews');

  // Conflict on a second application with the same interviewer
  await p.goto(B + '/admin/applications?q=second'); await p.click('tbody tr a >> nth=0'); await p.waitForURL(/applications\/[0-9a-f-]{36}/); const appB = p.url();
  await p.fill('#iv-round', 'Technical round 1'); await p.fill('#iv-date', T1); await p.fill('#iv-time', '11:30'); await p.selectOption('#iv-duration', '30');
  const ownerChip = p.locator('label.a-chip:has-text("Test Owner") input');
  if (!(await ownerChip.isChecked())) await p.click('label.a-chip:has-text("Test Owner")');
  await p.click('button:has-text("Schedule interview")'); await p.waitForSelector('p[role=alert]');
  ok('panel conflict warned', await p.textContent('p[role=alert]'), (t) => /overlaps another interview/.test(t));
  await shot(p, '31-conflict-warning');
  await p.check('input[name=allowConflicts]'); await p.click('button:has-text("Schedule interview")'); await p.waitForSelector('text=Interview scheduled.', { timeout: 8000 });
  log('scheduled anyway');
  // A third one to cancel
  await p.waitForTimeout(500);
  await p.click('details#schedule summary'); await p.fill('#iv-round', 'HR round'); await p.fill('#iv-date', T2); await p.fill('#iv-time', '15:00');
  await p.selectOption('#iv-mode', 'phone');
  await p.click('button:has-text("Schedule interview")'); await p.waitForSelector('text=Interview scheduled.', { timeout: 8000 });

  // Calendar views
  await p.goto(B + '/admin/interviews'); await shot(p, '32-interviews-agenda'); ok('agenda lists interviews', await p.locator('a[href^="/admin/interviews/"]').count(), (n) => n >= 2);
  await p.goto(B + '/admin/interviews?view=month'); await shot(p, '33-interviews-month'); ok('month view lists interviews', await p.locator('a[href^="/admin/interviews/"]').count(), (n) => n >= 2);

  // Interview page: calendar file, feedback completes it
  await p.goto(appA); await p.click('a[href^="/admin/interviews/"] >> nth=0'); await p.waitForURL(/interviews\/[0-9a-f-]{36}/); const ivA = p.url();
  const ics = await p.request.get(ivA.replace('/admin/interviews/', '/admin/api/interviews/') + '/ics');
  const icsText = await ics.text();
  ok('calendar file', [ics.status(), ics.headers()['content-type'].startsWith('text/calendar'), icsText.includes('BEGIN:VEVENT')], [200, true, true]); ok('calendar file hides the client', icsText.includes('Example Client'), false);
  await shot(p, '34-interview-page');
  await p.click('button:has-text("Save feedback")'); await p.waitForSelector('p[role=alert]'); ok('empty feedback refused', await p.textContent('p[role=alert]'), 'Please fix the highlighted fields.');
  await p.click('label.a-chip:has-text("4")'); await p.click('label.a-chip:has-text("Yes") >> nth=0');
  await p.fill('#fb-notes', 'Strong on GL and asset accounting; probe cutover experience next round.');
  await p.click('button:has-text("Save feedback")'); await p.waitForSelector('text=Feedback saved.', { timeout: 8000 }); await p.waitForTimeout(600);
  ok('feedback completes the interview', await p.locator('text=Completed').count() > 0); ok('average rating shown', (await p.content()).includes('4.0'));
  await shot(p, '35-interview-feedback');
  await p.goto(appA); ok('application moves to Interview Completed', await p.locator('text=Interview Completed').count() > 0);

  // Cancel the HR round with a reason
  await p.goto(B + '/admin/interviews'); await p.click('a[href^="/admin/interviews/"]:has-text("HR round")'); await p.waitForURL(/interviews\/[0-9a-f-]{36}/);
  await p.fill('#reason', 'Candidate asked to move it'); await p.click('button:has-text("Cancel interview")'); await p.waitForTimeout(1200);
  ok('cancelled interview shown', await p.locator('text=Cancelled').count() > 0); ok('cancel reason shown', await p.locator('text=Candidate asked to move it').count(), (n) => n >= 1);

  // Reschedule the remaining one from its page
  await p.goto(B + '/admin/interviews'); await p.click('a[href^="/admin/interviews/"]:has-text("Second Tester") >> nth=0'); await p.waitForURL(/interviews\/[0-9a-f-]{36}/);
  const rsSummary = p.locator('summary:has-text("Reschedule")'); if (await rsSummary.count()) await rsSummary.click();
  await p.fill('#rs-time', '16:00'); await p.click('button:has-text("Save changes")'); await p.waitForSelector('text=Interview updated.', { timeout: 8000 });
  await p.goto(appB); ok('reschedule on the history', await p.locator('text=moved from').count(), (n) => n >= 1);

  // Target + My work
  await p.goto(B + '/admin/users'); await p.click('a:has-text("Test Owner")'); await p.waitForURL(/users\/[0-9a-f-]{36}/);
  await p.fill('#placements', '-2'); await p.click('button:has-text("Save target")'); await p.waitForSelector('p[role=alert]'); ok('negative target refused', await p.textContent('p[role=alert]'), 'Please fix the highlighted fields.');
  await p.fill('#placements', '3'); await p.click('button:has-text("Save target")'); await p.waitForSelector('text=Target saved.', { timeout: 8000 });
  await shot(p, '36-user-target');
  await p.goto(B + '/admin/my-work'); const mw = await p.textContent('main');
  ok('my work shows the target', /0 \/ 3/.test(mw)); ok('my work lists upcoming interviews', mw.includes('Second Tester'));
  await shot(p, '37-my-work');
  await p.goto(B + '/admin/activity'); ok('activity links to interviews', await p.locator('a[href^="/admin/interviews/"]').count(), (n) => n >= 1);

  // Viewer
  const { p: v } = await login(b, 'viewer@example.test', 'blue-river-4821', '203.0.113.22');
  await v.goto(appA); ok('viewer has no schedule form', await v.locator('details#schedule').count(), 0);
  await v.goto(ivA); ok('viewer has no interview controls', await v.locator('button:has-text("Cancel interview")').count() + await v.locator('button:has-text("Save feedback")').count(), 0);
  await v.goto(B + '/admin/my-work'); ok('viewer my work loads', v.url().endsWith('/admin/my-work'));
  const vUser = await v.request.get(B + '/admin/users'); ok('viewer is sent away from Users', vUser.url(), B + '/admin?denied=1');

  // Cron
  const api = await request.newContext({ baseURL: B });
  let r = await api.get('/api/cron/reminders'); ok('cron refuses without the secret', r.status(), 401);
  r = await api.get('/api/cron/reminders', { headers: { authorization: 'Bearer test-cron-secret-1234567' } }); const run1 = await r.json(); ok('cron run 1 emails every panel due within 24 hours', [r.status(), run1.sent, run1.failed, run1.daily], [200, run1.due, 0, true]);
  r = await api.get('/api/cron/reminders', { headers: { authorization: 'Bearer test-cron-secret-1234567' } }); const run2 = await r.json(); ok('cron run 2 sends nothing again and skips the daily clean-up', [r.status(), run2.sent, run2.notified, run2.daily], [200, 0, 0, false]);

  // Mobile + dark
  const state = await ctx.storageState();
  const m = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, storageState: state, extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.21' } })).newPage();
  for (const [u, n] of [['/admin/interviews', '38-interviews-mobile'], ['/admin/interviews?view=month', '39-month-mobile'], ['/admin/my-work', '40-my-work-mobile'], [ivA.replace(B, ''), '41-interview-mobile']]) {
    await m.goto(B + u); await shot(m, n); ok(`${n} has no sideways scroll`, await m.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  }
  const d = await (await b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', storageState: state, extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.21' } })).newPage();
  await d.goto(B + '/admin/my-work'); await d.waitForTimeout(300); await shot(d, '42-my-work-dark');
  await d.goto(B + '/admin/interviews?view=month'); await shot(d, '43-month-dark');
  ok('no page errors', errs.join(' | ') || 'none', 'none');
  await b.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
