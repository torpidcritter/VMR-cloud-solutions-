// Typed-in team roles: a Super Admin types a new role when adding a user, ticks
// what it can do, and that person then sees exactly that. Needs the Super Admin
// created by run.js.
const { chromium } = require('playwright');
const { B, SHOTS, ok } = require('./env');

(async () => {
  const b = await chromium.launch();
  const xff = `198.51.${Date.now() % 200}.83`;
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { 'x-forwarded-for': xff } });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));

  await p.goto(B + '/admin/login');
  await p.fill('#email', 'owner@example.test');
  await p.fill('#password', 'test-pass-1234');
  await p.click('button[type=submit]');
  await p.waitForURL(/\/admin(\?|$)/);

  // Type a new role: the form asks what it can do.
  await p.goto(B + '/admin/users');
  await p.fill('#name', 'Tara Talent');
  await p.fill('#email', 'tara.talent@example.test');
  await p.fill('#role', 'Talent Lead');
  ok('a new role asks for its permissions', await p.locator('text=Set up the new role').count(), 1);
  await p.selectOption('#access', 'viewer');
  ok('starting from Viewer ticks its permissions', await p.isChecked('input[name=permissions][value="applications.view"]'));
  ok('Viewer has no resume download', !(await p.isChecked('input[name=permissions][value="resumes.download"]')));
  await p.check('input[name=permissions][value="resumes.download"]');
  await p.uncheck('input[name=permissions][value="enquiries.view"]');
  await p.screenshot({ path: `${SHOTS}/admin/62-typed-role.png`, fullPage: true });
  await p.click('button:has-text("Add user")');
  await p.waitForSelector('text=temporary password', { timeout: 10000 });
  const msg = await p.textContent('p[role=status]');
  const temp = /temporary password (\S+)\./.exec(msg)[1];
  ok('user added with the new role', await p.locator('tbody tr:has-text("Tara Talent") td >> nth=1').textContent(), (t) => t.startsWith('Talent Lead'));
  ok('role kept for next time', await p.locator('#role-choices option[value="Talent Lead"]').count(), 1);

  // The new person gets exactly what was ticked.
  const t = await (await b.newContext({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { 'x-forwarded-for': xff } })).newPage();
  await t.goto(B + '/admin/login');
  await t.fill('#email', 'tara.talent@example.test');
  await t.fill('#password', temp);
  await t.click('button[type=submit]');
  await t.waitForURL(/change-password/);
  await t.fill('#current', temp);
  await t.fill('#password', 'green-field-7315');
  await t.fill('#confirm', 'green-field-7315');
  await t.click('button[type=submit]');
  await t.waitForURL(/\/admin\?password/);
  ok('header shows the typed role', await t.locator('text=Talent Lead').count() > 0);
  ok('can see applications', await t.locator('nav a[href="/admin/applications"]').count() > 0);
  ok('no enquiries (unticked)', await t.locator('nav a[href="/admin/enquiries"]').count(), 0);
  await t.goto(B + '/admin/enquiries');
  ok('enquiries page refused', t.url(), (u) => /denied=1/.test(u));

  // Change the role's permissions under Roles: it applies straight away.
  await p.goto(B + '/admin/users');
  await p.click('summary:has-text("Talent Lead")');
  const form = p.locator('details[open] form').first();
  await form.locator('input[name=permissions][value="enquiries.view"]').check();
  await form.locator('button:has-text("Save role")').click();
  await p.waitForSelector('text=Saved', { timeout: 10000 });
  await t.goto(B + '/admin/enquiries');
  ok('enquiries now allowed', t.url(), (u) => u.endsWith('/admin/enquiries'));

  ok('no browser errors', errs, []);
  await b.close();
})().catch((e) => {
  console.error('FAIL team-roles script crashed:', e.message);
  process.exit(1);
});
