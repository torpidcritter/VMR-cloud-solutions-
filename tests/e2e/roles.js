// Website roles: a Super Admin adds an SAP area and a Careers role in the admin
// panel, and the homepage sphere, the SAP Expertise page and both forms show
// them straight away. Needs the Super Admin created by run.js. Puts the
// built-in list back at the end so later runs start from the same place.
const { chromium } = require('playwright');
const { B, SHOTS, ok } = require('./env');
const shot = async (p, name, full = true) => p.screenshot({ path: `${SHOTS}/admin/${name}.png`, fullPage: full });

(async () => {
  const b = await chromium.launch();
  // An address of its own, so the earlier scripts' rate limits don't apply.
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { 'x-forwarded-for': `198.51.${Date.now() % 200}.97` } });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));

  await p.goto(B + '/admin/login');
  await p.fill('#email', 'owner@example.test');
  await p.fill('#password', 'test-pass-1234');
  await p.click('button[type=submit]');
  await p.waitForURL(/\/admin(\?|$)/);

  // The page and its nav link.
  await p.goto(B + '/admin');
  ok('nav links to Website roles', await p.locator('a[href="/admin/website-roles"]').count() > 0);
  await p.goto(B + '/admin/website-roles');
  ok('editor opens with the built-in groups', await p.inputValue('#g0-title'), 'SAP Platforms & Technologies');
  ok('sphere preview is drawn', await p.locator('aside canvas').count(), 1);

  // A mistake is caught before anything is sent.
  await p.click('button:has-text("Add group")');
  await p.click('button:has-text("Save and publish")');
  ok('empty new group is flagged', await p.locator('text=Give the group a name.').count() > 0);
  ok('nothing saved while there are problems', await p.locator('text=Everything is saved.').count(), 0);

  // Fill the new group in and add a Careers role shown on the sphere.
  await p.fill('#g4-title', 'SAP Cloud Suite');
  await p.fill('#g4-text', 'Line-of-business cloud products.');
  await p.selectOption('#g4-icon', 'cloud');
  await p.fill('input[aria-label="Short name, row 1 of SAP Cloud Suite"]', 'SuccessFactors');
  await p.fill('input[aria-label="What SuccessFactors covers"]', 'HR in the cloud');
  await p.click('button:has-text("Add role")');
  const roleInputs = p.locator('input[aria-label^="Role "]');
  const n = await roleInputs.count();
  await roleInputs.nth(n - 1).fill('SAP Basis Administrator');
  await p.locator('#positions-h').locator('xpath=ancestor::section[1]').locator('li').nth(n - 1).locator('input[type=checkbox]').check();
  // Move the new role to the top of the Careers list.
  for (let i = n - 1; i > 0; i--) await p.click(`button[aria-label="Move SAP Basis Administrator up"]`);
  ok('reordered to the top', await roleInputs.nth(0).inputValue(), 'SAP Basis Administrator');
  ok('sphere count includes the new labels', await p.locator('aside p', { hasText: /^\d+ labels? on the sphere/ }).first().textContent(), (t) => /^20 labels/.test(t));
  await shot(p, '60-website-roles-edited');
  await p.click('button:has-text("Save and publish")');
  await p.waitForSelector('text=Everything is saved.', { timeout: 10000 });
  ok('saved', true);

  // Public pages follow straight away.
  const pub = await ctx.newPage();
  await pub.goto(B + '/');
  await pub.waitForTimeout(1500);
  const home = await pub.content();
  ok('homepage sphere carries the new SAP area', home.includes('SuccessFactors'));
  ok('homepage sphere carries the new Careers role', home.includes('SAP Basis Administrator'));
  await pub.locator('canvas').first().screenshot({ path: `${SHOTS}/admin/61-homepage-sphere.png` });

  await pub.goto(B + '/sap-expertise');
  ok('SAP Expertise lists the new group', await pub.locator('#sap-group-sap-cloud-suite').textContent(), 'SAP Cloud Suite');
  ok('SAP Expertise count updated', await pub.locator('text=19 SAP areas across 5 groups').count(), 1);

  await pub.goto(B + '/careers');
  const positions = await pub.locator('#position option').allTextContents();
  ok('Careers form offers the new role first', positions[1], 'SAP Basis Administrator');
  ok('Careers form still ends with Other', positions[positions.length - 1], 'Other');

  await pub.goto(B + '/upload-cv');
  const specs = await pub.locator('select[name=specialisation] option').allTextContents();
  ok('CV form offers the new SAP area', specs.includes('SAP SuccessFactors'));

  // The new role is accepted by the server.
  await pub.goto(B + '/careers');
  await pub.fill('#fullName', 'Roles Candidate');
  await pub.fill('#c-email', 'roles.candidate@example.test');
  await pub.fill('#c-phone', '+91 90000 00077');
  await pub.selectOption('#position', 'SAP Basis Administrator');
  await pub.selectOption('#experience', '3–5 years');
  await pub.setInputFiles('#resume', require('path').join(__dirname, '../fixtures/test-cv.pdf'));
  await pub.check('input[name=consent]');
  await pub.waitForTimeout(3200);
  await pub.click('form button[type=submit]');
  await pub.waitForSelector('text=Thank you', { timeout: 15000 });
  ok('application for the new role is accepted', true);

  // The opening form suggests the SAP areas.
  await p.goto(B + '/admin/openings/new');
  ok('opening form suggests the new SAP area', await p.locator('#sap-modules option[value="SuccessFactors"]').count(), 1);

  // Back to the built-in list.
  await p.goto(B + '/admin/website-roles');
  await p.click('button:has-text("Built-in list")');
  await p.click('button:has-text("Continue")');
  await p.click('button:has-text("Save and publish")');
  await p.waitForSelector('text=Everything is saved.', { timeout: 10000 });
  await pub.goto(B + '/');
  ok('built-in list restored', !(await pub.content()).includes('SuccessFactors'));

  ok('no browser errors', errs, []);
  await b.close();
})().catch((e) => {
  console.error('FAIL roles script crashed:', e.message);
  process.exit(1);
});
