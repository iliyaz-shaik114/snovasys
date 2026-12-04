import { expect, test } from '@playwright/test';

test.describe('TrustVault End-to-End Security Flow', () => {
  test('owner uploads private document, shares VIEW, then revokes collaborator immediately', async ({
    browser,
  }) => {
    const suffix = Date.now();
    const ownerEmail = `e2e-owner-${suffix}@trustvault.local`;
    const collabEmail = `e2e-collab-${suffix}@trustvault.local`;
    const password = 'VaultE2E#2026!Secure';

    const ownerCtx = await browser.newContext();
    const collabCtx = await browser.newContext();
    const ownerPage = await ownerCtx.newPage();
    const collabPage = await collabCtx.newPage();

    try {
      // 1. Register Collaborator
      await collabPage.goto('/signup');
      await collabPage.getByPlaceholder('Alice Mercer').fill('E2E Collaborator');
      await collabPage.getByPlaceholder('alice@company.com').fill(collabEmail);
      await collabPage
        .getByPlaceholder('Min 10 chars, upper, lower, number')
        .fill(password);
      await collabPage.getByRole('button', { name: /Create Account/i }).click();
      await expect(collabPage).toHaveURL(/\/dashboard/);

      // 2. Register Owner
      await ownerPage.goto('/signup');
      await ownerPage.getByPlaceholder('Alice Mercer').fill('E2E Owner');
      await ownerPage.getByPlaceholder('alice@company.com').fill(ownerEmail);
      await ownerPage
        .getByPlaceholder('Min 10 chars, upper, lower, number')
        .fill(password);
      await ownerPage.getByRole('button', { name: /Create Account/i }).click();
      await expect(ownerPage).toHaveURL(/\/dashboard/);

      // 3. Owner uploads a confidential TXT document
      await ownerPage.goto('/upload');
      await ownerPage.locator('input[type="file"]').setInputFiles({
        name: `secret-e2e-${suffix}.txt`,
        mimeType: 'text/plain',
        buffer: Buffer.from('Top secret quarterly board minutes.', 'utf8'),
      });
      await ownerPage
        .getByRole('button', { name: /Encrypt & Store Privately/i })
        .click();
      await expect(ownerPage).toHaveURL(/\/documents\/[0-9a-f-]+/);
      const docUrl = ownerPage.url();

      // 4. Collaborator trying direct document URL BEFORE sharing must be denied
      await collabPage.goto(docUrl);
      await expect(collabPage.getByText(/Access Denied/i)).toBeVisible();

      // 5. Owner grants VIEW permission to Collaborator
      await ownerPage.getByRole('link', { name: /Manage Sharing/i }).click();
      await ownerPage
        .getByPlaceholder(/Search registered user email/i)
        .fill(collabEmail);
      await ownerPage.getByRole('button', { name: /^Grant Access$/i }).click();
      await expect(ownerPage.getByText(collabEmail)).toBeVisible();

      // 6. Collaborator can now preview the document, but has no Download button
      await collabPage.goto(docUrl);
      await expect(
        collabPage.getByText('Top secret quarterly board minutes.')
      ).toBeVisible();
      await expect(
        collabPage.getByText(/VIEW-only \(Downloads disabled\)/i)
      ).toBeVisible();

      // 7. Owner revokes Collaborator's access immediately
      await ownerPage.getByRole('button', { name: /Revoke/i }).click();
      await expect(
        ownerPage.getByText(/Immediately revoked access/i)
      ).toBeVisible();

      // 8. Collaborator reloading the same URL is immediately denied
      await collabPage.reload();
      await expect(collabPage.getByText(/Access Denied/i)).toBeVisible();
    } finally {
      await ownerCtx.close();
      await collabCtx.close();
    }
  });
});
