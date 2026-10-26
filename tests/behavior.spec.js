const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const FRONTEND = process.env.FRONTEND_URL || 'http://localhost:3000';
const BACKEND = process.env.BACKEND_URL || 'http://localhost:5000';

const FIXTURE_PATH = '/logs/verifier/fixture.json';

const ARTIFACTS = process.env.ARTIFACTS_DIR || '/logs/artifacts';
try {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
} catch (e) {
  void e;
}

async function snap(page, name) {
  try {
    if (page && !page.isClosed()) {
      await page.screenshot({ path: path.join(ARTIFACTS, name), fullPage: true });
    }
  } catch (e) {
    void e;
  }
}

function writeJson(name, data) {
  try {
    fs.writeFileSync(path.join(ARTIFACTS, name), JSON.stringify(data, null, 2));
  } catch (e) {
    void e;
  }
}

function readFixture() {
  return JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));
}

function uniqueId(tag) {
  return `qa.${tag}.${Date.now()}.${Math.floor(Math.random() * 1e6)}`;
}

function recordNetwork(page) {
  const events = [];
  page.on('response', (resp) => {
    events.push({ method: resp.request().method(), url: resp.url(), status: resp.status() });
  });
  return events;
}

test('[F2P][D1] an equal split always adds up to the full minutes logged, minute for minute', async ({ request }) => {
  const fixture = readFixture();
  const [alice, bob, carol] = fixture.people;

  const amount = 10; // not divisible by 3

  const balancesBeforeResp = await request.get(`${BACKEND}/api/balances`);
  const balancesBefore = await balancesBeforeResp.json();
  const totalBefore = balancesBefore.reduce((sum, b) => sum + b.balance_minutes, 0);

  const resp = await request.post(`${BACKEND}/api/sessions`, {
    data: {
      description: 'Client sync (D1 check)',
      minutes: amount,
      logged_by: alice.id,
      credited_ids: [alice.id, bob.id, carol.id]
    }
  });
  expect(resp.ok(), 'creating the session should succeed').toBeTruthy();
  const session = await resp.json();
  writeJson('d1_session.json', session);

  const shareSum = (session.shares || []).reduce((sum, s) => sum + s.share_minutes, 0);
  expect(shareSum, 'the split shares must add up to the full minutes logged').toBe(amount);

  const balancesAfterResp = await request.get(`${BACKEND}/api/balances`);
  const balancesAfter = await balancesAfterResp.json();
  const totalAfter = balancesAfter.reduce((sum, b) => sum + b.balance_minutes, 0);

  expect(totalAfter - totalBefore, 'logging a session must credit exactly as many minutes as were logged').toBe(amount);
});

test('[F2P][D1] a two-person split of an odd number of minutes still adds up exactly', async ({ request }) => {
  const fixture = readFixture();
  const [alice, , carol] = fixture.people;

  const amount = 7;

  const balancesBeforeResp = await request.get(`${BACKEND}/api/balances`);
  const balancesBefore = await balancesBeforeResp.json();
  const totalBefore = balancesBefore.reduce((sum, b) => sum + b.balance_minutes, 0);

  const resp = await request.post(`${BACKEND}/api/sessions`, {
    data: {
      description: 'Quick huddle (D1 edge case)',
      minutes: amount,
      logged_by: carol.id,
      credited_ids: [carol.id, alice.id]
    }
  });
  expect(resp.ok(), 'creating the session should succeed').toBeTruthy();
  const session = await resp.json();
  writeJson('d1b_session.json', session);

  const shareSum = (session.shares || []).reduce((sum, s) => sum + s.share_minutes, 0);
  expect(shareSum, 'a two-way split must still add up to the full minutes logged, even for an odd amount').toBe(amount);

  const balancesAfterResp = await request.get(`${BACKEND}/api/balances`);
  const balancesAfter = await balancesAfterResp.json();
  const totalAfter = balancesAfter.reduce((sum, b) => sum + b.balance_minutes, 0);

  expect(totalAfter - totalBefore, 'logging a session must credit exactly as many minutes as were logged').toBe(amount);
});

