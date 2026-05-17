#!/usr/bin/env node
/**
 * Compare bench results against a baseline and fail if regressions exceed threshold.
 * 
 * Usage:
 *   node bench/compare.js --baseline <file> --actual <file> [--threshold <0.15>]
 * 
 * Exits with 0 if no regressions, 1 if regressions found.
 */

'use strict';

const fs = require('fs');

function parseArgs(argv) {
  const args = { threshold: 0.15 };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--baseline')  args.baseline = argv[++i];
    else if (a === '--actual') args.actual = argv[++i];
    else if (a === '--threshold') args.threshold = parseFloat(argv[++i]);
  }
  return args;
}

function loadResults(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function main() {
  const args = parseArgs(process.argv);

  if (!args.baseline || !args.actual) {
    console.error('Usage: node compare.js --baseline <file> --actual <file> [--threshold 0.15]');
    process.exit(1);
  }

  const baseline = loadResults(args.baseline);
  const actual = loadResults(args.actual);

  const baselineMap = new Map(baseline.scenarios.map(s => [s.scenario, s]));
  const actualMap = new Map(actual.scenarios.map(s => [s.scenario, s]));

  let regressions = 0;
  let improvements = 0;

  console.log(`\nPerformance comparison (threshold: ${(args.threshold * 100).toFixed(0)}% regression)`);
  console.log('─'.repeat(80));
  console.log(`${'Scenario'.padEnd(20)} ${'Baseline p95'.padStart(15)} ${'Actual p95'.padStart(12)} ${'Delta'.padStart(10)} Status`);
  console.log('─'.repeat(80));

  for (const [scenario, actualResult] of actualMap) {
    if (actualResult.error) {
      console.log(`${scenario.padEnd(20)} ERROR: ${actualResult.error}`);
      continue;
    }

    const baseResult = baselineMap.get(scenario);
    if (!baseResult) {
      console.log(`${scenario.padEnd(20)} ${'N/A'.padStart(15)} ${actualResult.p95.toFixed(1).padStart(12)} ${'NEW'.padStart(10)} ✓ new`);
      continue;
    }

    const delta = (actualResult.p95 - baseResult.p95) / baseResult.p95;
    const deltaStr = `${delta >= 0 ? '+' : ''}${(delta * 100).toFixed(1)}%`;
    const isRegression = delta > args.threshold;
    const isImprovement = delta < -0.05;

    if (isRegression) regressions++;
    else if (isImprovement) improvements++;

    const status = isRegression ? '✗ REGRESSION' : isImprovement ? '✓ improved' : '✓ ok';
    console.log(
      `${scenario.padEnd(20)} ${baseResult.p95.toFixed(1).padStart(14)}ms ${actualResult.p95.toFixed(1).padStart(11)}ms ${deltaStr.padStart(10)} ${status}`
    );
  }

  console.log('─'.repeat(80));
  console.log(`\nSummary: ${regressions} regression(s), ${improvements} improvement(s)`);

  if (regressions > 0) {
    console.error(`\n❌ FAILED: ${regressions} scenario(s) regressed by more than ${(args.threshold * 100).toFixed(0)}%`);
    process.exit(1);
  } else {
    console.log('\n✅ PASSED: No regressions detected');
    process.exit(0);
  }
}

main();
