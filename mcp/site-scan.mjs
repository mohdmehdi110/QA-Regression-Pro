import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'reports');
const VIEWPORTS = [
  { name: 'Desktop', width: 1280, height: 800 },
  { name: 'Tablet', width: 768, height: 1024 },
  { name: 'Mobile', width: 375, height: 812 }
];
const SKIP_CRAWL = /\.(pdf|jpe?g|png|gif|svg|webp|zip|docx?|xlsx?|mp4|mp3)$/i;
const RESTRICTED = [401, 403, 429, 999];
const clean = (u) => { const x = new URL(u); x.hash = ''; return x.href; };
const first = (arr, n = 3) => arr.slice(0, n).join(' | ') + (arr.length > n ? ` (+${arr.length - n} aur)` : '');

/* ---------------- Performance + Functional helpers ---------------- */

const PERF_INIT = `(() => {
  window.__perf = { lcp: 0, cls: 0 };
  try {
    new PerformanceObserver((l) => {
      const e = l.getEntries();
      const x = e[e.length - 1];
      if (x) window.__perf.lcp = x.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (!e.hadRecentInput) window.__perf.cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  } catch (e) {}
})();`;

async function collectPerf(page) {
  return page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0] || {};
    const paint = performance.getEntriesByType('paint').find((p) => p.name === 'first-contentful-paint');
    const res = performance.getEntriesByType('resource');
    const transfer = res.reduce((s, r) => s + (r.transferSize || 0), nav.transferSize || 0);
    const biggest = res.slice().sort((a, b) => (b.transferSize || 0) - (a.transferSize || 0))[0];
    return {
      ttfb: Math.round(nav.responseStart || 0),
      dcl: Math.round(nav.domContentLoadedEventEnd || 0),
      load: Math.round(nav.loadEventEnd || 0),
      fcp: Math.round(paint ? paint.startTime : 0),
      lcp: Math.round((window.__perf && window.__perf.lcp) || 0),
      cls: Math.round(((window.__perf && window.__perf.cls) || 0) * 1000) / 1000,
      requests: res.length + 1,
      kb: Math.round(transfer / 1024),
      biggest: biggest ? `${Math.round((biggest.transferSize || 0) / 1024)}KB ${biggest.name.split('?')[0].slice(-80)}` : ''
    };
  });
}

function evaluatePerf(p, url, add) {
  const s = (ms) => (ms / 1000).toFixed(1) + 's';
  if (p.lcp > 4000) add('High', url, 'Performance', `LCP ${s(p.lcp)} (poor, over 4s)`);
  else if (p.lcp > 2500) add('Medium', url, 'Performance', `LCP ${s(p.lcp)} (needs improvement, over 2.5s)`);
  if (p.cls > 0.25) add('High', url, 'Performance', `CLS ${p.cls} (poor, over 0.25)`);
  else if (p.cls > 0.1) add('Medium', url, 'Performance', `CLS ${p.cls} (needs improvement, over 0.1)`);
  if (p.ttfb > 1800) add('High', url, 'Performance', `Server response (TTFB) ${p.ttfb}ms (poor, over 1.8s)`);
  else if (p.ttfb > 800) add('Medium', url, 'Performance', `Server response (TTFB) ${p.ttfb}ms (needs improvement, over 0.8s)`);
  if (p.fcp > 3000) add('Medium', url, 'Performance', `First Contentful Paint ${s(p.fcp)} (slow, over 3s)`);
  if (p.kb > 3000) add('Medium', url, 'Performance', `Page weight ${(p.kb / 1024).toFixed(1)}MB (over 3MB)`);
  if (p.requests > 100) add('Low', url, 'Performance', `${p.requests} requests on one page (over 100)`);
}

