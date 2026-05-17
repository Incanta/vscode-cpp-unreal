import * as vscode from 'vscode';
import * as path from 'path';

// Central access point for all extension configuration.
export class ExtensionConfig {
  constructor(
    public readonly workspaceRoot: string,
    public readonly uprojectFile: string,
    private readonly context: vscode.ExtensionContext
  ) {}

  get enginePath(): string {
    return this.get<string>('enginePath', '');
  }

  get buildTarget(): string {
    return this.get<string>('buildTarget', 'Editor');
  }

  get buildConfiguration(): string {
    return this.get<string>('buildConfiguration', 'Development');
  }

  get clangdPath(): string {
    return this.get<string>('clangdPath', '');
  }

  get clangdArguments(): string[] {
    return this.get<string[]>('clangdArguments', []);
  }

  get autoRegenerateCompileCommands(): boolean {
    return this.get<boolean>('autoRegenerateCompileCommands', true);
  }

  get traceServer(): string {
    return this.get<string>('trace.server', 'off');
  }

  get showInStatusBar(): string {
    return this.get<string>('showInStatusBar', 'always');
  }

  // Derived: the project name from the uproject filename
  get projectName(): string {
    return path.basename(this.uprojectFile, '.uproject');
  }

  // Derived: the UBT target name (e.g. "MyGameEditor" for Editor target)
  get ubtTargetName(): string {
    const name = this.projectName;
    const target = this.buildTarget;
    if (target === 'Editor') {return `${name}Editor`;}
    if (target === 'Server') {return `${name}Server`;}
    return name;
  }

  // Derived: location of clangd's background index — used by the clearIndex command.
  // Stock clangd writes to <workspaceFolder>/.cache/clangd/index/ by default.
  get clangdIndexPath(): string {
    return path.join(this.workspaceRoot, '.cache', 'clangd');
  }

  private get<T>(key: string, defaultValue: T): T {
    return vscode.workspace.getConfiguration('unrealCpp').get<T>(key, defaultValue);
  }
}
