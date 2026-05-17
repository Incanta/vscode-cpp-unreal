import * as path from 'path';
import * as fs from 'fs/promises';
import { spawn } from 'child_process';
import { ExtensionConfig } from '../config/extensionConfig';
import { Logger } from '../utils/logger';

export class UBTRunner {
  private readonly ubtPath: string;

  constructor(
    private readonly engineRoot: string,
    private readonly projectRoot: string,
    private readonly uprojectFile: string,
    private readonly config: ExtensionConfig,
    private readonly log: Logger
  ) {
    this.ubtPath = path.join(
      engineRoot,
      'Engine', 'Binaries', 'DotNET', 'UnrealBuildTool', 'UnrealBuildTool.exe'
    );
  }

  /**
   * Generate compile_commands.json for the project using UBT's
   * -mode=GenerateClangDatabase mode.
   */
  async generateClangDatabase(): Promise<void> {
    const targetName = await this.resolveTargetName();
    const args = this.buildGenerateArgs(targetName);
    this.log.info(`UBT: ${this.ubtPath} ${args.join(' ')}`);
    await this.runProcess(this.ubtPath, args);
    this.log.info('UBT: compile_commands.json generated');
  }

  /**
   * Run UnrealHeaderTool to materialise .generated.h files.
   * This is equivalent to what UBT does before compilation.
   */
  async runUHT(): Promise<void> {
    const targetName = await this.resolveTargetName();
    const args = [
      targetName,
      'Win64',
      this.config.buildConfiguration,
      `-Project=${this.uprojectFile}`,
      '-SkipBuild',
      '-GenerateOnly',
      '-NoEngineChanges',
    ];
    this.log.info(`Running UHT via UBT: ${args.join(' ')}`);
    await this.runProcess(this.ubtPath, args);
    this.log.info('UHT: header generation complete');
  }

  /**
   * Resolve the UBT target name to use.
   *
   * Priority:
   * 1. Discover real *.Target.cs file matching the configured target type.
   * 2. Fall back to the config-derived name (e.g. "<ProjectName>Editor").
   */
  async resolveTargetName(): Promise<string> {
    const preferredSuffix = this.targetSuffix();
    const targets = await this.discoverTargets();

    if (targets.length === 0) {
      // No .Target.cs found — use derived name and hope for the best
      return this.config.ubtTargetName;
    }

    // Prefer a target whose name ends with the right suffix (Editor/Server/"")
    const match = targets.find(t => t.endsWith(preferredSuffix));
    if (match) {return match;}

    // Accept any target if preferred type not found
    this.log.warn(
      `No ${this.config.buildTarget} target found; using "${targets[0]}" instead. ` +
      `Set unrealCpp.buildTarget to one of: ${targets.join(', ')}`
    );
    return targets[0];
  }

  private targetSuffix(): string {
    switch (this.config.buildTarget) {
      case 'Editor': return 'Editor';
      case 'Server': return 'Server';
      default: return '';
    }
  }

  /** Read Source dir and extract target names from *.Target.cs files. */
  private async discoverTargets(): Promise<string[]> {
    const sourceDir = path.join(this.projectRoot, 'Source');
    const results: string[] = [];
    await walkForTargets(sourceDir, results);
    return results;
  }

  private buildGenerateArgs(targetName: string): string[] {
    return [
      '-mode=GenerateClangDatabase',
      targetName,
      'Win64',
      this.config.buildConfiguration,
      `-Project=${this.uprojectFile}`,
      `-OutputDir=${this.projectRoot}`,
    ];
  }

  private runProcess(exe: string, args: string[]): Promise<void> {
    return new Promise((resolve, reject) => {
      let stderr = '';
      const proc = spawn(exe, args, {
        cwd: this.projectRoot,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      proc.stdout.on('data', (data: Buffer) => {
        this.log.debug(`UBT stdout: ${data.toString().trim()}`);
      });

      proc.stderr.on('data', (data: Buffer) => {
        const text = data.toString().trim();
        stderr += text + '\n';
        this.log.debug(`UBT stderr: ${text}`);
      });

      proc.on('close', (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(`UBT exited with code ${code}:\n${stderr}`));
        }
      });

      proc.on('error', (err) => {
        reject(new Error(`Failed to spawn UBT (${exe}): ${err.message}`));
      });
    });
  }
}

async function walkForTargets(dir: string, results: string[]): Promise<void> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkForTargets(full, results);
    } else if (entry.isFile() && entry.name.endsWith('.Target.cs')) {
      // Filename is "<TargetName>.Target.cs"
      results.push(entry.name.slice(0, -'.Target.cs'.length));
    }
  }
}
