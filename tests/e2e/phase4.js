const { chromium } = require('playwright');
const fs = require('fs');
const { B, SHOTS, FIX, OUT, SERVER_LOG, ok } = require('./env');
const shot = async (p, name) => p.screenshot({ path: `${SHOTS}/admin/${name}.png`, fullPage: true });
const log = (...a) => console.log(...a);
async function login(b, email, password, xff, extra = {}) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { 'x-forwarded-for': xff }, ...extra });
  const p = await ctx.newPage();
  await p.goto(B + '/admin/login'); await p.fill('#email', email); await p.fill('#password', password); await p.click('button[type=submit]');
  await p.waitForURL(/\/admin(\?.*)?$|change-password/);
  return { ctx, p };
}
const toast = (p, text) => p.waitForSelector(`text=${text}`, { timeout: 10000 });

(async () => {
  const b = await chromium.launch();
  const { ctx, p } = await login(b, 'owner@example.test', 'test-pass-1234', '203.0.113.41');
  const errs = []; p.on('pageerror', e => errs.push(p.url() + ': ' + e.message)); p.on('console', m => m.type() === 'error' && errs.push(p.url() + ': ' + m.text()));

  ok('nav has Clients and the bell', [(await p.textContent('aside nav')).includes('Clients'), await p.locator('a[href="/admin/notifications"]').count()], [true, 1]);

  // A sales user to be the account manager
  await p.goto(B + '/admin/users'); await p.fill('#name', 'Sam Sales'); await p.fill('#email', 'sam.sales@example.test'); await p.fill('#role', 'Sales (SAP Practice)');
  await p.click('button:has-text("Add user")'); await p.waitForSelector('[role=status]');
  const temp = (await p.textContent('[role=status]')).match(/temporary password (\S+)\./)[1];

  // Existing openings' clients were brought in by the migration / on save
  await p.goto(B + '/admin/clients'); const listText = await p.textContent('main');
  ok('client from an opening listed', [listText.includes('Example Client'), await p.locator('tbody tr').count()], [true, 1]);
  await shot(p, '61-clients');

  // Add a client, with a duplicate-name check
  await p.click('a:has-text("Add client")'); await p.waitForURL(/clients\/new/);
  await p.click('button:has-text("Add client")'); await p.waitForSelector('p[role=alert]'); ok('empty client name flagged', await p.locator('#cl-name[aria-invalid=true]').count(), 1);
  await p.fill('#cl-name', 'example client pvt ltd'); await p.click('button:has-text("Add client")'); await p.waitForSelector('text=already exists'); log('duplicate refused');
  await p.fill('#cl-name', 'Delta Test Industries'); await p.fill('#cl-industry', 'Manufacturing'); await p.fill('#cl-location', 'Pune'); await p.fill('#cl-website', 'delta.example.test');
  await p.click('button:has-text("Add client")'); await p.waitForURL(/clients\/[0-9a-f-]{36}\?created=1/); const clientUrl = p.url().split('?')[0];
  ok('client added', await p.locator('text=Client added.').count(), 1);

  // Edit: account manager
  await p.click('a:has-text("Edit details")'); await p.selectOption('#cl-manager', { label: 'Sam Sales' }); await p.click('button:has-text("Save client")'); await toast(p, 'Client saved.');
  await p.goto(clientUrl); ok('account manager shown', (await p.textContent('main')).includes('Account manager: Sam Sales'));

  // Contacts
  await p.fill('#ct-name', 'Priti Contact'); await p.fill('#ct-title', 'HR Manager'); await p.fill('#ct-email', 'not-an-email'); await p.click('button:has-text("Add contact")');
  await p.waitForSelector('#ct-email[aria-invalid=true]'); log('bad contact email refused');
  await p.fill('#ct-email', 'priti.contact@example.test'); await p.click('button:has-text("Add contact")'); await toast(p, 'Contact added.'); await p.waitForTimeout(500);
  ok('primary contact badge', await p.locator('text=Primary').count(), (n) => n >= 1);

  // Requirement -> opening
  await p.click('summary:has-text("Log a new requirement")'); await p.fill('#rq-title', 'SAP EWM Consultant'); await p.fill('#rq-sap', 'EWM'); await p.fill('#rq-positions', '2');
  await p.click('button:has-text("Add requirement")'); await toast(p, 'Requirement added.'); await p.waitForTimeout(500);
  ok('requirement listed', await p.locator('text=2 × SAP EWM Consultant').count(), (n) => n >= 1);
  await p.click('a:has-text("Create opening")'); await p.waitForURL(/openings\/new\?requirement=/);
  ok('opening prefilled from the requirement', [await p.inputValue('#title'), await p.inputValue('#client_name'), await p.inputValue('#vacancies'), await p.locator('text=/requirement for 2 × SAP EWM/').count()], ['SAP EWM Consultant', 'Delta Test Industries', '2', 1]);
  await p.selectOption('#experience', { index: 3 }); await p.fill('#public_client_label', 'Leading manufacturer'); await p.click('button:has-text("Create opening")');
  await p.waitForURL(/openings\/[0-9a-f-]{36}\?created=1/); const openingUrl = p.url().split('?')[0];
  ok('opening links to its client', await p.locator('a:has-text("Client: Delta Test Industries")').count(), 1);
  await p.goto(clientUrl);
  ok('requirement links to its opening', await p.locator('a:has-text("Opening: SAP EWM Consultant")').count(), 1); ok('client lists its opening', await p.locator('table tbody tr').count(), 1);
  await p.fill('#cl-note', 'Met the plant head; they want profiles by Friday.'); await p.click('button:has-text("Add note")'); await toast(p, 'Note added.');
  await p.waitForTimeout(400); ok('client history entries', await p.locator('ol > li').count(), (n) => n >= 5);
  await shot(p, '62-client');

  // Enquiry -> client
  await p.goto(B + '/admin/enquiries'); await p.click('tbody tr a >> nth=0'); await p.waitForURL(/enquiries\/[0-9a-f-]{36}/); const enqUrl = p.url();
  await p.click('button:has-text("Create client")'); await p.waitForURL(/clients\/[0-9a-f-]{36}\?created=1/);
  ok('client created from an enquiry', [(await p.textContent('h1')).trim(), await p.locator('main >> text=Prospect').count() > 0, await p.locator('a:has-text("Website enquiry #")').count()], ['Example Corp', true, 1]);
  await p.goto(enqUrl); ok('enquiry links to the client', await p.locator('a:has-text("Client: ")').count(), 1);

  // Email templates
  await p.goto(B + '/admin/settings'); ok('settings shows the templates panel', await p.locator('text=/\\d+ of \\d+ templates? offered/').count(), 1);
  await p.click('a:has-text("Manage templates")'); await p.waitForURL(/email-templates/);
  ok('starter templates', await p.locator('textarea[name=body]').count() - 1, 5);
  await p.fill('#tp-new-name', 'shortlisted'); await p.fill('#tp-new-subject', 'X'); await p.fill('#tp-new-body', 'Y'); await p.locator('form:has(#tp-new-name) button:has-text("Add template")').click();
  await p.waitForSelector('text=Another template has this name.'); log('duplicate template refused');
  await p.fill('#tp-new-name', 'Profile on file'); await p.fill('#tp-new-subject', 'Keeping your profile on file, {{candidate_first_name}}'); await p.fill('#tp-new-body', 'Dear {{candidate_first_name}},\n\nWe have kept your profile for future {{position}} roles.\n\n{{recruiter_name}}');
  await p.locator('form:has(#tp-new-name) button:has-text("Add template")').click(); await toast(p, 'Template added.'); await p.waitForTimeout(500);
  ok('template added', await p.locator('textarea[name=body]').count() - 1, 6);
  await shot(p, '63-email-templates');

  // Email a candidate
  await p.goto(B + '/admin/candidates?q=candidate%40example.test'); await p.click('tbody tr a >> nth=0'); await p.waitForURL(/candidates\/[0-9a-f-]{36}/); const prof = p.url().split('?')[0];
  await p.click('a:has-text("Email")'); await p.waitForURL(/compose=1/); ok('composer opens', await p.locator('details[open] #em-subject').count(), 1);
  await p.selectOption('#em-app', { index: 0 }); await p.selectOption('#em-template', { label: 'Interview invitation' });
  let missing = await p.locator('#em-missing').count();
  ok('unfilled placeholders warned', missing, 1);
  await p.selectOption('#em-app', { index: 1 });
  missing = await p.locator('#em-missing').count();
  ok('subject filled from the application', await p.inputValue('#em-subject'), (t) => t.startsWith('Interview for SAP ABAP'));
  if (missing) await p.selectOption('#em-template', { label: 'Shortlisted' });
  const subject = await p.inputValue('#em-subject');
  const bodyText = await p.inputValue('#em-body');
  ok('body filled with the first name', bodyText.startsWith('Dear Test,')); ok('email hides the client', /Example Client/.test(bodyText + subject), false);
  await shot(p, '64-compose');
  const before = fs.readFileSync(SERVER_LOG, 'utf8').length;
  await p.click('button:has-text("Send email")'); await toast(p, 'Email sent to'); await p.waitForTimeout(800);
  const mailLog = fs.readFileSync(SERVER_LOG, 'utf8').slice(before);
  ok('email sent to the candidate with reply-to the recruiter', [/to: 'candidate@example\.test'/.test(mailLog), /replyTo: 'owner@example\.test'/.test(mailLog), mailLog.includes('<p style')], [true, true, true]);
  ok('sent email listed', await p.locator('summary:has-text("' + subject.slice(0, 20) + '")').count(), 1); ok('composer cleared', (await p.inputValue('#em-subject')) === '');
  await p.goto(prof + '?kind=email'); ok('email on the timeline', await p.locator('ol > li').count(), 1);
  await p.goto(prof);
  await p.goto(B + '/admin/candidates?q=candidate%40example.test'); ok('list shows last contacted', (await p.textContent('tbody')).includes('Contacted'));
  await p.goto(prof + '?compose=1#emails'); await p.locator('summary:has-text("' + subject.slice(0, 20) + '")').first().click(); await p.waitForTimeout(200); await shot(p, '65-profile-emails');

  // Sales user: notifications, client rights, no email, no templates
  const { p: s } = await login(b, 'sam.sales@example.test', temp, '203.0.113.42');
  await s.fill('#current', temp); await s.fill('#password', 'green-field-7315'); await s.fill('#confirm', 'green-field-7315'); await s.click('button[type=submit]'); await s.waitForURL(/\/admin\?password/);
  ok('sales bell count', await s.getAttribute('a[href="/admin/notifications"]', 'aria-label'), 'Notifications, 2 unread');
  await s.goto(B + '/admin/notifications'); ok('sales notifications listed', (await s.locator('main li').allTextContents()).length, 2);
  await shot(s, '66-notifications');
  await s.locator('main li button').first().click(); await s.waitForURL(/clients\/[0-9a-f-]{36}/); ok('notification opens the client', /^\/admin\/clients\/[0-9a-f-]{36}/.test(s.url().replace(B, '')));
  ok('opening a notification marks it read', await s.getAttribute('a[href="/admin/notifications"]', 'aria-label'), 'Notifications, 1 unread');
  ok('sales cannot see client openings', await s.locator('text=Your role can\'t see which openings belong to a client.').count(), 1); ok('sales can edit, not delete, a client', [await s.locator('a:has-text("Edit details")').count(), await s.locator('button:has-text("Delete client")').count()], [1, 0]);
  await s.goto(prof); ok('sales cannot email candidates', await s.locator('#em-subject').count() + await s.locator('a[href^="mailto:"]').count(), 0);
  await s.goto(B + '/admin/settings/email-templates'); ok('sales cannot manage templates', s.url().replace(B, ''), '/admin?denied=1');
  await s.goto(B + '/admin/openings/new?requirement=x'); ok('sales cannot create openings', s.url().replace(B, ''), '/admin?denied=1');

  // Viewer: no clients
  const { p: v } = await login(b, 'viewer@example.test', 'blue-river-4821', '203.0.113.43');
  ok('viewer nav has no Clients', (await v.textContent('aside nav')).includes('Clients'), false);
  await v.goto(clientUrl); ok('viewer cannot open a client', v.url().replace(B, ''), '/admin?denied=1');
  await v.goto(prof); ok('viewer cannot email candidates', await v.locator('#em-subject').count(), 0);

  // Public site never shows client records
  const careers = await (await p.request.get(B + '/careers')).text();
  ok('careers hides every client name', /Delta Test Industries|Example Client|Gamma/.test(careers), false);

  // Mobile + dark
  const state = await ctx.storageState();
  const m = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, storageState: state, extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.41' } })).newPage();
  for (const [u, nm] of [['/admin/clients', '67-clients-mobile'], [clientUrl.replace(B, ''), '68-client-mobile'], [prof.replace(B, '') + '?compose=1', '69-compose-mobile'], ['/admin/settings/email-templates', '70-templates-mobile'], ['/admin/notifications', '71-notifications-mobile']]) {
    await m.goto(B + u); await shot(m, nm); ok(`${nm} has no sideways scroll`, await m.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  }
  const d = await (await b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', storageState: state, extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.41' } })).newPage();
  await d.goto(clientUrl); await d.waitForTimeout(300); await shot(d, '72-client-dark');
  ok('no page errors', errs.join(' | ') || 'none', 'none');
  await b.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