async function pageFunctional(page, url, add, rows) {
  const d = await page.evaluate(() => {
    const name = (el) =>
      (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') ||
        (el.querySelector('img[alt]') ? el.querySelector('img[alt]').alt : '') || '').trim();
    const forms = [...document.forms];
    const fields = [...document.querySelectorAll(
      'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]), select, textarea')];
    const unlabeled = fields.filter((f) =>
      !(f.labels && f.labels.length) && !f.getAttribute('aria-label') &&
      !f.getAttribute('aria-labelledby') && !f.getAttribute('title'));
    return {
      forms: forms.length,
      formsNoSubmit: forms.filter((f) => !f.querySelector('button, input[type=submit], input[type=image]')).length,
      unlabeled: unlabeled.length,
      emptyLinks: [...document.querySelectorAll('a[href]')].filter((a) => !name(a)).length,
      hashLinks: document.querySelectorAll('a[href="#"]').length,
      emptyButtons: [...document.querySelectorAll('button')].filter((b) => !name(b)).length,
      badMail: [...document.querySelectorAll('a[href^="mailto:"]')]
        .filter((a) => !/^mailto:[^@\s]+@[^@\s]+\.[^@\s]+/.test(a.getAttribute('href'))).length
    };
  });
  if (d.forms) rows.push({ page: url, check: 'Forms found', result: 'Info', detail: `${d.forms} form(s)` });
  const rec = (check, bad, detail) => {
    rows.push({ page: url, check, result: bad ? 'Fail' : 'Pass', detail: bad ? detail : '' });
    if (bad) add('Low', url, 'Functional', detail);
  };
  rec('Form fields have labels', d.unlabeled, `${d.unlabeled} form fields me label/aria-label nahi hai`);
  rec('Forms have submit button', d.formsNoSubmit, `${d.formsNoSubmit} form(s) me submit button nahi mila`);
  rec('No empty links', d.emptyLinks, `${d.emptyLinks} links ka koi text/aria-label nahi hai`);
  rec('No empty buttons', d.emptyButtons, `${d.emptyButtons} buttons ka koi text/aria-label nahi hai`);
  rec('No placeholder (#) links', d.hashLinks, `${d.hashLinks} links sirf "#" par point kar rahe hain`);
  rec('Valid mailto links', d.badMail, `${d.badMail} mailto links ka format galat hai`);
}


function summarizeLocators(inventory) {
  const summary = {
    totalElements: inventory.length,
    totalCandidates: 0,
    exactMatches: 0,
    reusableExactMatches: 0,
    ambiguous: 0,
    failed: 0,
    strategies: {}
  };

  const reusableStrategies = [
    'getByRole',
    'getByLabel',
    'getByPlaceholder',
    'getByTestId'
  ];

  for (const item of inventory) {
    for (const candidate of item.candidates) {
      summary.totalCandidates++;

      const strategy = candidate.strategy;

      if (!summary.strategies[strategy]) {
        summary.strategies[strategy] = {
          total: 0,
          exact: 0,
          ambiguous: 0,
          failed: 0
        };
      }

      const stats = summary.strategies[strategy];
      stats.total++;

      if (candidate.matchesOriginalElement) {
        summary.exactMatches++;
        stats.exact++;

        if (reusableStrategies.includes(strategy)) {
          summary.reusableExactMatches++;
        }
      } else if (candidate.matchCount > 1) {
        summary.ambiguous++;
        stats.ambiguous++;
      } else {
        summary.failed++;
        stats.failed++;
      }
    }
  }

  return summary;
}

