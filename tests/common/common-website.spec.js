
const { test, expect } = require('@playwright/test');

const BASE_URL = process.env.BASE_URL;

test.describe('Common Website Tests', () => {

  test('Verify homepage loads successfully', async ({ page }) => {
    const response = await page.goto(BASE_URL);

    expect(response.status()).toBe(200);
    await expect(page.locator('body')).toBeVisible();
  });

  test('Verify website title is not empty', async ({ page }) => {
    await page.goto(BASE_URL);

    const title = await page.title();

    expect(title.trim().length).toBeGreaterThan(0);
  });
  test('Verify homepage URL is correct', async ({ page }) => {
  await page.goto(BASE_URL);

  await expect(page).toHaveURL(BASE_URL);
});

});
