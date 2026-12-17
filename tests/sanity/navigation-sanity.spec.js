
const { test, expect } = require('@playwright/test');

const BASE_URL = process.env.BASE_URL;

test.describe('PSA Navigation Sanity Tests', () => {

  test.beforeEach(async ({ page }) => {
    await page.goto(BASE_URL);
  });

  test('Verify main navigation items are visible @sanity', async ({ page }) => {
    const navigationItems = [
      'Organisations we oversee',
      'Improving regulation',
      'News & updates',
      'Publications Hub',
      'About us'
    ];

    for (const item of navigationItems) {
      await expect(
        page.getByText(item, { exact: true }).first()
      ).toBeVisible();
    }
  });

  test('Verify search field is visible @sanity', async ({ page }) => {
    await expect(
      page.getByRole('textbox', {
        name: 'Main header search input'
      })
    ).toBeVisible();
  });

  test('Verify Check a practitioner link is visible @sanity', async ({ page }) => {
    await expect(
      page.getByRole('link', {
        name: 'Check a practitioner'
      })
    ).toBeVisible();
  });

  test('Verify Check a practitioner navigation @sanity', async ({ page }) => {
    await page.getByRole('link', {
      name: 'Check a practitioner'
    }).click();

    await expect(page).toHaveURL(/\/practitioners(?:\?.*)?$/);

    await expect(
      page.getByRole('heading', {
        name: 'Check a Practitioner'
      })
    ).toBeVisible();
  });

});
