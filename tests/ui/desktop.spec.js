
import { test, expect } from '@playwright/test';

test.describe('PSA Homepage Desktop UI Tests', () => {

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({
      width: 1440,
      height: 900
    });

    await page.goto('/');
  });

  test('TC01 - Verify homepage loads successfully', async ({ page }) => {
    await expect(page.locator('body')).toBeVisible();
  });

  test('TC02 - Verify homepage has a valid page title', async ({ page }) => {
    await expect(page).toHaveTitle(/.+/);
  });

  test('TC03 - Verify website header is visible', async ({ page }) => {
    await expect(page.locator('header').first()).toBeVisible();
  });

  test('TC04 - Verify main navigation is visible', async ({ page }) => {
    await expect(page.getByRole('navigation').first()).toBeVisible();
  });

  test('TC05 - Verify main content is visible', async ({ page }) => {
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('TC06 - Verify website footer is visible', async ({ page }) => {
    await expect(page.locator('footer').first()).toBeVisible();
  });

});
