import { expect, test } from '@playwright/test';

const parentEmail = process.env.E2E_PARENT_EMAIL || '';
const parentPassword = process.env.E2E_PARENT_PASSWORD || '';
const caregiverEmail = process.env.E2E_CAREGIVER_EMAIL || '';
const caregiverPassword = process.env.E2E_CAREGIVER_PASSWORD || '';
const adminEmail = process.env.E2E_ADMIN_EMAIL || '';
const adminPassword = process.env.E2E_ADMIN_PASSWORD || '';

async function assertNoHorizontalOverflow(page: import('@playwright/test').Page) {
  const hasOverflow = await page.evaluate(() => {
    return document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
  });
  expect(hasOverflow, 'Page must not overflow horizontally').toBe(false);
}

async function clickVisibleNav(page: import('@playwright/test').Page, labelRegex: RegExp) {
  const btn = page.locator('nav button:visible').filter({ hasText: labelRegex }).first();
  await expect(btn).toBeVisible({ timeout: 10_000 });
  await btn.click();
}

async function signInWithEmail(
  page: import('@playwright/test').Page,
  email: string,
  password: string
) {
  const openBtn = page.locator('header button:visible').filter({ hasText: /Sign In/i }).first();
  await expect(openBtn).toBeVisible({ timeout: 10_000 });
  await openBtn.click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.locator('input[type="email"]').fill(email);
  await dialog.locator('input[type="password"]').first().fill(password);
  await dialog.locator('button[type="submit"]').click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
}

test.describe('Tablet Time — Responsive shell (mobile, tablet, desktop)', () => {
  test('renders cleanly without horizontal overflow and opens sign-in modal with 8-char password check', async ({
    page,
  }) => {
    await page.goto('/');

    // Works whether configured or showing SupabaseConfigRequired fallback
    await expect(page.locator('body')).toContainText(/Tablet Time/i);
    await assertNoHorizontalOverflow(page);

    const signInButton = page.locator('header button:visible').filter({ hasText: /Sign In/i }).first();
    if (await signInButton.isVisible().catch(() => false)) {
      await signInButton.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await assertNoHorizontalOverflow(page);

      // Verify registration mode enforces 8-character password guidance
      const registerTab = dialog.getByRole('button', { name: /^Create Account$/i }).first();
      await expect(registerTab).toBeVisible();
      await registerTab.click();
      await expect(dialog.locator('input[type="password"]').first()).toHaveAttribute('minlength', '8');
      await expect(dialog.getByRole('button', { name: /^Parent$/i })).toBeVisible();
      await assertNoHorizontalOverflow(page);

      await dialog.getByRole('button', { name: /Close authentication modal/i }).click();
      await expect(dialog).toBeHidden();
    }
  });
});

test.describe('Tablet Time — Staging authenticated parent workflow', () => {
  test.skip(
    !parentEmail || !parentPassword,
    'Set E2E_PARENT_EMAIL and E2E_PARENT_PASSWORD against a deployed staging project to run parent E2E tests.'
  );

  test('parent signs in, checks medication days/cost inputs, appointment fee, and alerts delivery status', async ({
    page,
  }) => {
    await page.goto('/');
    await signInWithEmail(page, parentEmail, parentPassword);

    await expect(page.getByText(/Hello,|Today's Medication Schedule/i)).toBeVisible({ timeout: 20_000 });
    await assertNoHorizontalOverflow(page);

    // Medications tab: verify weekday selector and optional INR estimated cost input
    await clickVisibleNav(page, /Medications/i);
    await assertNoHorizontalOverflow(page);

    const addMedBtn = page.getByRole('button', { name: /Add Medicine/i }).first();
    if (await addMedBtn.isVisible().catch(() => false)) {
      await addMedBtn.click();
      await expect(page.getByText(/Days of Week/i)).toBeVisible();
      await expect(page.getByText(/Estimated Cost/i)).toBeVisible();
      await assertNoHorizontalOverflow(page);
      await page.getByRole('button', { name: /^Cancel$/i }).first().click();
    }

    // Appointments tab: verify optional Consultation Fee field
    await clickVisibleNav(page, /Appointments/i);
    await assertNoHorizontalOverflow(page);
    const addApptBtn = page.getByRole('button', { name: /Add Appointment/i }).first();
    if (await addApptBtn.isVisible().catch(() => false)) {
      await addApptBtn.click();
      await expect(page.getByText(/Consultation Fee/i)).toBeVisible();
      await assertNoHorizontalOverflow(page);
      await page.getByRole('button', { name: /^Cancel$/i }).first().click();
    }

    // Alerts tab: verify notifications view renders without overflow
    await clickVisibleNav(page, /Alerts/i);
    await assertNoHorizontalOverflow(page);
    await expect(page.getByText(/Family Notifications|Alerts & Notifications/i)).toBeVisible();
  });
});

test.describe('Tablet Time — Staging authenticated caregiver workflow', () => {
  test.skip(
    !caregiverEmail || !caregiverPassword,
    'Set E2E_CAREGIVER_EMAIL and E2E_CAREGIVER_PASSWORD against a deployed staging project to run caregiver E2E tests.'
  );

  test('caregiver signs in and renders overview and navigation cleanly across viewports', async ({
    page,
  }) => {
    await page.goto('/');
    await signInWithEmail(page, caregiverEmail, caregiverPassword);

    await expect(page.getByText(/Caregiver Overview/i)).toBeVisible({ timeout: 20_000 });
    await assertNoHorizontalOverflow(page);

    await clickVisibleNav(page, /Medications/i);
    await assertNoHorizontalOverflow(page);

    await clickVisibleNav(page, /Records/i);
    await assertNoHorizontalOverflow(page);
  });
});

test.describe('Tablet Time — Staging authenticated platform admin workflow', () => {
  test.skip(
    !adminEmail || !adminPassword,
    'Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD against a deployed staging project to run admin E2E tests.'
  );

  test('platform admin signs in, opens Admin Console, and verifies privacy notice across viewports', async ({
    page,
  }) => {
    await page.goto('/');
    await signInWithEmail(page, adminEmail, adminPassword);

    const adminBtn = page.getByRole('button', { name: /^Admin$/i }).first();
    await expect(adminBtn).toBeVisible({ timeout: 20_000 });
    await adminBtn.click();

    await expect(page.getByText(/Platform Administration/i)).toBeVisible();
    await expect(page.getByText(/Medical privacy boundary/i)).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });
});

