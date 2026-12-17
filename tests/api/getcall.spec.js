import { test, expect } from '@playwright/test';

test.describe('GET API Call Tests', () => {
  test('should return a successful response', async ({ request }) => {
    const response = await request.get('https://jsonplaceholder.typicode.com/users/1');
    expect(response.status()).toBe(200);
    const data = await response.json();
    expect(data).toHaveProperty('id', 1);
    expect(data).toHaveProperty('name');
    const responsestatus = response.status();
    expect(responsestatus).toBe(200);
    console.log(`Response Status: ${responsestatus}`);
    console.log(data.id == 10);
    console.log(data.name== 'zaidi');
  });
});