async function discoverLocators(page, url) {
  const elements = await page.evaluate(() => {
    const selector = [
      'a[href]', 'button',
      'input:not([type="hidden"])',
      'select', 'textarea',
      '[role="button"]', '[role="link"]',
      '[role="checkbox"]', '[role="radio"]',
      '[role="tab"]', '[role="menuitem"]'
    ].join(',');

    return [...document.querySelectorAll(selector)].map((el, index) => {
      const marker = `qa-scan-${index}`;
      el.setAttribute('data-qa-scan-id', marker);

      const tag = el.tagName.toLowerCase();
      const type = (el.getAttribute('type') || '').toLowerCase();
      const label = el.labels?.length
        ? [...el.labels].map((item) => item.innerText.trim()).join(' ')
        : '';
      const name = (
        el.getAttribute('aria-label') ||
        label ||
        el.innerText ||
        el.getAttribute('placeholder') ||
        el.getAttribute('title') ||
        el.getAttribute('alt') ||
        el.value ||
        ''
      ).trim().replace(/\s+/g, ' ').slice(0, 150);
      const role = el.getAttribute('role') ||
        (tag === 'a' ? 'link' :
          tag === 'button' || ['submit', 'button', 'reset', 'image'].includes(type) ? 'button' :
            tag === 'textarea' ? 'textbox' :
              tag === 'select' ? 'combobox' :
                tag === 'input' ? ({
                  checkbox: 'checkbox',
                  radio: 'radio',
                  search: 'searchbox',
                  number: 'spinbutton'
                }[type] || 'textbox') : '');

      return {
        marker,
        tag,
        type,
        role,
        name,
        label,
        placeholder: el.getAttribute('placeholder') || '',
        testId: el.getAttribute('data-testid') ||
          el.getAttribute('data-test') ||
          el.getAttribute('data-qa') || ''
      };
    });
  });

  const inventory = [];

  try {
    for (const element of elements) {
      const candidates = [];
      if (element.role && element.name) {
        candidates.push({ strategy: 'getByRole', role: element.role, name: element.name });
      }
      if (element.label) candidates.push({ strategy: 'getByLabel', value: element.label });
      if (element.placeholder) {
        candidates.push({ strategy: 'getByPlaceholder', value: element.placeholder });
      }
      if (element.testId) candidates.push({ strategy: 'getByTestId', value: element.testId });
      candidates.push({
        strategy: 'css',
        value: `[data-qa-scan-id="${element.marker}"]`
      });

      for (const candidate of candidates) {
        try {
          let locator;
          if (candidate.strategy === 'getByRole') {
            locator = page.getByRole(candidate.role, { name: candidate.name, exact: true });
          } else if (candidate.strategy === 'getByLabel') {
            locator = page.getByLabel(candidate.value, { exact: true });
          } else if (candidate.strategy === 'getByPlaceholder') {
            locator = page.getByPlaceholder(candidate.value, { exact: true });
          } else if (candidate.strategy === 'getByTestId') {
            locator = page.getByTestId(candidate.value);
          } else {
            locator = page.locator(candidate.value);
          }

          candidate.matchCount = await locator.count();
          candidate.unique = candidate.matchCount === 1;
          candidate.matchesOriginalElement =
            candidate.unique &&
            await locator.getAttribute('data-qa-scan-id') === element.marker;
        } catch {
          candidate.matchCount = 0;
          candidate.unique = false;
          candidate.matchesOriginalElement = false;
        }
      }

            const priority = [
        'getByRole',
        'getByLabel',
        'getByPlaceholder',
        'getByTestId'
      ];

      const recommended = priority
        .map(strategy => candidates.find(candidate =>
          candidate.strategy === strategy &&
          candidate.unique &&
          candidate.matchesOriginalElement
        ))
        .find(Boolean);
      let recommendedCode = null;

      if (recommended?.strategy === 'getByRole') {
        recommendedCode = `page.getByRole('${recommended.role}', { name: ${JSON.stringify(recommended.name)}, exact: true })`;
      } else if (recommended?.strategy === 'getByLabel') {
        recommendedCode = `page.getByLabel(${JSON.stringify(recommended.value)}, { exact: true })`;
      } else if (recommended?.strategy === 'getByPlaceholder') {
        recommendedCode = `page.getByPlaceholder(${JSON.stringify(recommended.value)}, { exact: true })`;
      
      } else if (recommended?.strategy === 'getByTestId') {
        recommendedCode = `page.getByTestId(${JSON.stringify(recommended.value)})`;
      }
      inventory.push({
        page: url,
        element: element.tag,
        type: element.type,
        role: element.role,
        name: element.name,
        recommendedLocator: recommended || null,
        recommendedCode,
        candidates
      });
    }
  } finally {
    await page.evaluate(() => {
      document.querySelectorAll('[data-qa-scan-id]').forEach((element) => {
        element.removeAttribute('data-qa-scan-id');
      });
    });
  }

  return inventory;
}

