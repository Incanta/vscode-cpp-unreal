import * as fs from 'fs/promises';
import * as path from 'path';
import * as crypto from 'crypto';
import { UBTRunner } from './ubtRunner';
import { Logger } from '../utils/logger';

interface CompileCommandsMetadata {
  generatedAt: number;
  buildTargetHash: string;
  buildTarget: string;
  buildConfiguration: string;
}

const METADATA_FILE = 'compile-commands-meta.json';

// Build artefacts whose change invalidates compile_commands.json.
const BUILD_FILE_SUFFIXES = ['.Build.cs', '.Target.cs', '.uproject', '.uplugin'];

export class CompileCommandsProvider {
  private readonly outputPath: string;
  private readonly metadataPath: string;

  constructor(
    private readonly ubt: UBTRunner,
    private readonly projectRoot: string,
    private readonly log: Logger,
    private readonly buildTarget: string = 'Editor',
    private readonly buildConfiguration: string = 'Development'
  ) {
    this.outputPath = path.join(projectRoot, 'compile_commands.json');
    this.metadataPath = path.join(projectRoot, '.cache', 'vscode-cpp-unreal', METADATA_FILE);
  }

  /**
   * Ensure compile_commands.json is current.
   * Generates it if missing or if build files have changed since last generation.
   */
  async ensureCurrent(): Promise<void> {
    const needsRegen = await this.needsRegeneration();
    if (needsRegen) {
      this.log.info('compile_commands.json is stale or missing — regenerating');
      await this.regenerate();
    } else {
      this.log.info('compile_commands.json is current');
    }
  }

  /** Force regeneration regardless of staleness. */
  async regenerate(): Promise<void> {
    await this.ubt.generateClangDatabase();
    await this.saveMetadata();
  }

  private async needsRegeneration(): Promise<boolean> {
    // If compile_commands.json doesn't exist, definitely regenerate
    if (!await pathExists(this.outputPath)) {
      return true;
    }

    // If no metadata, be conservative and regenerate
    const meta = await this.loadMetadata();
    if (!meta) {return true;}

    // Target/configuration change always requires regeneration
    if (meta.buildTarget !== this.buildTarget || meta.buildConfiguration !== this.buildConfiguration) {
      this.log.info(`Build target or configuration changed (${meta.buildTarget}/${meta.buildConfiguration} → ${this.buildTarget}/${this.buildConfiguration})`);
      return true;
    }

    // Compute current build target hash and compare
    const currentHash = await this.hashBuildFiles();
    return currentHash !== meta.buildTargetHash;
  }

  private async hashBuildFiles(): Promise<string> {
    const files = await collectFilesBySuffix(this.projectRoot, BUILD_FILE_SUFFIXES);

    files.sort();
    const hash = crypto.createHash('sha256');

    for (const f of files) {
      try {
        const stat = await fs.stat(f);
        hash.update(f);
        hash.update(String(stat.mtimeMs));
      } catch {
        // File deleted — treat as changed
        hash.update(f + ':DELETED');
      }
    }

    return hash.digest('hex');
  }

  private async loadMetadata(): Promise<CompileCommandsMetadata | null> {
    try {
      const content = await fs.readFile(this.metadataPath, 'utf8');
      return JSON.parse(content) as CompileCommandsMetadata;
    } catch {
      return null;
    }
  }

  private async saveMetadata(): Promise<void> {
    const meta: CompileCommandsMetadata = {
      generatedAt: Date.now(),
      buildTargetHash: await this.hashBuildFiles(),
      buildTarget: this.buildTarget,
      buildConfiguration: this.buildConfiguration,
    };
    await fs.mkdir(path.dirname(this.metadataPath), { recursive: true });
    await fs.writeFile(this.metadataPath, JSON.stringify(meta, null, 2), 'utf8');
  }
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function collectFilesBySuffix(root: string, suffixes: string[]): Promise<string[]> {
  const results: string[] = [];
  await walkDir(root, results, suffixes);
  return results;
}

async function walkDir(dir: string, results: string[], suffixes: string[]): Promise<void> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!entry.name.startsWith('.') && entry.name !== 'node_modules' && entry.name !== 'Binaries' && entry.name !== 'Intermediate') {
        await walkDir(full, results, suffixes);
      }
    } else if (entry.isFile() && suffixes.some(s => entry.name.endsWith(s))) {
      results.push(full);
    }
  }
}