test('[F2P][D2] writing off time moves that person\'s balance down by exactly the written-off amount', async ({
  request
}) => {
  const fixture = readFixture();
  const [alice] = fixture.people;

  const beforeResp = await request.get(`${BACKEND}/api/balances`);
  const before = await beforeResp.json();
  const beforeMap = Object.fromEntries(before.map((b) => [b.person_id, b.balance_minutes]));

  const amount = 15;

  const resp = await request.post(`${BACKEND}/api/adjustments`, {
    data: { person_id: alice.id, minutes: amount }
  });
  expect(resp.ok(), 'creating the write-off should succeed').toBeTruthy();
  writeJson('d2_adjustment.json', await resp.json());

  const afterResp = await request.get(`${BACKEND}/api/balances`);
  const after = await afterResp.json();
  const afterMap = Object.fromEntries(after.map((b) => [b.person_id, b.balance_minutes]));

  expect(
    afterMap[alice.id],
    'writing off time should remove credited minutes -- the balance must go down by exactly the written-off amount'
  ).toBe(beforeMap[alice.id] - amount);
});

test('[F2P][D2] writing off a different amount for a different person still moves their balance down, not up', async ({
  request
}) => {
  const fixture = readFixture();
  const [, bob] = fixture.people;

  const beforeResp = await request.get(`${BACKEND}/api/balances`);
  const before = await beforeResp.json();
  const beforeMap = Object.fromEntries(before.map((b) => [b.person_id, b.balance_minutes]));

  const amount = 8;

  const resp = await request.post(`${BACKEND}/api/adjustments`, {
    data: { person_id: bob.id, minutes: amount }
  });
  expect(resp.ok(), 'creating the write-off should succeed').toBeTruthy();
  writeJson('d2b_adjustment.json', await resp.json());

  const afterResp = await request.get(`${BACKEND}/api/balances`);
  const after = await afterResp.json();
  const afterMap = Object.fromEntries(after.map((b) => [b.person_id, b.balance_minutes]));

  expect(
    afterMap[bob.id],
    'writing off time must always decrease that person\'s own balance, regardless of who they are or how much is written off'
  ).toBe(beforeMap[bob.id] - amount);
});

test('[F2P][D3] logging a session updates the balances panel without a page reload', async ({ page }) => {
  const network = recordNetwork(page);
  try {
    await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });

    const fixture = readFixture();
    const [alice, bob] = fixture.people;

    const aliceRow = page.getByTestId(`balance-${alice.id}`);
    await expect(aliceRow, 'the balances panel should render for the seeded people').toBeVisible();
    const beforeText = await aliceRow.innerText();

    await page.getByTestId('session-description-input').fill('Demo prep (D3 check)');
    await page.getByTestId('session-minutes-input').fill('9');
    await page.getByTestId('session-logged-by-select').selectOption(String(alice.id));
    await page.getByTestId(`credited-${alice.id}`).check();
    await page.getByTestId(`credited-${bob.id}`).check();
    await page.getByTestId('add-session-form').locator('button[type="submit"]').click();

    await expect(
      aliceRow,
      'the balances panel must update immediately after logging a session, without needing a page reload'
    ).not.toHaveText(beforeText, { timeout: 8000, useInnerText: true });
  } finally {
    await snap(page, 'd3_final_page.png');
    writeJson('d3_network.json', network);
  }
});

