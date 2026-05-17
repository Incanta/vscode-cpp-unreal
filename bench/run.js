#!/usr/bin/env node
/**
 * Latency benchmark runner for clangd against an Unreal Engine project.
 *
 * Usage:
 *   node bench/run.js [options]
 *
 * Options:
 *   --scenario <name>        Run specific scenario(s). Can repeat. Default: all
 *   --project <path>         Path to .uproject. Required.
 *   --engine-root <path>     Path to UE engine root. Auto-detected if omitted.
 *   --clangd-binary <path>   Path to the clangd executable.
 *   --output <file>          Write results JSON to file.
 *   --iterations <n>         Iterations per scenario (default: 3).
 *   --warmup <n>             Warmup iterations (default: 1).
 */

'use strict';

const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

// ─── CLI Parsing ─────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const args = { scenarios: [], iterations: 3, warmup: 1 };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--scenario')        args.scenarios.push(argv[++i]);
    else if (a === '--project')    args.project = argv[++i];
    else if (a === '--engine-root') args.engineRoot = argv[++i];
    else if (a === '--clangd-binary') args.clangdBinary = argv[++i];
    else if (a === '--output')     args.output = argv[++i];
    else if (a === '--iterations') args.iterations = parseInt(argv[++i], 10);
    else if (a === '--warmup')     args.warmup = parseInt(argv[++i], 10);
  }
  if (!args.scenarios.length) {
    args.scenarios = ['cold-open', 'warm-open', 'goto-def', 'find-refs', 'completion', 'memory'];
  }
  return args;
}

// ─── LSP Client (minimal, for benchmarking) ─────────────────────────────────

class BenchLspClient {
  constructor(binaryPath, projectRoot, engineRoot) {
    this.binaryPath = binaryPath;
    this.projectRoot = projectRoot;
    this.engineRoot = engineRoot;
    this.proc = null;
    this.msgId = 1;
    this.pending = new Map();
    this.buffer = '';
  }

  async start() {
    return new Promise((resolve, reject) => {
      this.proc = spawn(this.binaryPath, ['--background-index', '--log=error'], {
        cwd: this.projectRoot,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      this.proc.stdout.on('data', data => this.handleData(data.toString()));
      this.proc.stderr.on('data', () => {});
      this.proc.on('error', reject);
      this.proc.on('close', code => {
        if (code !== 0) this.rejectAllPending(new Error(`clangd exited with ${code}`));
      });

      // Send initialize and wait for response
      this.request('initialize', {
        processId: process.pid,
        rootUri: `file:///${this.projectRoot.replace(/\\/g, '/')}`,
        capabilities: {
          textDocument: {
            definition: {},
            references: {},
            completion: { completionItem: { snippetSupport: false } },
          },
        },
        initializationOptions: { compilationDatabasePath: this.projectRoot },
      }).then(() => {
        this.notify('initialized', {});
        resolve();
      }).catch(reject);
    });
  }

  async stop() {
    if (this.proc) {
      await this.request('shutdown', {});
      this.notify('exit', {});
      this.proc.kill();
      this.proc = null;
    }
  }

  async waitForIndexIdle(timeoutMs = 300_000) {
    // NOTE: This is a placeholder that waits a fixed 5 seconds instead of
    // monitoring real clangd index signals. For accurate cold/warm-open timings,
    // replace this with a listener on `$/progress` (WorkDone notifications) and
    // `textDocument/clangd.fileStatus` that resolves when all files report "idle".
    // The current 5s value will produce wildly inaccurate numbers on real UE projects.
    return new Promise((resolve) => {
      const timeout = setTimeout(resolve, timeoutMs);
      setTimeout(() => {
        clearTimeout(timeout);
        resolve();
      }, 5000);
    });
  }

  async openFile(filePath) {
    const content = fs.readFileSync(filePath, 'utf8');
    this.notify('textDocument/didOpen', {
      textDocument: {
        uri: `file:///${filePath.replace(/\\/g, '/')}`,
        languageId: 'cpp',
        version: 1,
        text: content,
      },
    });
  }

  async gotoDefinition(filePath, line, character) {
    return this.request('textDocument/definition', {
      textDocument: { uri: `file:///${filePath.replace(/\\/g, '/')}` },
      position: { line, character },
    });
  }

  async findReferences(filePath, line, character) {
    return this.request('textDocument/references', {
      textDocument: { uri: `file:///${filePath.replace(/\\/g, '/')}` },
      position: { line, character },
      context: { includeDeclaration: true },
    });
  }

  async completion(filePath, line, character) {
    return this.request('textDocument/completion', {
      textDocument: { uri: `file:///${filePath.replace(/\\/g, '/')}` },
      position: { line, character },
    });
  }

  request(method, params) {
    const id = this.msgId++;
    const msg = JSON.stringify({ jsonrpc: '2.0', id, method, params });
    const header = `Content-Length: ${Buffer.byteLength(msg, 'utf8')}\r\n\r\n`;
    this.proc.stdin.write(header + msg);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`Request timeout: ${method}`));
        }
      }, 60_000);
    });
  }

  notify(method, params) {
    const msg = JSON.stringify({ jsonrpc: '2.0', method, params });
    const header = `Content-Length: ${Buffer.byteLength(msg, 'utf8')}\r\n\r\n`;
    this.proc.stdin.write(header + msg);
  }

  handleData(data) {
    this.buffer += data;
    while (true) {
      const headerEnd = this.buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) break;
      const header = this.buffer.slice(0, headerEnd);
      const lenMatch = /Content-Length:\s*(\d+)/i.exec(header);
      if (!lenMatch) { this.buffer = this.buffer.slice(headerEnd + 4); continue; }
      const len = parseInt(lenMatch[1], 10);
      const msgStart = headerEnd + 4;
      if (this.buffer.length < msgStart + len) break;
      const msgStr = this.buffer.slice(msgStart, msgStart + len);
      this.buffer = this.buffer.slice(msgStart + len);
      let msg;
      try { msg = JSON.parse(msgStr); } catch { continue; }
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    }
  }

  rejectAllPending(err) {
    for (const { reject } of this.pending.values()) reject(err);
    this.pending.clear();
  }
}

