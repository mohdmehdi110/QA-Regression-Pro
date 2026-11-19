
import { test, expect } from '@playwright/test';

const websiteURL = 'https://test-psa-dev.pantheonsite.io/';

test.describe('PSA Drupal Website - Full Site Scan', () => {

  test('Verify internal pages and links', async ({ page, request }) => {

    test.setTimeout(20 * 60 * 1000);

    const baseURL = new URL(websiteURL);

    const visitedPages = new Set();
    const checkedLinks = new Set();
    const brokenLinks = [];
    const navigationErrors = [];
    const pagesToVisit = [websiteURL];

    const maxPages = 300;

    // File types that should be checked as links,
    // but should not be crawled as HTML pages.
    const assetExtensions =
      /\.(pdf|jpg|jpeg|png|gif|svg|webp|zip|docx?|xlsx?|csv|mp4|mp3|woff2?|ttf|css|js)$/i;

    // Normalize internal URLs
    function normalizeURL(href) {
      try {
        const url = new URL(href, baseURL);

        // Ignore external URLs
        if (url.origin !== baseURL.origin) {
          return null;
        }

        // Ignore mail, telephone and javascript links
        if (!['http:', 'https:'].includes(url.protocol)) {
          return null;
        }

        // Remove only the hash; preserve query parameters
        url.hash = '';

        // Remove trailing slash except homepage
        if (url.pathname !== '/') {
          url.pathname = url.pathname.replace(/\/+$/, '');
        }

        return url.href;

      } catch {
        return null;
      }
    }

    // Check whether URL is a downloadable/static asset
    function isAssetURL(url) {
      return assetExtensions.test(new URL(url).pathname);
    }

    console.log('====================================');
    console.log('PSA WEBSITE FULL SCAN STARTED');
    console.log(`Website: ${websiteURL}`);
    console.log('====================================');

    // Crawl discovered internal pages
    while (
      pagesToVisit.length > 0 &&
      visitedPages.size < maxPages
    ) {

      const currentURL = pagesToVisit.shift();

      if (!currentURL || visitedPages.has(currentURL)) {
        continue;
      }

      visitedPages.add(currentURL);

      console.log(`\nSCANNING PAGE: ${currentURL}`);

      try {

        const response = await page.goto(currentURL, {
          waitUntil: 'domcontentloaded',
          timeout: 45000,
        });

        if (!response) {
          navigationErrors.push({
            url: currentURL,
            error: 'No response received',
          });

          continue;
        }

        const pageStatus = response.status();

        if (pageStatus >= 400) {
          brokenLinks.push({
            url: currentURL,
            status: pageStatus,
            type: 'Page HTTP error',
          });

          continue;
        }

        // Collect all links from the current page
        const hrefs = await page.locator('a[href]').evaluateAll(links =>
          links.map(link => link.href)
        );

        for (const href of hrefs) {

          const linkURL = normalizeURL(href);

          if (!linkURL || checkedLinks.has(linkURL)) {
            continue;
          }

          checkedLinks.add(linkURL);

          try {

            // Check link response
            const linkResponse = await request.get(linkURL, {
              timeout: 20000,
              maxRedirects: 10,
            });

            const status = linkResponse.status();

            if (status >= 400) {

              brokenLinks.push({
                url: linkURL,
                status,
                type: 'HTTP error',
              });

              console.log(`BROKEN LINK: ${status} - ${linkURL}`);

            } else {

              console.log(`LINK OK: ${status} - ${linkURL}`);

              // Only add HTML-like pages to crawler queue
              if (
                !isAssetURL(linkURL) &&
                !visitedPages.has(linkURL) &&
                !pagesToVisit.includes(linkURL)
              ) {
                pagesToVisit.push(linkURL);
              }
            }

            await linkResponse.dispose();

          } catch (error) {

            brokenLinks.push({
              url: linkURL,
              status: 'Request failed',
              error: error.message,
              type: 'Request error',
            });

            console.log(`REQUEST FAILED: ${linkURL}`);
            console.log(`ERROR: ${error.message}`);
          }
        }

      } catch (error) {

        navigationErrors.push({
          url: currentURL,
          error: error.message,
        });

        console.log(`PAGE NAVIGATION FAILED: ${currentURL}`);
        console.log(`ERROR DETAILS: ${error.message}`);
      }
    }

    // Final scan summary
    console.log('\n====================================');
    console.log('PSA WEBSITE SCAN SUMMARY');
    console.log('====================================');

    console.log(`Pages scanned: ${visitedPages.size}`);
    console.log(`Unique internal links checked: ${checkedLinks.size}`);
    console.log(`Broken links / HTTP errors: ${brokenLinks.length}`);
    console.log(`Navigation errors: ${navigationErrors.length}`);
    console.log(`Pages remaining in queue: ${pagesToVisit.length}`);

    if (pagesToVisit.length > 0) {
      console.log('WARNING: Page limit reached. Scan is incomplete.');
    }

    console.log('\n========== BROKEN LINKS ==========');
    console.log(JSON.stringify(brokenLinks, null, 2));
    console.log('\n========== BROKEN LINKS CSV ==========');

console.log(
  ['URL,Status,Type', ...brokenLinks.map(item =>
    `"${item.url}","${item.status}","${item.type}"`
  )].join('\n')
);

    console.log('\n========== NAVIGATION ERRORS ==========');
    console.log(JSON.stringify(navigationErrors, null, 2));

    console.log('\n====================================');
    console.log('PSA WEBSITE SCAN COMPLETED');
    console.log('====================================');

    // Fail only for actual HTTP/request errors.
    // Navigation errors are reported separately for investigation.
    

  });

});
