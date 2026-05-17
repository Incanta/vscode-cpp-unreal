import * as fs from 'fs/promises';
import * as path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { Logger } from './logger';

const execFileAsync = promisify(execFile);

// Registry keys where Epic Games stores UE installation info
const UE_REGISTRY_KEYS = [
  'HKLM\\SOFTWARE\\EpicGames\\Unreal Engine',
  'HKCU\\SOFTWARE\\EpicGames\\Unreal Engine',
];

// Well-known install paths to probe when registry fails
const UE_COMMON_ROOTS = [
  'C:\\Program Files\\Epic Games',
  'D:\\Epic Games',
  'E:\\Epic Games',
];

export interface UProjectDescriptor {
  EngineAssociation?: string;
  [key: string]: unknown;
}

/**
 * Find the first *.uproject file in the workspace root (not recursive).
 * UE projects always have exactly one .uproject at the root.
 */
export async function findUProjectFile(workspaceRoot: string): Promise<string | undefined> {
  let entries: string[];
  try {
    const dirents = await fs.readdir(workspaceRoot, { withFileTypes: true });
    entries = dirents
      .filter(d => d.isFile() && d.name.endsWith('.uproject'))
      .map(d => d.name);
  } catch {
    return undefined;
  }

  if (entries.length === 0) {return undefined;}
  return path.join(workspaceRoot, entries[0]);
}

/**
 * Resolve the UE installation root for the given .uproject.
 * 
 * Strategy (in order):
 * 1. Read EngineAssociation from .uproject and look up installed engine via registry
 * 2. Look for installed engines under well-known paths
 * 3. Check if the workspace parent looks like an engine source build
 */
export async function findUEInstallation(
  uprojectFile: string,
  log: Logger
): Promise<string | undefined> {
  const descriptor = await readUProjectDescriptor(uprojectFile);
  const engineAssociation = descriptor?.EngineAssociation;

  if (engineAssociation) {
    log.info(`EngineAssociation from .uproject: ${engineAssociation}`);

    // Try registry (installed binary builds)
    const registryPath = await lookupEngineInRegistry(engineAssociation, log);
    if (registryPath) {return registryPath;}

    // Try source build association (GUID or direct path)
    const associationPath = await resolveSourceBuildAssociation(engineAssociation, log);
    if (associationPath) {return associationPath;}
  }

  // Check if workspace is inside an engine source tree BEFORE falling back to
  // unrelated common-root probing — source-build projects should bind to their
  // own engine, not to a random launcher install elsewhere on the machine.
  const sourceBuildPath = await detectSourceBuild(path.dirname(uprojectFile), log);
  if (sourceBuildPath) {return sourceBuildPath;}

  // Fall back to probing common paths for any version
  for (const root of UE_COMMON_ROOTS) {
    const found = await probeCommonRoot(root, engineAssociation, log);
    if (found) {return found;}
  }

  return undefined;
}

async function readUProjectDescriptor(uprojectFile: string): Promise<UProjectDescriptor | undefined> {
  try {
    const content = await fs.readFile(uprojectFile, 'utf8');
    return JSON.parse(content) as UProjectDescriptor;
  } catch {
    return undefined;
  }
}

async function lookupEngineInRegistry(
  association: string,
  log: Logger
): Promise<string | undefined> {
  // Only works on Windows
  if (process.platform !== 'win32') {return undefined;}

  for (const key of UE_REGISTRY_KEYS) {
    try {
      const { stdout } = await execFileAsync('reg', [
        'query', `${key}\\${association}`, '/v', 'InstalledDirectory', '/reg:64'
      ]);
      const match = /InstalledDirectory\s+REG_SZ\s+(.+)/.exec(stdout);
      if (match) {
        const p = match[1].trim();
        if (await pathExists(p)) {
          log.info(`Found engine via registry: ${p}`);
          return p;
        }
      }
    } catch {
      // Try next key
    }
  }
  return undefined;
}

