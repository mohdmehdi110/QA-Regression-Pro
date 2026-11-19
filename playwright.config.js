
// @ts-check
import dotenv from 'dotenv';
import { defineConfig, devices } from '@playwright/test';

// Load environment variables
dotenv.config({
  path: `./envs/${process.env.SITE?.toLowerCase() || 'psa'}.env`,
});

export default defineConfig({
  testDir: './tests',

  fullyParallel: true,
  forbidOnly: !!process.env.CI,

  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,

  reporter: [
    ['html', {
      outputFolder: 'reports/html-report',
      open: 'never',
    }],
    ['json', {
      outputFile: 'reports/results.json',
    }],
  ],

  outputDir: 'reports/test-results',

  use: {
    baseURL: process.env.BASE_URL,
    trace: 'on',
    video: 'on',
    screenshot: 'on',
    headless: !!process.env.CI,
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