test('[F2P][D3] logging a session updates every credited person\'s balance row, not just the logger\'s', async ({
  page
}) => {
  const network = recordNetwork(page);
  try {
    await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });

    const fixture = readFixture();
    const [, bob, carol] = fixture.people;

    const carolRow = page.getByTestId(`balance-${carol.id}`);
    await expect(carolRow, 'the balances panel should render for the seeded people').toBeVisible();
    const beforeText = await carolRow.innerText();

    await page.getByTestId('session-description-input').fill('Onboarding call (D3 edge case)');
    await page.getByTestId('session-minutes-input').fill('12');
    await page.getByTestId('session-logged-by-select').selectOption(String(bob.id));
    await page.getByTestId(`credited-${bob.id}`).check();
    await page.getByTestId(`credited-${carol.id}`).check();
    await page.getByTestId('add-session-form').locator('button[type="submit"]').click();

    await expect(
      carolRow,
      'every credited person\'s balance row must update after a session is logged, not only the logger\'s'
    ).not.toHaveText(beforeText, { timeout: 8000, useInnerText: true });
  } finally {
    await snap(page, 'd3b_final_page.png');
    writeJson('d3b_network.json', network);
  }
});

test('[F2P][D4] deleting a session removes it and exactly reverses its effect on balances', async ({ request }) => {
  const fixture = readFixture();
  const [alice, bob] = fixture.people;

  const createResp = await request.post(`${BACKEND}/api/sessions`, {
    data: {
      description: 'Duplicate log (D4 check)',
      minutes: 4,
      logged_by: alice.id,
      credited_ids: [alice.id, bob.id]
    }
  });
  expect(createResp.ok(), 'creating the session should succeed').toBeTruthy();
  const created = await createResp.json();
  writeJson('d4_created_session.json', created);

  const balancesBeforeDelete = await (await request.get(`${BACKEND}/api/balances`)).json();
  const beforeMap = Object.fromEntries(balancesBeforeDelete.map((b) => [b.person_id, b.balance_minutes]));

  const deleteResp = await request.delete(`${BACKEND}/api/sessions/${created.id}`);
  expect(deleteResp.ok(), 'deleting a session that exists should succeed, not fail').toBeTruthy();

  const sessionsAfter = await (await request.get(`${BACKEND}/api/sessions`)).json();
  expect(
    sessionsAfter.some((s) => s.id === created.id),
    'a deleted session must no longer appear in the session history'
  ).toBe(false);

  const balancesAfterDelete = await (await request.get(`${BACKEND}/api/balances`)).json();
  const afterMap = Object.fromEntries(balancesAfterDelete.map((b) => [b.person_id, b.balance_minutes]));

  expect(afterMap[alice.id], 'deleting a session must exactly reverse its effect on each credited person\'s balance').toBe(
    beforeMap[alice.id] - 2
  );
  expect(afterMap[bob.id], 'deleting a session must exactly reverse its effect on each credited person\'s balance').toBe(
    beforeMap[bob.id] - 2
  );
});

test('[F2P][D5] rapidly double-clicking "Log time" only logs the session once', async ({ page, request }) => {
  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const fixture = readFixture();
  const [alice, bob] = fixture.people;

  const uniqueDescription = uniqueId('double-submit');
  await page.getByTestId('session-description-input').fill(uniqueDescription);
  await page.getByTestId('session-minutes-input').fill('6');
  await page.getByTestId('session-logged-by-select').selectOption(String(alice.id));
  await page.getByTestId(`credited-${alice.id}`).check();
  await page.getByTestId(`credited-${bob.id}`).check();

  const submitButton = page.getByTestId('add-session-form').locator('button[type="submit"]');
  await expect(submitButton).toBeEnabled();

  // Dispatch two submit clicks back-to-back inside the page's own JS turn,
  // before either handler has had a chance to await anything. Two separate
  // locator.click() calls can get serialized by Playwright's own
  // actionability waiting and land on an already-cleared form after the
  // first submission succeeds, which would pass vacuously either way.
  await page.evaluate(() => {
    const button = document.querySelector('[data-testid="add-session-form"] button[type="submit"]');
    button.click();
    button.click();
  });

  await page.waitForTimeout(1500);

  const afterSessions = await (await request.get(`${BACKEND}/api/sessions`)).json();
  const matching = afterSessions.filter((s) => s.description === uniqueDescription);
  writeJson('d5_matching_sessions.json', matching);

  expect(matching.length, 'a rapid double-click on "Log time" must not log the same session twice').toBe(1);
});

