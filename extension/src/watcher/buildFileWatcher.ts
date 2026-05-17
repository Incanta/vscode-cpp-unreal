import * as vscode from 'vscode';
import * as path from 'path';
import { Logger } from '../utils/logger';

type ChangeCallback = (changedFile: string) => Promise<void>;

// UE build file patterns that, when changed, require compile_commands.json refresh
const WATCHED_PATTERNS = [
  '**/*.Build.cs',
  '**/*.Target.cs',
  '**/*.uproject',
  '**/*.uplugin',
];

// Debounce: don't trigger on every keystroke in a .Build.cs
const DEBOUNCE_MS = 2000;

export class BuildFileWatcher {
  private readonly watchers: vscode.FileSystemWatcher[] = [];
  private debounceTimer: NodeJS.Timeout | undefined;

  constructor(
    private readonly workspaceRoot: string,
    private readonly log: Logger,
    private readonly onChange: ChangeCallback
  ) {}

  start(): void {
    for (const pattern of WATCHED_PATTERNS) {
      const watcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(this.workspaceRoot, pattern)
      );

      watcher.onDidChange(uri => this.handleChange(uri.fsPath));
      watcher.onDidCreate(uri => this.handleChange(uri.fsPath));
      watcher.onDidDelete(uri => this.handleChange(uri.fsPath));

      this.watchers.push(watcher);
    }

    this.log.info(`Build file watcher started for ${this.workspaceRoot}`);
  }

  dispose(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    for (const w of this.watchers) {
      w.dispose();
    }
    this.watchers.length = 0;
    this.log.info('Build file watcher disposed');
  }

  private handleChange(filePath: string): void {
    const relPath = path.relative(this.workspaceRoot, filePath);
    this.log.debug(`Build file changed: ${relPath}`);

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    this.debounceTimer = setTimeout(() => {
      this.onChange(filePath).catch(err => {
        this.log.error(`Error handling build file change: ${err}`);
      });
    }, DEBOUNCE_MS);
  }
}