async function homeFunctional(context, startUrl, add, rows) {
  const page = await context.newPage();
  const rec = (check, result, detail = '') => {
    rows.push({ page: startUrl, check, result, detail });
    if (result === 'Fail') add('Low', startUrl, 'Functional', `${check}: ${detail}`);
  };
  try {
    console.log('[SCAN] Home page loading...');
    await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    console.log('[SCAN] Mobile menu check starting...');
    console.log('[SCAN] Home page loaded');
    console.log('[SCAN] Starting search check...');
console.log('[SCAN] Home page loaded');
    try {
      const box = page.locator(
        'input[type="search"], input[name="q"], input[name="s"], input[name="search"], input[name="query"], input[placeholder*="search" i]'
      ).filter({ visible: true }).first();
      if (await box.count()) {
        const before = page.url();
        await box.fill('test', { timeout: 5000 });
        await Promise.all([page.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {}), box.press('Enter')]);
        await page.waitForTimeout(1500);
        if (page.url() !== before) rec('Search works', 'Pass');
        else rec('Search works', 'Info', 'URL change nahi hua (AJAX search ho sakta hai), manually check karo');
      } else rec('Search works', 'Skipped', 'Search box nahi mila');
    } catch (e) {
      rec('Search works', 'Info', `Search test complete nahi hua: ${e.message.split('\n')[0]}`);
    }

    try {
      await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      console.log('[SCAN] Mobile menu check starting...');
      await page.setViewportSize({ width: 375, height: 812 });
      const toggle = page.locator(
        'button[aria-label*="menu" i], [class*="hamburger" i], [class*="menu-toggle" i], [class*="nav-toggle" i], [class*="navbar-toggler" i]'
      ).filter({ visible: true }).first();
      console.log('[SCAN] Checking toggle locator...');
      console.log('[SCAN] Toggle count:', await toggle.count());
      if (await toggle.count()) {
        const count = () => page.locator('nav a:visible').count();
        const before = await count();
        const exp = await toggle.getAttribute('aria-expanded');
        await toggle.click({ timeout: 5000 });
        await page.waitForTimeout(600);
        const after = await count();
        const exp2 = await toggle.getAttribute('aria-expanded');
        const works = after > before || (exp !== null && exp !== exp2);
        rec('Mobile menu opens', works ? 'Pass' : 'Fail', works ? '' : 'Menu button click par menu open hota nahi dikha (manually check karo)');
      } else rec('Mobile menu opens', 'Skipped', 'Mobile par menu button nahi mila');
    } catch (e) {
      rec('Mobile menu opens', 'Info', `Menu test complete nahi hua: ${e.message.split('\n')[0]}`);
    }
  } catch (e) {
    rec('Home functional checks', 'Info', `Home page load nahi hua: ${e.message.split('\n')[0]}`);
  } finally {
    await page.close();
  }
}

function addExtraSheets(wb, perfRows, funcRows) {
  const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  const head = (ws) => {
    const h = ws.getRow(1);
    h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    h.fill = fill('FF1F4E78');
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  };
  const rate = (v, good, poor) => (v <= good ? 'FFC6EFCE' : v <= poor ? 'FFFFE699' : 'FFF8CBAD');

  const p = wb.addWorksheet('Performance');
  p.columns = [
    { header: 'URL', key: 'url', width: 60 }, { header: 'TTFB (ms)', key: 'ttfb', width: 11 },
    { header: 'FCP (ms)', key: 'fcp', width: 11 }, { header: 'LCP (ms)', key: 'lcp', width: 11 },
    { header: 'CLS', key: 'cls', width: 8 }, { header: 'DOM loaded (ms)', key: 'dcl', width: 16 },
    { header: 'Load (ms)', key: 'load', width: 11 }, { header: 'Requests', key: 'requests', width: 10 },
    { header: 'Weight (KB)', key: 'kb', width: 12 }, { header: 'Heaviest resource', key: 'biggest', width: 70 }
  ];
  head(p);
  perfRows.forEach((r) => {
    const row = p.addRow(r);
    if (r.ttfb) row.getCell('ttfb').fill = fill(rate(r.ttfb, 800, 1800));
    if (r.fcp) row.getCell('fcp').fill = fill(rate(r.fcp, 1800, 3000));
    if (r.lcp) row.getCell('lcp').fill = fill(rate(r.lcp, 2500, 4000));
    row.getCell('cls').fill = fill(rate(r.cls, 0.1, 0.25));
    row.getCell('kb').fill = fill(rate(r.kb, 2000, 3000));
  });

  const f = wb.addWorksheet('Functional');
  f.columns = [
    { header: 'Page', key: 'page', width: 60 }, { header: 'Check', key: 'check', width: 30 },
    { header: 'Result', key: 'result', width: 10 }, { header: 'Detail', key: 'detail', width: 80 }
  ];
  head(f);
  const colors = { Pass: 'FFC6EFCE', Fail: 'FFF8CBAD', Info: 'FFDDEBF7', Skipped: 'FFEDEDED' };
  funcRows.forEach((r) => {
    const row = f.addRow(r);
    if (colors[r.result]) row.getCell('result').fill = fill(colors[r.result]);
  });
}