test('[F2P][D6] a custom-weighted split hands rounding minutes to the largest remaining fraction, not just list order', async ({
  request
}) => {
  const fixture = readFixture();
  const [alice, bob, carol] = fixture.people;

  // Total weight is 7 (1 + 3 + 3). Raw proportional shares: carol
  // 100*1/7 ~= 14.29, alice and bob 100*3/7 ~= 42.86 each. Flooring gives
  // 14 + 42 + 42 = 98, leaving 2 minutes to hand out. The correct (largest
  // remainder / Hamilton apportionment) method gives those 2 minutes to
  // whoever's raw share had the biggest leftover fraction -- alice and
  // bob (~0.86 each) -- not carol (~0.29), regardless of what order the
  // credited people were listed in. Carol is deliberately listed first
  // here so that an implementation which just hands the remainder to the
  // first N people in list order gives the wrong person an extra minute.
  const resp = await request.post(`${BACKEND}/api/sessions`, {
    data: {
      description: 'Big deliverable (D6 check)',
      minutes: 100,
      logged_by: alice.id,
      credited_ids: [carol.id, alice.id, bob.id],
      weights: { [carol.id]: 1, [alice.id]: 3, [bob.id]: 3 }
    }
  });
  expect(resp.ok(), 'creating a custom-weighted session should succeed').toBeTruthy();
  const session = await resp.json();
  writeJson('d6_session.json', session);

  const shareByPerson = Object.fromEntries((session.shares || []).map((s) => [s.person_id, s.share_minutes]));

  expect(
    shareByPerson[carol.id],
    'the person with the smallest fractional remainder should not receive a rounding minute meant for someone else'
  ).toBe(14);
  expect(
    shareByPerson[alice.id],
    'the person with a larger fractional remainder should receive the rounding minute'
  ).toBe(43);
  expect(
    shareByPerson[bob.id],
    'the person with a larger fractional remainder should receive the rounding minute'
  ).toBe(43);

  const total = (session.shares || []).reduce((sum, s) => sum + s.share_minutes, 0);
  expect(total, 'weighted shares must still add up to the full minutes logged, minute for minute').toBe(100);
});

test('[P2P] adding a new team member appears in the team list and the "logged by" dropdown', async ({ page }) => {
  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('people-list')).toBeVisible();

  const uniqueName = uniqueId('person');
  await page.getByTestId('person-name-input').fill(uniqueName);
  await page.getByTestId('add-person-form').locator('button[type="submit"]').click();

  await expect(page.getByTestId('people-list'), 'a newly added team member should show up in the team list').toContainText(
    uniqueName
  );
  await expect(
    page.getByTestId('session-logged-by-select'),
    'a newly added team member should be selectable as who logged the session'
  ).toContainText(uniqueName);
});

test('[P2P] the session history shows a newly logged session with its description and minutes', async ({ page }) => {
  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const fixture = readFixture();
  const [alice, bob] = fixture.people;

  const uniqueDescription = uniqueId('session');
  await page.getByTestId('session-description-input').fill(uniqueDescription);
  await page.getByTestId('session-minutes-input').fill('5');
  await page.getByTestId('session-logged-by-select').selectOption(String(alice.id));
  await page.getByTestId(`credited-${alice.id}`).check();
  await page.getByTestId(`credited-${bob.id}`).check();
  await page.getByTestId('add-session-form').locator('button[type="submit"]').click();

  await expect(
    page.getByTestId('session-list'),
    'the session history should include the new session\'s description'
  ).toContainText(uniqueDescription);
  await expect(
    page.getByTestId('session-list'),
    'the session history should include the new session\'s duration'
  ).toContainText('0h 5m');
});
