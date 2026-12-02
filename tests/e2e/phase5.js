const { chromium } = require('playwright');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { B, SHOTS, FIX, OUT, SERVER_LOG, ok } = require('./env');
const shot = async (p, name) => p.screenshot({ path: `${SHOTS}/admin/${name}.png`, fullPage: true });
const log = (...a) => console.log(...a);
async function login(b, email, password, xff, extra = {}) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { 'x-forwarded-for': xff }, acceptDownloads: true, ...extra });
  const p = await ctx.newPage();
  await p.goto(B + '/admin/login'); await p.fill('#email', email); await p.fill('#password', password); await p.click('button[type=submit]');
  await p.waitForURL(/\/admin(\?.*)?$|change-password/);
  return { ctx, p };
}
const toast = (p, text) => p.waitForSelector(`text=${text}`, { timeout: 10000 });
const iso = (d) => new Date(Date.now() + 5.5 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10);

(async () => {
  const b = await chromium.launch();
  const { ctx, p } = await login(b, 'owner@example.test', 'test-pass-1234', '203.0.113.51');
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  const nav = await p.textContent('aside nav'); ok('nav has Tasks and Analytics', [nav.includes('Tasks'), nav.includes('Analytics')], [true, true]);

  // ---- Tasks
  await p.goto(B + '/admin/tasks');
  await p.click('button:has-text("Add task")'); await p.waitForSelector('#tk-title[aria-invalid=true]'); log('empty task refused');
  await p.fill('#tk-title', 'Send the shortlist to the client'); await p.fill('#tk-due', iso(0)); await p.selectOption('#tk-priority', 'high');
  await p.click('button:has-text("Add task")'); await toast(p, 'Task added.'); await p.waitForTimeout(500);
  await p.fill('#tk-title', 'Chase overdue feedback'); await p.fill('#tk-due', iso(-2)); await p.click('button:has-text("Add task")'); await toast(p, 'Task added.'); await p.waitForTimeout(500);
  await p.fill('#tk-title', 'Review the viewer access'); await p.selectOption('#tk-owner', { label: 'View Only' }); await p.click('button:has-text("Add task")'); await toast(p, 'Task added.'); await p.waitForTimeout(500);
  await p.goto(B + '/admin/tasks');
  const stats = await p.locator('main .grid >> nth=0').innerText();
  ok('task counts', stats.replace(/\s+/g, ' ').trim(), '2 Open 1 Overdue 1 Due today');
  ok('my open tasks', await p.locator('button[aria-label^="Mark done:"]').count(), 2);
  await p.click('a:has-text("Overdue") >> nth=-1'); await p.waitForURL(/due=overdue/); ok('overdue filter', await p.locator('button[aria-label^="Mark done:"]').count(), 1);
  await p.goto(B + '/admin/tasks?who=all'); ok('everyone\'s tasks', await p.locator('button[aria-label^="Mark done:"]').count(), 3);
  await shot(p, '73-tasks');
  await p.goto(B + '/admin/tasks');
  await p.click('button[aria-label="Mark done: Chase overdue feedback"]'); await p.waitForTimeout(800);
  await p.goto(B + '/admin/tasks?status=done'); ok('done tab', await p.locator('button[aria-label^="Reopen:"]').count(), 1);

  // Task on a candidate profile, linked to an application
  await p.goto(B + '/admin/candidates?q=candidate%40example.test'); await p.click('tbody tr a >> nth=0'); await p.waitForURL(/candidates\/[0-9a-f-]{36}/); const prof = p.url().split('?')[0];
  await p.click('summary:has-text("Add a task")'); await p.fill('#ctk-title', 'Confirm notice period'); await p.fill('#ctk-due', iso(1)); await p.selectOption('#ctk-app', { index: 1 });
  await p.click('button:has-text("Add task")'); await toast(p, 'Task added.'); await p.waitForTimeout(600);
  await p.goto(prof); ok('profile tasks panel', await p.locator('text=Tasks (1 open)').count(), 1); ok('task on the timeline', await p.locator('text=Task added: Confirm notice period').count(), 1);
  await p.goto(B + '/admin/my-work'); ok('my work shows tasks', await p.locator('text=Confirm notice period').count(), (n) => n >= 1);

  // ---- Analytics
  await p.goto(B + '/admin/analytics'); const an = await p.textContent('main');
  ok('analytics sections', ['Applications', 'Time to hire', 'By source', 'By recruiter', 'By job opening', 'By client', 'Skill demand'].filter((s) => !an.includes(s)), []);
  await shot(p, '74-analytics');
  await p.click('a.a-chip:has-text("All time")'); await p.waitForURL(/range=all/); ok('all-time chip active', await p.getAttribute('a.a-chip:has-text("All time")', 'aria-current'), 'true');
  await p.fill('#from', '2026-02-31').catch(() => {});
  const bad = await p.request.get(B + '/admin/analytics?from=2026-02-31&to=2026-13-40'); ok('analytics survives impossible dates', bad.status(), 200);
  const badApps = await p.request.get(B + '/admin/applications?from=2026-02-31'); ok('applications survive an impossible date', badApps.status(), 200);
  for (const sec of ['funnel', 'sources', 'recruiters', 'openings', 'clients', 'skills']) {
    const r = await p.request.get(B + `/admin/api/analytics-export?section=${sec}&range=all`);
    const t = await r.text(); ok(`analytics csv ${sec}`, [r.status(), r.headers()['content-type'].startsWith('text/csv'), t.split('\r\n').length - 1 >= 1], [200, true, true]);
  }

  // ---- Bulk actions on applications
  await p.goto(B + '/admin/applications');
  const rows = await p.locator('tbody tr').count(); ok('a checkbox on every row', await p.locator('tbody input[type=checkbox]').count(), rows);
  await p.locator('tbody input[type=checkbox]').nth(0).check(); await p.locator('tbody input[type=checkbox]').nth(1).check();
  ok('bulk bar counts the selection', (await p.locator('[aria-label="Bulk actions"]').innerText()).split('\n')[0], '2 applications selected');
  await p.selectOption('#bulk-op', 'status'); await p.selectOption('#bulk-value', 'shortlisted'); await p.click('[aria-label="Bulk actions"] button:has-text("Apply")');
  ok('bulk move asks first', await p.textContent('#confirm-title'), 'Apply to the selection?');
  await p.click('[role=dialog] button:has-text("Continue")'); await toast(p, 'Moved 2 of 2 applications to Shortlisted'); await p.waitForTimeout(800);
  ok('bulk move applied', await p.locator('tbody >> text=Shortlisted').count(), (n) => n >= 2); ok('bulk bar closes', await p.locator('[aria-label="Bulk actions"]').count(), 0);
  // Select all on the page, tag + follow-up + assign
  await p.locator('thead input[type=checkbox]').check(); ok('select the whole page', await p.locator('[aria-label="Bulk actions"] strong').textContent(), `${rows} applications selected`);
  await p.selectOption('#bulk-op', 'tag'); await p.fill('#bulk-value', 'Q4 drive'); await p.click('[aria-label="Bulk actions"] button:has-text("Apply")'); await p.click('[role=dialog] button:has-text("Continue")');
  await toast(p, 'Tagged'); await p.waitForTimeout(600);
  await p.locator('thead input[type=checkbox]').check();
  await p.selectOption('#bulk-op', 'followup'); await p.fill('#bulk-value', iso(3)); await p.click('[aria-label="Bulk actions"] button:has-text("Apply")'); await p.click('[role=dialog] button:has-text("Continue")');
  await toast(p, 'Follow-up set'); await p.waitForTimeout(600);
  await p.locator('tbody input[type=checkbox]').nth(0).check();
  await p.selectOption('#bulk-op', 'assign'); await p.selectOption('#bulk-value', { label: 'Test Owner' }); await p.click('[aria-label="Bulk actions"] button:has-text("Apply")'); await p.click('[role=dialog] button:has-text("Continue")');
  await p.waitForSelector('text=/Assigned 1 of 1 application to Test Owner|Nothing changed/'); log('assign done');
  // Cancel in the dialog changes nothing
  await p.locator('tbody input[type=checkbox]').nth(0).check(); await p.selectOption('#bulk-op', 'status'); await p.selectOption('#bulk-value', 'rejected');
  await p.click('[aria-label="Bulk actions"] button:has-text("Apply")'); await p.click('[role=dialog] button:has-text("Cancel")'); await p.waitForTimeout(400);
  ok('cancel keeps the selection', await p.locator('[aria-label="Bulk actions"]').count(), 1); ok('cancel changes nothing', await p.locator('tbody >> text=Rejected').count(), 0);
  await p.click('[aria-label="Bulk actions"] button:has-text("Clear")');
  await shot(p, '75-applications-bulk');

  // ZIP of resumes for the whole page
  await p.locator('thead input[type=checkbox]').check(); await p.selectOption('#bulk-op', 'zip');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[aria-label="Bulk actions"] button:has-text("Download")')]);
  const zpath = OUT + '/resumes.zip'; await dl.saveAs(zpath);
  ok('resume zip name', dl.suggestedFilename(), (n) => /^vmr-resumes-\d{4}-\d{2}-\d{2}\.zip$/.test(n));
  ok('resume zip is valid', execFileSync('python3', ['-c', 'import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip() or "ok", sorted(z.namelist()), [z.read(n)[:5] for n in z.namelist()][:2])', zpath]).toString().trim(), (t) => t.startsWith('ok '));
  await toast(p, 'Downloaded');
  // CSV of the selection
  await p.locator('thead input[type=checkbox]').check(); await p.locator('tbody input[type=checkbox]').nth(0).uncheck(); await p.selectOption('#bulk-op', 'export');
  const [dl2] = await Promise.all([p.waitForEvent('download'), p.click('[aria-label="Bulk actions"] button:has-text("Download")')]);
  const csv = fs.readFileSync(await dl2.path(), 'utf8'); ok('csv of a selection', csv.split('\r\n').length - 1, rows - 1);
  // Timeline shows bulk changes
  await p.goto(prof); ok('bulk tag shown on the profile', await p.locator('text=Q4 drive').count() > 0);
  // Forged requests
  const noOrigin = await p.request.post(B + '/admin/api/resumes-zip', { form: { ids: 'x' }, headers: { origin: 'https://evil.example.test' } }); ok('zip refused from another site', noOrigin.status(), 403);

  // ---- Viewer
  const { p: v } = await login(b, 'viewer@example.test', 'blue-river-4821', '203.0.113.52');
  ok('viewer nav: Tasks, no Analytics', [(await v.textContent('aside nav')).includes('Analytics'), (await v.textContent('aside nav')).includes('Tasks')], [false, true]);
  await v.goto(B + '/admin/analytics'); ok('viewer cannot open analytics', v.url().replace(B, ''), '/admin?denied=1');
  ok('viewer cannot export analytics', (await v.request.get(B + '/admin/api/analytics-export?section=sources')).status(), 403);
  await v.goto(B + '/admin/applications'); ok('viewer has no bulk selection', await v.locator('tbody input[type=checkbox]').count(), 0);
  ok('viewer cannot download a resume zip', (await v.request.post(B + '/admin/api/resumes-zip', { form: { all: '1' }, headers: { origin: B } })).status(), 403);
  await v.goto(B + '/admin/tasks'); ok('viewer sees only their task', await v.locator('button[aria-label^="Mark done:"]').count(), 1); ok('viewer cannot pick owners', await v.locator('#who').count() + await v.locator('#tk-owner').count(), 0);
  await v.click('button[aria-label="Mark done: Review the viewer access"]'); await v.waitForTimeout(800);

  // ---- Cron reminders -> notifications
  const cron = await p.request.get(B + '/api/cron/reminders', { headers: { authorization: 'Bearer test-cron-secret-1234567' } });
  const c1 = await cron.json(); ok('cron posts the due-task reminder', [cron.status(), c1.notified >= 1], [200, true]);
  const cron2 = await p.request.get(B + '/api/cron/reminders', { headers: { authorization: 'Bearer test-cron-secret-1234567' } });
  ok('cron again posts nothing twice', (await cron2.json()).notified, 0);
  await p.goto(B + '/admin/notifications'); const notes = (await p.locator('main li').allTextContents()).join(' '); ok('owner notified of the due task and the finished task', [/task due today/.test(notes), /finished the task: Review the viewer access/.test(notes)], [true, true]);
  await p.goto(B + '/admin/tasks?who=all&status=done'); ok('creator sees the finished task', await p.locator('button[aria-label="Reopen: Review the viewer access"]').count(), 1);

  // ---- Mobile + dark
  const state = await ctx.storageState();
  const m = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, storageState: state, extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.51' } })).newPage();
  for (const [u, nm] of [['/admin/tasks', '76-tasks-mobile'], ['/admin/analytics?range=all', '77-analytics-mobile']]) {
    await m.goto(B + u); await shot(m, nm); ok(`${nm} has no sideways scroll`, await m.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  }
  await m.goto(B + '/admin/applications'); await m.locator('tbody input[type=checkbox]').nth(0).check(); await m.selectOption('#bulk-op', 'status');
  await m.locator('[aria-label="Bulk actions"]').scrollIntoViewIfNeeded(); await m.screenshot({ path: SHOTS + '/admin/78-bulk-mobile.png' });
  ok('78-bulk-mobile has no sideways scroll', await m.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  const d = await (await b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', storageState: state, extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.51' } })).newPage();
  await d.goto(B + '/admin/analytics?range=all'); await d.waitForTimeout(300); await shot(d, '79-analytics-dark');
  await d.goto(B + '/admin/tasks?who=all'); await shot(d, '80-tasks-dark');
  ok('no page errors', errs.join(' | ') || 'none', 'none');
  await b.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
