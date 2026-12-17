import{test, expect}from'@playwright/test';

test.describe('POST API Call Tests', () => {
  test('should return a successful response', async ({ request }) => {
    const response = await request.post('https://jsonplaceholder.typicode.com/users', {
      data: {
        name: 'zaidi',
        username: 'zaidi',
        email: ''
      }
    });
    expect(response.status()).toBe(201);
    const data = await response.json();
    expect(data).toHaveProperty('id');
    expect(data).toHaveProperty('name', 'zaidi');
    console.log(response.status());
    console.log(data.id);
    console.log(data.name);

    console.log(data.email);
  });
});