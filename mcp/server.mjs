import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';
import { registerSiteTool } from './site-scan.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';

const run = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPORT_FILE = path.join(ROOT, 'reports', 'last-run.json');
const NODE_DIR = path.dirname(process.execPath);
const stripAnsi = (s = '') => s.replace(/\u001b\[[0-9;]*m/g, '');

function collectSpecs(suites, out = []) {
  for (const suite of suites || []) {
    for (const spec of suite.specs || []) {
      const test = spec.tests?.[0];
      const lastResult = test?.results?.[test.results.length - 1];
      out.push({
        title: spec.title,
        file: spec.file,
        status: test?.status, // expected | unexpected | flaky | skipped
        error: stripAnsi(lastResult?.error?.message || '').split('\n')[0]
      });
    }
    collectSpecs(suite.suites, out);
  }
  return out;
}

function summarize(report) {
  const s = report.stats || {};
  const failed = collectSpecs(report.suites).filter(x => x.status === 'unexpected');
  const lines = [
    `Passed: ${s.expected ?? 0} | Failed: ${s.unexpected ?? 0} | Flaky: ${s.flaky ?? 0} | Skipped: ${s.skipped ?? 0}`,
    `Duration: ${Math.round((s.duration ?? 0) / 1000)}s`
  ];
  if (failed.length) {
    lines.push('', 'Failed tests:');
    for (const f of failed) lines.push(`- ${f.file} > ${f.title}\n    ${f.error}`);
  }
  return lines.join('\n');
}

const text = (t, isError = false) => ({ content: [{ type: 'text', text: t }], isError });

function createServer() {
  const server = new McpServer({ name: 'qa-regression-server', version: '1.1.0' });

  server.registerTool(
    'check_qa_status',
    {
      description: 'Check QA Regression project status',
      inputSchema: z.object({ projectName: z.string() })
    },
    async ({ projectName }) => text(`${projectName} MCP server is working successfully!`)
  );

  server.registerTool(
    'run_tests',
    {
      description:
        'Run Playwright tests and return a pass/fail summary. Optionally pass a folder or spec file, e.g. tests/regression',
      inputSchema: z.object({
        target: z.string().optional().describe('Folder or spec file relative to project root')
      })
    },
    async ({ target }) => {
      if (target && (target.startsWith('-') || target.includes('..'))) {
        return text('Invalid target path.', true);
      }
      const args = ['playwright', 'test', ...(target ? [target] : []), '--reporter=json'];
      let stdout;
      try {
        ({ stdout } = await run(path.join(NODE_DIR, 'npx'), args, {
          cwd: ROOT,
          maxBuffer: 50 * 1024 * 1024,
          timeout: 15 * 60 * 1000,
          env: { ...process.env, PATH: `${NODE_DIR}:${process.env.PATH}` }
        }));
      } catch (e) {
        // Playwright exits non-zero when tests fail; stdout still has the report
        stdout = e.stdout;
        if (!stdout) return text(`Playwright did not run: ${stripAnsi(e.stderr || e.message)}`, true);
      }
      let report;
      try {
        report = JSON.parse(stdout);
      } catch {
        return text(`Could not read Playwright output: ${stripAnsi(stdout).slice(0, 500)}`, true);
      }
      await fs.mkdir(path.dirname(REPORT_FILE), { recursive: true });
      await fs.writeFile(REPORT_FILE, JSON.stringify(report));
      return text(summarize(report));
    }
  );

  server.registerTool(
    'get_last_report',
    {
      description: 'Show the summary and failed tests from the last run_tests run',
      inputSchema: z.object({})
    },
    async () => {
      try {
        const report = JSON.parse(await fs.readFile(REPORT_FILE, 'utf8'));
        return text(summarize(report));
      } catch {
        return text('No previous run found. Use run_tests first.', true);
      }
    }
  );
  registerSiteTool(server, z);

  return server;
}

serveStdio(createServer);
