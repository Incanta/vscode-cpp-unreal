import * as fs from 'fs/promises';
import * as path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { Logger } from './logger';

const execFileAsync = promisify(execFile);

// Well-known install locations for clangd on Windows.
const WINDOWS_COMMON_PATHS = [
  'C:\\Program Files\\LLVM\\bin\\clangd.exe',
  'C:\\Program Files (x86)\\LLVM\\bin\\clangd.exe',
];

/**
 * Locate the clangd executable.
 *
 * Resolution order:
 *  1. User setting `unrealCpp.clangdPath` (if set).
 *  2. `clangd` on PATH.
 *  3. Common Windows install locations under Program Files / LocalAppData.
 *
 * Returns the absolute path, or `undefined` if clangd cannot be found.
 */
export async function findClangd(
  configuredPath: string,
  log: Logger
): Promise<string | undefined> {
  if (configuredPath) {
    if (await pathExists(configuredPath)) {
      log.info(`Using user-specified clangd: ${configuredPath}`);
      return configuredPath;
    }
    log.warn(`unrealCpp.clangdPath is set but the file does not exist: ${configuredPath}`);
  }

  const fromPath = await findOnPath();
  if (fromPath) {
    log.info(`Found clangd on PATH: ${fromPath}`);
    return fromPath;
  }

  if (process.platform === 'win32') {
    for (const candidate of expandWindowsCandidates()) {
      if (await pathExists(candidate)) {
        log.info(`Found clangd at common install location: ${candidate}`);
        return candidate;
      }
    }
  }

  return undefined;
}

/** Lookup string with install hints for the user when clangd is missing. */
export function clangdInstallHint(): string {
  if (process.platform === 'win32') {
    return (
      'clangd was not found. Install LLVM (which bundles clangd) via:\n' +
      '  winget install LLVM.LLVM\n' +
      'or download from https://github.com/llvm/llvm-project/releases. ' +
      'Alternatively, set `unrealCpp.clangdPath` to the clangd executable.'
    );
  }
  return (
    'clangd was not found on PATH. Install it via your package manager ' +
    '(e.g. `apt install clangd`, `brew install llvm`) or set ' +
    '`unrealCpp.clangdPath`.'
  );
}

async function findOnPath(): Promise<string | undefined> {
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  const exe = process.platform === 'win32' ? 'clangd.exe' : 'clangd';
  try {
    const { stdout } = await execFileAsync(cmd, [exe]);
    const first = stdout.split(/\r?\n/).map(s => s.trim()).find(Boolean);
    if (first && await pathExists(first)) {return first;}
  } catch {
    // Not on PATH.
  }
  return undefined;
}

function expandWindowsCandidates(): string[] {
  const candidates = [...WINDOWS_COMMON_PATHS];
  const localAppData = process.env['LOCALAPPDATA'];
  if (localAppData) {
    candidates.push(path.join(localAppData, 'Programs', 'LLVM', 'bin', 'clangd.exe'));
  }
  return candidates;
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}
