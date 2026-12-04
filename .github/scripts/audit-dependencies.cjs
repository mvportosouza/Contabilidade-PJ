#!/usr/bin/env node
'use strict';

const { spawnSync } = require('node:child_process');

const BLOCKING_SEVERITIES = new Set(['high', 'critical']);

function runNpm(args) {
  const result = spawnSync('npm', args, {
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
    windowsHide: true,
  });

  if (result.error) {
    console.error(`Failed to run npm ${args.join(' ')}: ${result.error.message}`);
    process.exit(2);
  }

  return {
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
  };
}

function printOutput(result) {
  if (result.stdout.trim()) {
    process.stdout.write(result.stdout.endsWith('\n') ? result.stdout : `${result.stdout}\n`);
  }
  if (result.stderr.trim()) {
    process.stderr.write(result.stderr.endsWith('\n') ? result.stderr : `${result.stderr}\n`);
  }
}

console.log('== Blocking audit: production dependencies ==');
const productionAudit = runNpm(['audit', '--omit=dev', '--audit-level=high']);
printOutput(productionAudit);
if (productionAudit.status !== 0) {
  console.error('FAIL: production dependency audit failed.');
  process.exit(1);
}

console.log('\n== Full audit: production and development dependencies ==');
const fullAudit = runNpm(['audit', '--json']);
if (fullAudit.stderr.trim()) process.stderr.write(`${fullAudit.stderr}\n`);

let report;
try {
  report = JSON.parse(fullAudit.stdout);
} catch (error) {
  console.error('FAIL: npm audit did not return valid JSON; refusing to skip the audit.');
  if (fullAudit.stdout.trim()) process.stdout.write(`${fullAudit.stdout}\n`);
  console.error(error.message);
  process.exit(1);
}

const vulnerabilities = report.vulnerabilities || {};
const packageNames = Object.keys(vulnerabilities).sort();
const totals = report.metadata?.vulnerabilities || {};
console.log(
  `Audit summary: ${totals.total ?? packageNames.length} vulnerable package entries; ` +
  `${totals.high ?? 0} high, ${totals.critical ?? 0} critical.`,
);

for (const name of packageNames) {
  const item = vulnerabilities[name];
  const via = (item.via || []).map((entry) =>
    typeof entry === 'string'
      ? entry
      : `${entry.title || entry.name || 'advisory'} (${entry.url || 'URL unavailable'})`,
  );
  console.log(
    `- ${name}: ${item.severity}; direct=${item.isDirect}; via=${via.join('; ') || 'not specified'}`,
  );
}

if (packageNames.length === 0 && fullAudit.status !== 0) {
  console.error('FAIL: npm audit returned a non-zero status without reporting package details.');
  process.exit(1);
}

const blockingPackages = packageNames.filter((name) =>
  BLOCKING_SEVERITIES.has(vulnerabilities[name].severity),
);

if (blockingPackages.length > 0) {
  console.error('\nFAIL: unapproved high/critical vulnerabilities remain.');
  for (const name of blockingPackages) {
    const item = vulnerabilities[name];
    console.error(`- ${name}: ${item.severity}`);
  }
  process.exit(1);
}

if (packageNames.length > 0) {
  console.warn('\nWARNING: low/moderate advisories remain; they are reported but do not block this high/critical gate.');
}

console.log('PASS: no high or critical dependency advisories were found.');