// ─── Scenario Definitions ────────────────────────────────────────────────────

class ScenarioRunner {
  constructor(args) {
    this.args = args;
    this.indexDir = path.join(args.project ? path.dirname(args.project) : '.', '.cache', 'clangd');
  }

  async run(scenario) {
    console.log(`\n▶ Scenario: ${scenario}`);
    const times = [];

    const totalIter = this.args.warmup + this.args.iterations;
    for (let i = 0; i < totalIter; i++) {
      const isWarmup = i < this.args.warmup;
      const t = await this.runScenario(scenario, isWarmup);
      if (!isWarmup) {
        times.push(t);
        console.log(`  iter ${i - this.args.warmup + 1}: ${t.toFixed(1)}ms`);
      }
    }

    const result = {
      scenario,
      iterations: times.length,
      p50: percentile(times, 50),
      p95: percentile(times, 95),
      min: Math.min(...times),
      max: Math.max(...times),
      mean: times.reduce((a, b) => a + b, 0) / times.length,
    };

    console.log(`  p50=${result.p50.toFixed(1)}ms  p95=${result.p95.toFixed(1)}ms`);
    return result;
  }

  async runScenario(scenario, isWarmup) {
    const args = this.args;
    const clangdBinary = args.clangdBinary || process.env.CLANGD_BINARY || 'clangd';
    const projectRoot = args.project ? path.dirname(args.project) : process.cwd();

    switch (scenario) {
      case 'cold-open': {
        // Clear index, start server, wait until background indexing finishes
        if (!isWarmup) this.clearIndex();
        const client = new BenchLspClient(clangdBinary, projectRoot, args.engineRoot);
        const t0 = performance.now();
        await client.start();
        await client.waitForIndexIdle();
        const t1 = performance.now();
        await client.stop();
        return t1 - t0;
      }

      case 'warm-open': {
        // Index should already be warm (from a previous cold-open or earlier iteration)
        const client = new BenchLspClient(clangdBinary, projectRoot, args.engineRoot);
        const t0 = performance.now();
        await client.start();
        await client.waitForIndexIdle();
        const t1 = performance.now();
        await client.stop();
        return t1 - t0;
      }

      case 'goto-def': {
        const client = new BenchLspClient(clangdBinary, projectRoot, args.engineRoot);
        await client.start();
        const testFile = await this.findTestFile(projectRoot, 'goto-def');
        await client.openFile(testFile.path);
        const t0 = performance.now();
        await client.gotoDefinition(testFile.path, testFile.line, testFile.character);
        const t1 = performance.now();
        await client.stop();
        return t1 - t0;
      }

      case 'find-refs': {
        const client = new BenchLspClient(clangdBinary, projectRoot, args.engineRoot);
        await client.start();
        const testFile = await this.findTestFile(projectRoot, 'find-refs');
        await client.openFile(testFile.path);
        const t0 = performance.now();
        await client.findReferences(testFile.path, testFile.line, testFile.character);
        const t1 = performance.now();
        await client.stop();
        return t1 - t0;
      }

      case 'completion': {
        const client = new BenchLspClient(clangdBinary, projectRoot, args.engineRoot);
        await client.start();
        const testFile = await this.findTestFile(projectRoot, 'completion');
        await client.openFile(testFile.path);
        const t0 = performance.now();
        await client.completion(testFile.path, testFile.line, testFile.character);
        const t1 = performance.now();
        await client.stop();
        return t1 - t0;
      }

      case 'memory': {
        const client = new BenchLspClient(clangdBinary, projectRoot, args.engineRoot);
        await client.start();
        await client.waitForIndexIdle();
        const rssKB = this.measureProcessMemoryKB(client.proc.pid);
        await client.stop();
        console.log(`  RSS: ${(rssKB / 1024).toFixed(1)} MB`);
        return rssKB;
      }

      default:
        throw new Error(`Unknown scenario: ${scenario}`);
    }
  }

