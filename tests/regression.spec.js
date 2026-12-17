
const { test, expect } = require('@playwright/test');

const BASE_URL = process.env.BASE_URL;

test.describe('PSA Practitioner Regression Tests', () => {

  // Test 1: Practitioner directory page
  test('Verify practitioner directory page loads successfully @regression', async ({ page }) => {
    await page.goto(`${BASE_URL}practitioners`);

    await expect(page).toHaveURL(/\/practitioners/);

    await expect(
      page.getByRole('heading', { name: 'Check a Practitioner' })
    ).toBeVisible();

    await expect(
      page.getByRole('combobox', { name: 'Filter by' })
    ).toBeVisible();
  });

  // Test 2: Invalid practitioner URL
  test('Verify invalid practitioner URL returns 404 @regression', async ({ page }) => {
    const response = await page.goto(
      `${BASE_URL}practitioners/invalid-practitioner-12345`
    );

    expect(response.status()).toBe(404);
  });

  // Test 3: Practitioner filter dropdown options
  test('Verify practitioner filter dropdown options @regression', async ({ page }) => {
    await page.goto(`${BASE_URL}practitioners`);

    const filter = page.getByRole('combobox', { name: 'Filter by' });

    await expect(filter).toBeVisible();

    await expect(
      filter.locator('option').filter({
        hasText: /^Acupuncturist$/
      })
    ).toHaveCount(1);
  });

  // Test 4: Practitioner filter selection
  test('Verify practitioner filter selection @regression', async ({ page }) => {
    await page.goto(`${BASE_URL}practitioners`);

    const filter = page.getByRole('combobox', {
      name: 'Filter by'
    });

    await filter.selectOption({ label: 'Acupuncturist' });

    await expect(page).toHaveURL(/\/practitioners\/acupuncturist/);

    await expect(
      page.getByRole('heading', {
        name: 'Acupuncturist',
        exact: true
      })
    ).toBeVisible();

    console.log('Filtered URL:', page.url());
  });

  // Test 5: Practitioner directory pagination
  

  // Test 5: Practitioner directory pagination
  test('Verify practitioner directory pagination @regression', async ({ page }) => {
    await page.goto(`${BASE_URL}practitioners`);

    const pageTwo = page.getByRole('link', {
      name: 'Go to page number 2'
    });

    await expect(pageTwo).toBeVisible();

    await pageTwo.click();

    await expect(
      page.locator('.o-reactlisting__pagination li.active')
    ).toContainText('2');
  });
// Test 6: Verify default pagination parameter after filter selection
test('Verify practitioner filter URL contains default page parameter @regression', async ({ page }) => {
  await page.goto(`${BASE_URL}practitioners`);

  const filter = page.getByRole('combobox', {
    name: 'Filter by'
  });

  await filter.selectOption({ label: 'Acupuncturist' });

  await expect(page).toHaveURL(
    /\/practitioners\/acupuncturist\?page=1/
  );
});

// Test 7: Verify browser back navigation after practitioner filter
test('Verify browser back navigation after practitioner filter @regression', async ({ page }) => {
  await page.goto(`${BASE_URL}practitioners`);

  const filter = page.getByRole('combobox', {
    name: 'Filter by'
  });

  await filter.selectOption({ label: 'Acupuncturist' });

  await expect(page).toHaveURL(/\/practitioners\/acupuncturist/);

  await page.goBack();

  await expect(page).toHaveURL(/\/practitioners(\?page=1)?\/?$/);

  await expect(
    page.getByRole('heading', { name: 'Check a Practitioner' })
  ).toBeVisible();
});
});
