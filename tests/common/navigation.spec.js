const { test, expect } = require('@playwright/test');

const BASE_URL = process.env.BASE_URL;

test.describe('Common Navigation Tests', () => {

  test('Verify website navigation links are available', async ({ page }) => {
    await page.goto(BASE_URL);

    const links = page.locator('a:visible');
    const count = await links.count();

    expect(count).toBeGreaterThan(0);

    console.log(`Total visible navigation links found: ${count}`);
  });

});