/* ---------------- Main scanner ---------------- */

export async function scanSite(startUrl, maxPages = 10) {
  const start = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(startUrl) ? startUrl : 'https://' + startUrl);
  if (!['http:', 'https:'].includes(start.protocol)) throw new Error('Sirf http/https URL allowed hai.');
  const origin = start.origin;

  const pages = [];
  const issues = [];
  const perfRows = [];
  const funcRows = [];
  const locatorInventory = [];
  const allLinks = new Map();
  const add = (severity, page, category, detail) => issues.push({ severity, page, category, detail });
  if (start.protocol !== 'https:') add('Medium', start.href, 'Security', 'Site HTTPS use nahi kar rahi');

  const queue = [clean(start.href)];
  const seen = new Set(queue);
  const linkResults = [];

  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: VIEWPORTS[0] });

    await homeFunctional(context, start.href, add, funcRows);

    while (queue.length && pages.length < maxPages) {
      const url = queue.shift();
      const page = await context.newPage();
      await page.addInitScript(PERF_INIT);
      const consoleErrors = [], failed = [], jsErrors = [];
      page.on('console', (m) => {
        if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) consoleErrors.push(m.text());
      });
      page.on('pageerror', (e) => jsErrors.push(e.message));
      page.on('response', (r) => {
        if (r.status() >= 400 && clean(r.url()) !== url) failed.push(`${r.status()} ${r.url()}`);
      });

      const row = { url, status: '', loadMs: '', title: '', h1: '', Desktop: '', Tablet: '', Mobile: '', issues: 0 };
      const before = issues.length;
      try {
        const t0 = Date.now();
        const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        row.loadMs = Date.now() - t0;
        row.status = resp ? resp.status() : 0;
        if (row.status >= 400) add('High', url, 'HTTP status', `Page ne ${row.status} diya`);
        if (row.loadMs > 5000) add('Medium', url, 'Performance', `Load time ${(row.loadMs / 1000).toFixed(1)}s (5s se zyada)`);

        await page.evaluate(async () => {
          for (let y = 0; y < Math.min(document.body.scrollHeight, 12000); y += 600) {
            window.scrollTo(0, y);
            await new Promise((r) => setTimeout(r, 80));
          }
          window.scrollTo(0, 0);
        });
        await page.waitForTimeout(400);
        const perf = await collectPerf(page);
        perfRows.push({ url, ...perf });
        evaluatePerf(perf, url, add);

        const d = await page.evaluate(() => {
          const q = (s) => document.querySelector(s);
          const imgs = [...document.images];
          return {
            title: document.title.trim(),
            metaDesc: (q('meta[name="description"]')?.content || '').trim(),
            h1: document.querySelectorAll('h1').length,
            hasHeader: !!q('header, [role="banner"]'),
            hasNav: !!q('nav, [role="navigation"]'),
            hasMain: !!q('main, [role="main"]'),
            hasFooter: !!q('footer, [role="contentinfo"]'),
            brokenImages: imgs.filter((i) => i.complete && i.naturalWidth === 0 && i.currentSrc).map((i) => i.currentSrc),
            noAlt: imgs.filter((i) => !i.hasAttribute('alt')).length,
            links: [...document.querySelectorAll('a[href]')].map((a) => a.href)
          };
        });

        row.title = d.title;
        row.h1 = d.h1;
        if (!d.title) add('High', url, 'SEO', 'Page title missing hai');
        if (!d.metaDesc) add('Low', url, 'SEO', 'Meta description missing hai');
        if (d.h1 === 0) add('Medium', url, 'Content', 'H1 heading nahi mila');
        if (d.h1 > 1) add('Low', url, 'Content', `${d.h1} H1 headings mile (1 hona chahiye)`);
        if (!d.hasHeader) add('Medium', url, 'Layout', 'Header element nahi mila');
        if (!d.hasNav) add('Medium', url, 'Layout', 'Navigation element nahi mila');
        if (!d.hasMain) add('Medium', url, 'Layout', 'Main content element nahi mila');
        if (!d.hasFooter) add('Medium', url, 'Layout', 'Footer element nahi mila');
        if (d.brokenImages.length) add('High', url, 'Images', `${d.brokenImages.length} broken image: ${first(d.brokenImages)}`);
        if (d.noAlt) add('Low', url, 'Accessibility', `${d.noAlt} images me alt attribute nahi hai`);

        for (const href of d.links) {
          let u;
          try { u = new URL(href); } catch { continue; }
          if (!['http:', 'https:'].includes(u.protocol)) continue;
          const l = clean(u.href);
          if (!allLinks.has(l)) allLinks.set(l, new Set());
          allLinks.get(l).add(url);
          if (l.startsWith(origin) && !seen.has(l) && !SKIP_CRAWL.test(u.pathname) && seen.size < 500) {
            seen.add(l);
            queue.push(l);
          }
        }

        await pageFunctional(page, url, add, funcRows);
        const discovered = await discoverLocators(page, url);
locatorInventory.push(...discovered);

        for (const v of VIEWPORTS) {
          await page.setViewportSize({ width: v.width, height: v.height });
          console.log('[SCAN] Viewport set, checking menu toggle...');
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
          row[v.name] = overflow ? 'Fail' : 'Pass';
          if (overflow) add('Medium', url, 'Responsive', `${v.name} (${v.width}px) par horizontal scroll aa raha hai`);
        }
      } catch (e) {
        row.status = row.status || 'Error';
        add('High', url, 'Page load', `Page load nahi hua: ${e.message.split('\n')[0]}`);
      } finally {
        await page.close();
      }

      if (consoleErrors.length) add('Medium', url, 'Console', `${consoleErrors.length} console error: ${first(consoleErrors, 2)}`);
      if (jsErrors.length) add('High', url, 'JavaScript', `${jsErrors.length} JS exception: ${first(jsErrors, 2)}`);
            const links = [...allLinks.keys()].slice(0, 300);
      for (let i = 0; i < links.length; i += 5) {
        await Promise.all(links.slice(i, i + 5).map(async (l) => {
          let status = 0, error = '';
          try {
            let r = await context.request.fetch(l, {
              method: 'HEAD',
              timeout: 15000,
              failOnStatusCode: false
            });
            status = r.status();

            if (status >= 400 && status !== 405 && status !== 501) {
              r = await context.request.fetch(l, {
                method: 'GET',
                timeout: 15000,
                failOnStatusCode: false
              });
              status = r.status();
            } else if (status === 405 || status === 501) {
              r = await context.request.fetch(l, {
                method: 'GET',
                timeout: 15000,
                failOnStatusCode: false
              });
              status = r.status();
            }
          } catch (e) {
            error = e.message.split('\n')[0];
          }

          const internal = l.startsWith(origin);
          const foundOn = [...allLinks.get(l)][0];
          let result = 'OK';

          if (status === 0) {
            result = 'Unverified (Timeout/Error)';
            add('Low', foundOn, 'Link Check Warning', `${error || 'No response'}: ${l}`);
          } else if (status >= 400) {
            if (RESTRICTED.includes(status)) {
              result = 'Restricted (manually check karo)';
              add('Low', foundOn, 'Link', `${status} mila (bot-block ho sakta hai): ${l}`);
            } else {
              result = 'Broken';
              add(internal ? 'High' : 'Medium', foundOn, 'Broken link', `${status}: ${l}`);
            }
          }

          linkResults.push({
            url: l,
            status: status || 'Error',
            type: internal ? 'Internal' : 'External',
            foundOn,
            result
          });
        }));
      }
    }
  } finally {
    await browser.close();
  }

  const counts = { High: 0, Medium: 0, Low: 0 };
  issues.forEach((i) => counts[i.severity]++);
  const verdict = counts.High ? 'FAIL' : counts.Medium ? 'PASS WITH WARNINGS' : 'PASS';

  await fs.mkdir(OUT_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
  const locatorFile = path.join(
  OUT_DIR,
  `locators-${start.hostname}-${stamp}.json`
);

const locatorSummary = summarizeLocators(locatorInventory);

await fs.writeFile(
  locatorFile,
  JSON.stringify(locatorInventory, null, 2),
  'utf8'
);

const summaryFile = path.join(
  OUT_DIR,
  `locator-summary-${start.hostname}-${stamp}.json`
);

await fs.writeFile(
  summaryFile,
  JSON.stringify(locatorSummary, null, 2),
  'utf8'
);

const file = path.join(OUT_DIR, `regression-${start.hostname}-${stamp}.xlsx`);
await writeExcel(file, { site: start.href, verdict, counts, pages: pages.length, links: linkResults.length }, pages, issues, linkResults, perfRows, funcRows);
await writeExcel(file, { site: start.href, verdict, counts, pages: pages.length, links: linkResults.length }, pages, issues, linkResults, perfRows, funcRows, locatorInventory);
const avg = (k) => (perfRows.length ? Math.round(perfRows.reduce((s, r) => s + (r[k] || 0), 0) / perfRows.length) : 0);

  const funcFails = funcRows.filter((r) => r.result === 'Fail').length;
  const top = issues.filter((i) => i.severity === 'High').slice(0, 5)
    .map((i) => `- [${i.category}] ${i.detail} (${i.page})`);
  const text = [
    `Site: ${start.href}`,
    `Verdict: ${verdict}`,
    `Pages scanned: ${pages.length} | Links checked: ${linkResults.length}`,
    `Issues: High ${counts.High} | Medium ${counts.Medium} | Low ${counts.Low}`,
    `Performance (avg): TTFB ${avg('ttfb')}ms | LCP ${avg('lcp')}ms | Load ${avg('load')}ms`,
    `Functional checks failed: ${funcFails}`,
    `Locator elements: ${locatorSummary.totalElements}`,
    `Locator candidates: ${locatorSummary.totalCandidates}`,
    `Exact matches: ${locatorSummary.exactMatches} | Reusable exact: ${locatorSummary.reusableExactMatches} | Ambiguous: ${locatorSummary.ambiguous} | Failed: ${locatorSummary.failed}`,
    ...(top.length ? ['', 'Top High issues:', ...top] : []),
    '',
    `Excel report: ${file}`,
    `Locator inventory: ${locatorFile}`
].join('\n');
  return { file, verdict, counts, text, locatorFile, summaryFile, locatorSummary };
}
async function writeExcel(file, meta, pages, issues, links, perfRows = [], funcRows = [], locatorInventory = []) {
  const wb = new ExcelJS.Workbook();
  const style = (ws) => {
    const h = ws.getRow(1);
    h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  };
  const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  const sevColor = { High: 'FFF8CBAD', Medium: 'FFFFE699', Low: 'FFDDEBF7' };

  const s = wb.addWorksheet('Summary');
  s.columns = [{ header: 'Item', key: 'k', width: 24 }, { header: 'Value', key: 'v', width: 70 }];
  style(s);
  [
    ['Site', meta.site],
    ['Scan date', new Date().toLocaleString()],
    ['Verdict', meta.verdict],
    ['Pages scanned', meta.pages],
    ['Links checked', meta.links],
    ['High issues', meta.counts.High],
    ['Medium issues', meta.counts.Medium],
    ['Low issues', meta.counts.Low]
  ].forEach(([k, v]) => s.addRow({ k, v }));
  s.getCell('B3').fill = fill(meta.verdict === 'FAIL' ? 'FFF8CBAD' : meta.verdict === 'PASS' ? 'FFC6EFCE' : 'FFFFE699');
  s.getCell('B3').font = { bold: true };

  const p = wb.addWorksheet('Pages');
  p.columns = [
    { header: 'URL', key: 'url', width: 60 }, { header: 'Status', key: 'status', width: 10 },
    { header: 'Load (ms)', key: 'loadMs', width: 11 }, { header: 'Title', key: 'title', width: 40 },
    { header: 'H1 count', key: 'h1', width: 10 }, { header: 'Desktop', key: 'Desktop', width: 10 },
    { header: 'Tablet', key: 'Tablet', width: 10 }, { header: 'Mobile', key: 'Mobile', width: 10 },
    { header: 'Issues', key: 'issues', width: 8 }
  ];
  style(p);
  pages.forEach((r) => {
    const row = p.addRow(r);
    ['Desktop', 'Tablet', 'Mobile'].forEach((c) => {
      const cell = row.getCell(c);
      if (cell.value === 'Fail') cell.fill = fill('FFF8CBAD');
      if (cell.value === 'Pass') cell.fill = fill('FFC6EFCE');
    });
  });

  const order = { High: 0, Medium: 1, Low: 2 };
  const i = wb.addWorksheet('Issues');
  i.columns = [
    { header: 'Severity', key: 'severity', width: 10 }, { header: 'Page', key: 'page', width: 55 },
    { header: 'Category', key: 'category', width: 16 }, { header: 'Detail', key: 'detail', width: 90 }
  ];
  style(i);
  [...issues].sort((a, b) => order[a.severity] - order[b.severity]).forEach((x) => {
    i.addRow(x).getCell('severity').fill = fill(sevColor[x.severity]);
  });

  const l = wb.addWorksheet('Links');
  l.columns = [
    { header: 'Link', key: 'url', width: 70 }, { header: 'Status', key: 'status', width: 10 },
    { header: 'Type', key: 'type', width: 10 }, { header: 'Found on', key: 'foundOn', width: 55 },
    { header: 'Result', key: 'result', width: 30 }
  ];
  style(l);
  links.forEach((x) => {
    const row = l.addRow(x);
    if (x.result === 'Broken') row.getCell('result').fill = fill('FFF8CBAD');
    else if (x.result !== 'OK') row.getCell('result').fill = fill('FFFFE699');
  });

  addExtraSheets(wb, perfRows, funcRows);
      const loc = wb.addWorksheet('Recommended Locators');
    loc.columns = [
      { header: 'Page', key: 'page', width: 55 },
      { header: 'Element', key: 'element', width: 15 },
      { header: 'Type', key: 'type', width: 15 },
      { header: 'Role', key: 'role', width: 18 },
      { header: 'Name', key: 'name', width: 40 },
      { header: 'Recommended Strategy', key: 'strategy', width: 25 },
      { header: 'Playwright Code', key: 'code', width: 90 }
    ];
    style(loc);

    locatorInventory
      .filter(x => x.recommendedLocator && x.recommendedCode)
      .forEach(x => {
        loc.addRow({
          page: x.page,
          element: x.element,
          type: x.type,
          role: x.role,
          name: x.name,
          strategy: x.recommendedLocator.strategy,
          code: x.recommendedCode
        });
      });
  await wb.xlsx.writeFile(file);
}

export function registerSiteTool(server, z) {
  server.registerTool(
    'site_regression',
    {
      description:
        'Run an automated regression, performance and functional health scan on ANY website URL (crawls pages, checks links, images, SEO basics, layout, console errors, responsive, Core Web Vitals-style timings, forms, search and mobile menu) and save an Excel report. Use when the user gives a website link and wants a regression report.',
      inputSchema: z.object({
        url: z.string().describe('Full website URL, e.g. https://example.com'),
        maxPages: z.number().int().min(1).max(100).optional().describe('Max pages to crawl (default 10)')
      })
    },
    async ({ url, maxPages }) => {
      try {
        const r = await scanSite(url, maxPages ?? 10);
        return { content: [{ type: 'text', text: r.text }] };
      } catch (e) {
        return { content: [{ type: 'text', text: `Scan fail hua: ${e.message}` }], isError: true };
      }
    }
  );
}