  clearIndex() {
    try {
      fs.rmSync(this.indexDir, { recursive: true });
    } catch {
      // Ignore if doesn't exist
    }
  }

  async findTestFile(projectRoot, scenario) {
    // Load fixture file for the scenario from bench/fixtures/
    const fixtureFile = path.join(__dirname, 'fixtures', `${scenario}.json`);
    if (fs.existsSync(fixtureFile)) {
      const fixture = JSON.parse(fs.readFileSync(fixtureFile, 'utf8'));
      return {
        path: path.join(projectRoot, fixture.relPath),
        line: fixture.line,
        character: fixture.character,
      };
    }
    throw new Error(
      `No fixture found for scenario '${scenario}'. ` +
      `Create bench/fixtures/${scenario}.json with { relPath, line, character }.`
    );
  }

  measureProcessMemoryKB(pid) {
    try {
      if (process.platform === 'win32') {
        const out = execFileSync('powershell', [
          '-NoProfile', '-Command',
          `(Get-Process -Id ${pid}).WorkingSet64 / 1KB`
        ], { encoding: 'utf8' });
        return parseFloat(out.trim());
      }
    } catch {
      return 0;
    }
    return 0;
  }
}

// ─── Utilities ───────────────────────────────────────────────────────────────

function percentile(sorted, p) {
  const arr = [...sorted].sort((a, b) => a - b);
  const idx = Math.ceil((p / 100) * arr.length) - 1;
  return arr[Math.max(0, idx)];
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const args = parseArgs(process.argv);

  if (!args.project) {
    console.error('Error: --project <path-to-.uproject> is required');
    process.exit(1);
  }

  console.log('clangd benchmark runner');
  console.log(`Project: ${args.project}`);
  console.log(`Scenarios: ${args.scenarios.join(', ')}`);
  console.log(`Iterations: ${args.iterations} (+${args.warmup} warmup)`);

  const runner = new ScenarioRunner(args);
  const results = [];

  for (const scenario of args.scenarios) {
    try {
      const result = await runner.run(scenario);
      results.push(result);
    } catch (err) {
      console.error(`Error in scenario '${scenario}': ${err.message}`);
      results.push({ scenario, error: err.message });
    }
  }

  const output = {
    timestamp: new Date().toISOString(),
    project: args.project,
    scenarios: results,
  };

  if (args.output) {
    fs.mkdirSync(path.dirname(args.output), { recursive: true });
    fs.writeFileSync(args.output, JSON.stringify(output, null, 2));
    console.log(`\nResults written to: ${args.output}`);
  } else {
    console.log('\n─── Results ───');
    console.log(JSON.stringify(output, null, 2));
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
