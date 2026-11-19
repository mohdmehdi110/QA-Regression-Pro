import { test, expect } from '@playwright/test';

test.describe('PSA Homepage Responsive Tests', () => {

  test('TC07 - Verify homepage works on tablet viewport', async ({ page }) => {
    await page.setViewportSize({
      width: 768,
      height: 1024
    });

    await page.goto('/');

    await expect(page.locator('body')).toBeVisible();
    await expect(page.locator('header').first()).toBeVisible();
  });

  test('TC08 - Verify homepage works on mobile viewport', async ({ page }) => {
    await page.setViewportSize({
      width: 390,
      height: 844
    });

    await page.goto('/');

    await expect(page.locator('body')).toBeVisible();
    await expect(page.locator('header').first()).toBeVisible();
  });

});