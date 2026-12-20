import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';

const home = mkdtempSync(join(tmpdir(), 'understudy-browser-'));
const browser = await chromium.launch();
const client = spawn(process.execPath, ['dist/cli.js', 'serve', '-p', '4243'], {
  env: { UNDERSTUDY_HOME: home },
  stdio: ['ignore', 'pipe', 'inherit'],
});
try {
  const ready = await Promise.race([once(client.stdout, 'data'), once(client, 'exit')]);
  expect(String(ready[0])).toContain('127.0.0.1:4243');
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (req) => {
    if (new URL(req.url()).origin !== 'http://127.0.0.1:4243') errors.push('unexpected request');
  });
  page.on('dialog', (dialog) => dialog.accept());
  const button = (name) => page.getByRole('button', { name, exact: true });
  const click = (name) => button(name).click();
  await page.goto('http://127.0.0.1:4243');
  await click('Create an experiment');
  await expect(button('Ring0')).toBeDisabled();
  await page.getByLabel('Experiment name').fill('Check');
  await click('Shuffle and hide model names');
  await click('Review');
  await click('Back');
  await expect(page.getByLabel('Experiment name')).toHaveValue('Check');
  await click('Review');
  await click('Start rehearsal');
  const prompt = page.getByLabel('Prompt', { exact: true });
  await expect(button('Send prompt')).toBeDisabled();
  await prompt.fill('What happened?');
  await prompt.press('Control+Enter');
  await expect(page.getByText('Sample response', { exact: true })).toHaveCount(2);
  await click('Favorite A');
  await expect(button('Favorite A')).toHaveAttribute('aria-pressed', 'true');
  await click('Reveal models');
  await expect(page.getByText('Dispatch planner', { exact: true })).toBeVisible();
  await page.getByLabel('Send to').selectOption('B');
  await prompt.fill('Follow-up');
  await click('Send prompt');
  await expect(page.getByText('No reply in this round')).toBeVisible();
  await click('Previous prompt');
  await expect(page.getByText('What happened?')).toBeVisible();
  await click('Actions for A');
  await click('Hibernate');
  await expect(page.getByText(/· sleeping/i)).toBeVisible();
  await click('Actions for A');
  await click('Wake');
  await click('Actions for A');
  await click('Reset mayor');
  await expect(page.getByText('No reply in this round')).toHaveCount(0);
  await click('Archive');
  await expect(button('Start fresh')).toBeVisible();
  await page.reload();
  await expect(button('Start fresh')).toBeVisible();
  await expect(prompt).toBeVisible();
  await prompt.fill('Another question');
  await prompt.press('Shift+Enter');
  await expect(prompt).toHaveValue('Another question\n');
  await click('Continue conversation');
  await expect(page.getByText('Another question', { exact: true })).toBeVisible();
  await expect(page.getByText('Sample response', { exact: true })).toHaveCount(2);
  await expect(button('Send prompt')).toBeVisible();
  await click('Previous prompt');
  await expect(page.getByText('Follow-up', { exact: true })).toBeVisible();
  await click('Changes');
  await page.getByLabel('Show all 7 files').check();
  await page.getByRole('button', { name: 'incident.md' }).click();
  await click('Unified');
  await expect(page.getByText('project/incident.md', { exact: true })).toBeVisible();
  await click('VM');
  await expect(page.getByText('VM changes since boot')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await click('Open navigation');
  await click('Context library');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const folder = join(home, 'Harbor desk');
  mkdirSync(join(folder, 'notes'), { recursive: true });
  writeFileSync(join(folder, 'AGENTS.md'), 'Prepare the handoff.');
  writeFileSync(join(folder, 'notes', 'Shift report.md'), 'Berth 2 open.');
  writeFileSync(join(folder, 'skip.txt'), 'private, never selected');
  writeFileSync(join(folder, '.env'), 'omitted');
  await click('Open navigation');
  await click('New experiment');
  await click('Import folder');
  const files = page.waitForEvent('filechooser');
  await click('Choose folder');
  await (await files).setFiles(folder);
  await expect(page.getByLabel('Runtime')).toHaveValue('workspace');
  await expect(button('Review files')).toBeDisabled();
  await page.getByRole('checkbox', { name: /AGENTS.md/ }).check();
  await page.getByRole('checkbox', { name: /Shift report.md/ }).check();
  expect(await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await click('Review files');
  await page.getByText('AGENTS.md', { exact: true }).click();
  await expect(page.getByText('Prepare the handoff.')).toBeVisible();
  await expect(page.getByRole('dialog')).not.toContainText('skip.txt');
  await click('Save context');
  await expect(page.getByLabel('Agent context').locator('option:checked')).toContainText('Harbor desk');
  await page.getByLabel('Parallel agents').selectOption('16');
  await click('Review');
  await expect(page.getByRole('dialog')).toContainText('16 scripted agents');
  await click('Start rehearsal');
  await expect(page.locator('.card')).toHaveCount(16);
  await prompt.fill('All agents');
  await click('Send prompt');
  await expect(page.getByText('Sample response', { exact: true })).toHaveCount(16);
  await click('View Agent A');
  await click('View Agent P');
  await expect(page.locator('.card')).toHaveCount(2);
  await expect(page.getByLabel('Send to')).toHaveValue('all');
  await page.getByLabel('Send to').selectOption('P');
  await prompt.fill('Just for P');
  await click('Send prompt');
  await expect(page.getByRole('region', { name: 'Agent P' })).toContainText('2 files');
  await expect(page.getByText('No reply in this round')).toHaveCount(1);
  await click('All');
  await expect(page.getByText('No reply in this round')).toHaveCount(15);
  await click('Favorite P');
  await expect(button('Favorite P')).toHaveAttribute('aria-pressed', 'true');
  await click('Changes');
  await click('P');
  await page.getByLabel('Show all 2 files').check();
  await page.getByRole('button', { name: 'AGENTS.md' }).click();
  await expect(page.locator('.fileHeading code')).toHaveText('AGENTS.md');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await click('Archive');
  await prompt.fill('Follow up');
  await page.getByLabel('Send to').selectOption('P');
  await click('Continue conversation');
  await expect(page.getByRole('heading', { name: /Harbor desk · Continued/ })).toBeVisible();
  await expect(page.getByText('No reply in this round')).toHaveCount(15);
  await page.setViewportSize({ width: 1440, height: 900 });
  await click('New experiment');
  await expect(page.getByLabel('Agent context').locator('option:checked')).toContainText('Harbor desk');
  await click('Close');
  // Simulate provider usage without sending prompts or starting paid guests.
  const sample = await (await page.request.get('http://127.0.0.1:4243/api/state')).json();
  expect(JSON.stringify(sample)).not.toContain('never selected');
  const run = sample.experiments.find((e) => e.name.includes('Check'));
  await page.goto(`http://127.0.0.1:4243/#${run.id}`);
  sample.org = 'org-example';
  sample.models = ['lab/one', 'lab/two', 'lab/three'];
  run.mode = 'ring0';
  run.name = 'Port Ember · Example token counts';
  run.blind = false;
  const cases = [
    ['Claude Fable 5.2', 12120, 9600, 614],
    ['Gemini 4 Neon', 8742, undefined, 308],
    ['GPT-6.3 Astra', 6301, 0, 439],
  ];
  run.branches = cases.map(([model, input, cachedInput, output], i) => ({
    ...run.branches[0],
    model,
    label: 'ABC'[i],
    root: true,
    files: i === 0 ? { ...run.branches[0].files, 'project/plan.md': 'Example plan' } : run.branches[0].files,
    reasoningEffort: 'xhigh',
    turns: [
      {
        started: 1,
        input: 'Previous prompt',
        output: 'Earlier response',
        edits: [],
        latency: 1000,
        tokens: 1500,
      },
      {
        started: 2,
        input: 'How much room is left on tonight’s ferries?',
        output: 'The Tern has 34 seats available at 18:00 and 12 at 19:00. The Swift has 23 at 18:30.',
        edits: [],
        latency: 2150,
        cost: i === 2 ? 0.012345 : undefined,
        tokens: input + output,
        tokenUsage: { requests: 3, input, cachedInput, output },
      },
    ],
  }));
  await page.route('**/api/state', (route) => route.fulfill({ json: sample }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await click('New experiment');
  await page.getByLabel('Agent context').selectOption(sample.sources[0].digest);
  await page.getByLabel('Parallel mayors').selectOption('16');
  const slots = page.getByRole('dialog').locator('.models select');
  await expect(slots).toHaveCount(16);
  await expect(button('Review')).toBeDisabled();
  for (let i = 2; i < 16; i++) await slots.nth(i).selectOption(sample.models[i % 3]);
  await click('Review');
  await expect(page.getByRole('dialog')).toContainText('16 isolated mayors');
  await expect(page.getByRole('dialog')).toContainText('P · lab/one');
  await expect(page.getByRole('dialog')).toContainText('shared across all 16 branches');
  await click('Back');
  await expect(slots.last()).toHaveValue('lab/one');
  await click('Close');
  const counts = page.locator('footer .tokenCounts');
  await expect(counts).toHaveCount(3);
  await expect(counts.nth(0).locator('dt')).toHaveText(['Input', 'Cached input', 'Output']);
  await expect(counts.nth(0).locator('dd')).toHaveText(['12,120', '9,600', '614']);
  await expect(counts.nth(1).locator('dd')).toHaveText(['8,742', 'Unavailable', '308']);
  await expect(counts.nth(2).locator('dd')).toHaveText(['6,301', '0', '439']);
  await click('12,734 total tokens');
  await expect(page.getByRole('dialog')).toContainText('3 model requests');
  await page.keyboard.press('Escape');
  await click('Previous prompt');
  await expect(counts).toHaveCount(0);
  await button('1,500 total tokens').first().click();
  await expect(page.getByRole('dialog')).toContainText('Only the total was saved');
  await click('Close');
  await click('Activity');
  await expect(page.locator('.timeline .tokenCounts')).toHaveCount(3);
  await page.setViewportSize({ width: 390, height: 844 });
  await click('Compare');
  await click('Next prompt');
  await expect(counts).toHaveCount(3);
  await click('9,050 total tokens');
  await expect(page.getByRole('dialog')).toContainText('Unavailable means');
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  // Exercise live-style tool records locally without running a command or mutating the controller.
  run.branches.push(
    ...['moonshotai/kimi-k3.1-pro', 'deepseek/deepseek-v4.1-flash-1214'].map((model, i) => ({
      ...structuredClone(run.branches[1]),
      label: i ? 'E' : 'D',
      model,
      reasoningEffort: undefined,
    })),
  );
  run.branches[0].turns[0].commands = [{ command: 'pwd', exitCode: 5, pid: 18 }];
  run.branches[0].turns[1].commands = [
    { command: 'cat project/sailings.csv', exitCode: 0, pid: 19 },
    { command: 'python3 dispatch.py', exitCode: null, pid: 20, log: '/tmp/dispatch-log' },
  ];
  run.branches[0].turns[1].edits = ['project/plan.md'];
  run.branches[4].turns[1].commands = [{ command: 'id -u' }];
  run.branches[4].turns[1].output = 'A longer answer. '.repeat(600);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.reload();
  await expect(page.locator('.card')).toHaveCount(5);
  const columns = () =>
    page.locator('.panels').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  expect(await columns()).toBe(2);
  expect(
    await page
      .locator('.card')
      .first()
      .evaluate((el) => el.offsetWidth),
  ).toBeGreaterThan(440);
  await expect(page.locator('.branch-E h3')).toHaveText('DeepSeek V4.1 Flash 1214');
  await page.getByLabel('Send to').selectOption('E');
  await prompt.fill('Draft stays here');
  const calls = '2 tool calls for Mayor A';
  await click(calls);
  const review = page.getByRole('dialog', { name: 'Tool calls · Mayor A' });
  await expect(review.locator('pre')).toHaveText(['cat project/sailings.csv', 'python3 dispatch.py']);
  for (const text of ['Exit 0', 'PID 19', 'Running at last check', '/tmp/dispatch-log', 'project/plan.md'])
    await expect(review).toContainText(text);
  await expect(review).not.toContainText('pwd');
  await page.keyboard.press('Escape');
  await expect(button(calls)).toBeFocused();
  await expect(prompt).toHaveValue('Draft stays here');
  await expect(page.getByLabel('Send to')).toHaveValue('E');
  await expect(button('Compare')).toHaveAttribute('aria-pressed', 'true');
  await click('Previous prompt');
  await expect(button(calls)).toHaveCount(0);
  await click('1 tool call for Mayor A');
  await expect(review).toContainText('Exit 5');
  await expect(review.locator('pre')).toHaveText('pwd');
  await click('Close');
  await click('Next prompt');
  await click('List view');
  expect(await columns()).toBe(1);
  expect(
    await page.locator('.branch-E .answer').evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
  ).toBe(true);
  await page.reload();
  await expect(button('List view')).toHaveAttribute('aria-pressed', 'true');
  await click('Grid view');
  await page.setViewportSize({ width: 1800, height: 900 });
  expect(await columns()).toBe(3);
  await click('View Mayor A');
  await click('View Mayor E');
  await expect(page.locator('.card')).toHaveCount(2);
  expect(await columns()).toBe(2);
  await click('Activity');
  await expect(page.locator('.branch-A .shellCall')).toHaveCount(3);
  await click('Compare');
  run.blind = true;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await click('1 tool call for Mayor E');
  await expect(page.getByRole('dialog')).toContainText('Requested');
  await expect(page.getByRole('dialog')).not.toContainText('DeepSeek');
  expect(await page.getByRole('dialog').evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
  await click('Close');
  await expect(button('1 tool call for Mayor E')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect(errors).toEqual([]);
  const idle = createConnection(4243, '127.0.0.1');
  await once(idle, 'connect');
  const exited = once(client, 'exit');
  client.kill();
  let expired = false;
  const deadline = setTimeout(() => {
    expired = true;
    client.kill('SIGKILL');
    idle.destroy();
  }, 5000);
  try {
    expect(await exited).toEqual([0, null]);
    expect(expired).toBe(false);
  } finally {
    clearTimeout(deadline);
    idle.destroy();
  }
  console.log('Browser flow passed, including mobile navigation and shutdown with an idle connection');
} finally {
  await browser.close();
  if (client.exitCode === null && client.signalCode === null) {
    client.kill();
    await once(client, 'exit');
  }
  rmSync(home, { recursive: true, force: true });
}