async function resolveSourceBuildAssociation(
  association: string,
  log: Logger
): Promise<string | undefined> {
  // Source builds store a GUID-keyed path in LauncherInstalled.dat or a .uejson file
  // For simplicity, try the association as a direct path
  if (path.isAbsolute(association) && await pathExists(association)) {
    log.info(`EngineAssociation is a direct path: ${association}`);
    return association;
  }

  // GUID associations (e.g. "{A0E185A0-...}") are registered by UnrealVersionSelector
  // under HKCU\SOFTWARE\Epic Games\Unreal Engine\Builds\{GUID} = REG_SZ <path>
  const guidAssoc = /^\{[0-9A-Fa-f-]+\}$/.test(association);
  if (guidAssoc && process.platform === 'win32') {
    try {
      const key = `HKCU\\SOFTWARE\\Epic Games\\Unreal Engine\\Builds`;
      const { stdout } = await execFileAsync('reg', [
        'query', key, '/v', association, '/reg:64'
      ]);
      const match = /REG_SZ\s+(.+)/.exec(stdout);
      if (match) {
        const p = match[1].trim();
        if (await pathExists(p)) {
          log.info(`Found source-build engine via HKCU Builds: ${p}`);
          return p;
        }
      }
    } catch {
      // Key not present — fall through
    }
  }

  // Check LauncherInstalled.dat for launcher-installed builds
  const launcherDat = path.join(
    process.env['PROGRAMDATA'] ?? 'C:\\ProgramData',
    'Epic', 'UnrealEngineLauncher', 'LauncherInstalled.dat'
  );
  try {
    const content = await fs.readFile(launcherDat, 'utf8');
    const data = JSON.parse(content) as {
      InstallationList?: Array<{ InstallLocation: string; AppVersion: string; AppName: string }>;
    };
    for (const entry of data.InstallationList ?? []) {
      // AppName is "UE_5.3" etc; AppVersion is like "5.3.0-..."
      const version = entry.AppVersion?.split('-')[0] ?? '';
      if (
        entry.AppName === `UE_${association}` ||
        version === association ||
        version.startsWith(association + '.')
      ) {
        if (await pathExists(entry.InstallLocation)) {
          log.info(`Found engine in LauncherInstalled.dat: ${entry.InstallLocation}`);
          return entry.InstallLocation;
        }
      }
    }
  } catch {
    // File not present or malformed
  }

  return undefined;
}

async function probeCommonRoot(
  root: string,
  preferVersion: string | undefined,
  log: Logger
): Promise<string | undefined> {
  if (!await pathExists(root)) {return undefined;}

  let entries: string[];
  try {
    entries = await fs.readdir(root);
  } catch {
    return undefined;
  }

  // Filter to UE directories (e.g. "UE_5.3", "UE_5.4")
  const ueEntries = entries
    .filter(e => /^UE_\d+\.\d+/.test(e))
    .sort()
    .reverse(); // Prefer latest

  if (preferVersion) {
    // Try exact match first
    const exact = ueEntries.find(e => e.includes(preferVersion));
    if (exact) {
      const p = path.join(root, exact);
      if (await isValidUERoot(p)) {
        log.info(`Found preferred engine at: ${p}`);
        return p;
      }
    }
  }

  // Return latest valid installation
  for (const entry of ueEntries) {
    const p = path.join(root, entry);
    if (await isValidUERoot(p)) {
      log.info(`Found engine at: ${p}`);
      return p;
    }
  }

  return undefined;
}

async function detectSourceBuild(
  projectRoot: string,
  log: Logger
): Promise<string | undefined> {
  // Walk up at most 5 levels looking for GenerateProjectFiles.bat (engine root marker)
  let current = projectRoot;
  for (let i = 0; i < 5; i++) {
    const marker = path.join(current, 'GenerateProjectFiles.bat');
    if (await pathExists(marker)) {
      if (await isValidUERoot(current)) {
        log.info(`Detected source-build engine root: ${current}`);
        return current;
      }
    }
    const parent = path.dirname(current);
    if (parent === current) {break;}
    current = parent;
  }
  return undefined;
}

async function isValidUERoot(p: string): Promise<boolean> {
  const markers = [
    path.join(p, 'Engine', 'Source', 'Runtime', 'Core', 'Public', 'CoreMinimal.h'),
    path.join(p, 'Engine', 'Binaries'),
  ];
  for (const m of markers) {
    if (await pathExists(m)) {return true;}
  }
  return false;
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}
