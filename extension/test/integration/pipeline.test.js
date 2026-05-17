#!/usr/bin/env node
/**
 * Integration test: verifies the full extension pipeline on a real UE project.
 * 
 * Requires:
 *   - UE 5.x installed (auto-detected via EngineAssociation in .uproject)
 *   - clangd installed (on PATH or at extension/bin/clangd.exe)
 * 
 * Usage:
 *   node test/integration/pipeline.test.js [--project <path-to-.uproject>]
 * 
 * Exit 0 on success, 1 on failure.
 */

'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const TIMEOUT = 120_000;

async function runTests(projectFile) {
  const projectRoot = path.dirname(projectFile);
  const results = [];

  console.log('Integration test suite');
  console.log(`Project: ${projectFile}\n`);

  async function test(name, fn) {
    process.stdout.write(`  ${name}... `);
    const t0 = Date.now();
    try {
      await fn();
      const ms = Date.now() - t0;
      console.log(`PASS (${ms}ms)`);
      results.push({ name, status: 'pass', ms });
    } catch (err) {
      const ms = Date.now() - t0;
      console.log(`FAIL: ${err.message}`);
      results.push({ name, status: 'fail', ms, error: err.message });
    }
  }

  await test('uproject is valid JSON with EngineAssociation', async () => {
    const content = fs.readFileSync(projectFile, 'utf8');
    const uproject = JSON.parse(content);
    assert(uproject.EngineAssociation, 'EngineAssociation missing');
    assert(uproject.FileVersion >= 3, 'FileVersion too old');
  });

  await test('UBT binary exists at expected path', async () => {
    const engineRoot = process.env.UE_ENGINE_ROOT;
    if (!engineRoot) { console.log('(skipped — set UE_ENGINE_ROOT)'); return; }
    const ubtPath = path.join(engineRoot, 'Engine', 'Binaries', 'DotNET', 'UnrealBuildTool', 'UnrealBuildTool.exe');
    assert(fs.existsSync(ubtPath), `UBT not found at: ${ubtPath}`);
  });

  await test('compile_commands.json generation via UBT', async () => {
    const engineRoot = process.env.UE_ENGINE_ROOT;
    if (!engineRoot) { console.log('(skipped — set UE_ENGINE_ROOT)'); return; }
    const ubtPath = path.join(engineRoot, 'Engine', 'Binaries', 'DotNET', 'UnrealBuildTool', 'UnrealBuildTool.exe');
    const projectName = path.basename(projectFile, '.uproject');
    const result = spawnSync(ubtPath, [
      '-mode=GenerateClangDatabase',
      `${projectName}Editor`, 'Win64', 'Development',
      `-Project=${projectFile}`,
      `-OutputDir=${projectRoot}`,
    ], { timeout: TIMEOUT, encoding: 'utf8' });
    assert(result.status === 0, `UBT exited ${result.status}: ${result.stderr}`);
    const ccPath = path.join(projectRoot, 'compile_commands.json');
    assert(fs.existsSync(ccPath), 'compile_commands.json not created');
    const cc = JSON.parse(fs.readFileSync(ccPath, 'utf8'));
    assert(Array.isArray(cc) && cc.length > 0, 'compile_commands.json is empty');
    console.log(` (${cc.length} entries)`);
  });

  await test('clangd responds to LSP initialize', async () => {
    const clangdPath = process.env.CLANGD_PATH
      || path.join(__dirname, '..', '..', 'extension', 'bin', 'clangd.exe');
    if (!fs.existsSync(clangdPath)) { console.log('(skipped — set CLANGD_PATH or place clangd.exe at extension/bin/)'); return; }
    // Minimal round-trip: send initialize, expect result within 10s
    const proc = require('child_process').spawn(clangdPath, ['--log=error'], {
      cwd: projectRoot, stdio: ['pipe', 'pipe', 'pipe'],
    });
    const msg = JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'initialize',
      params: { processId: process.pid, rootUri: null, capabilities: {} },
    });
    const frame = `Content-Length: ${Buffer.byteLength(msg)}\r\n\r\n${msg}`;
    proc.stdin.write(frame);
    await new Promise((resolve, reject) => {
      let buf = '';
      const timeout = setTimeout(() => { proc.kill(); reject(new Error('Timeout')); }, 10_000);
      proc.stdout.on('data', d => {
        buf += d.toString();
        if (buf.includes('"id":1')) { clearTimeout(timeout); proc.kill(); resolve(); }
      });
    });
  });

  const failed = results.filter(r => r.status === 'fail');
  console.log(`\nResults: ${results.length - failed.length}/${results.length} passed`);
  if (failed.length > 0) {
    console.error('\nFailed:');
    for (const f of failed) console.error(`  - ${f.name}: ${f.error}`);
    process.exit(1);
  }
}

const projectArg = process.argv.find((a, i) => process.argv[i-1] === '--project');
const fixture = path.join(__dirname, '..', '..', 'bench', 'fixtures', 'ShooterGame.uproject');
runTests(projectArg || fixture).catch(err => { console.error(err); process.exit(1); });
