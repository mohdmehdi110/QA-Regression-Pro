
const { test, expect } = require('@playwright/test');

const BASE_URL = process.env.BASE_URL;

test.describe('PSA Smoke Tests', () => {

  test('Verify homepage loads successfully @smoke', async ({ page }) => {
    const response = await page.goto(BASE_URL);

    expect(response.status()).toBe(200);
    await expect(page).toHaveTitle(/.+/);
  });

  test('Verify homepage has visible content @smoke', async ({ page }) => {
    await page.goto(BASE_URL);

    await expect(page.locator('body')).toBeVisible();
  });

  test('Verify homepage does not return server error @smoke', async ({ page }) => {
    const response = await page.goto(BASE_URL);

    expect(response.status()).toBeLessThan(500);
  });

});
test('Verify invalid page returns 404 @smoke', async ({ page }) => {
    const response = await page.goto(
        `${BASE_URL}this-page-does-not-exist-12345`
    );

    expect(response.status()).toBe(404);
});
