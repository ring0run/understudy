import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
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
  await page.getByLabel('Show all 4 files').check();
  await page.getByRole('button', { name: 'incident.md' }).click();
  await click('Unified');
  await expect(page.getByText('project/incident.md', { exact: true })).toBeVisible();
  await click('VM');
  await expect(page.getByText('VM changes since boot')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await click('Open navigation');
  await click('City library');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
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
