import * as vscode from 'vscode';
import {
  LanguageClient,
  LanguageClientOptions,
  ServerOptions,
  TransportKind,
  CloseAction,
  ErrorAction,
  RevealOutputChannelOn,
} from 'vscode-languageclient/node';
import { StatusBar } from './status/statusBar';
import { ExtensionConfig } from './config/extensionConfig';
import { Logger } from './utils/logger';
import * as fs from 'fs';
import * as fsPromises from 'fs/promises';
import * as path from 'path';

export interface IndexStatus {
  /** Total size on disk of the clangd index cache, in KB. */
  sizeKB: number;
  /** Number of shard files in the index cache. */
  shardCount: number;
  /** Absolute path to the index directory. */
  path: string;
}

export class UnrealLspClient {
  private client: LanguageClient | undefined;
  private restartCount = 0;
  private stableTimer: ReturnType<typeof setTimeout> | undefined;
  private static readonly MAX_RESTARTS = 5;
  /** After this many ms of uptime without crash, reset the restart budget. */
  private static readonly STABLE_AFTER_MS = 60_000;

  constructor(
    private readonly clangdPath: string,
    private readonly workspaceRoot: string,
    private readonly config: ExtensionConfig,
    private readonly statusBar: StatusBar,
    private readonly log: Logger
  ) {}

  async start(context: vscode.ExtensionContext): Promise<void> {
    if (!fs.existsSync(this.clangdPath)) {
      const msg = `clangd binary not found at: ${this.clangdPath}`;
      this.log.error(msg);
      this.statusBar.setStatus('error', `Unreal C++: clangd not found`);
      void vscode.window.showErrorMessage(
        `Unreal C++ IntelliSense: ${msg}. Install clangd or set unrealCpp.clangdPath.`
      );
      return;
    }

    this.client = this.createClient();
    context.subscriptions.push(this.client);
    await this.client.start();
    this.log.info('clangd language client started');
    this.statusBar.setStatus('ready', 'Unreal C++');
    this.armStabilityTimer();
  }

  async stop(): Promise<void> {
    if (this.client) {
      await this.client.stop();
      this.client = undefined;
    }
  }

  async restart(): Promise<void> {
    this.log.info('Restarting language client');
    this.clearStabilityTimer();
    await this.stop();
    this.restartCount++;
    this.client = this.createClient();
    await this.client.start();
    this.armStabilityTimer();
  }

  /**
   * Delete clangd's on-disk background index. Stock clangd will re-index from
   * scratch on the next session.
   */
  async clearIndex(): Promise<void> {
    const indexDir = this.config.clangdIndexPath;
    try {
      await fsPromises.rm(indexDir, { recursive: true, force: true });
      this.log.info(`Cleared clangd index at ${indexDir}`);
    } catch (err) {
      this.log.warn(`Failed to clear index at ${indexDir}: ${String(err)}`);
      throw err;
    }
  }

  /**
   * Best-effort index status — stock clangd has no LSP request for this, so we
   * report disk usage of the index directory instead.
   */
  async requestIndexStatus(): Promise<IndexStatus | undefined> {
    const indexDir = this.config.clangdIndexPath;
    try {
      const { sizeKB, shardCount } = await measureDir(indexDir);
      return { sizeKB, shardCount, path: indexDir };
    } catch {
      return undefined;
    }
  }

  isRunning(): boolean {
    return this.client !== undefined;
  }

  private armStabilityTimer(): void {
    this.clearStabilityTimer();
    this.stableTimer = setTimeout(() => {
      if (this.restartCount > 0) {
        this.log.info(`Server has been stable for ${UnrealLspClient.STABLE_AFTER_MS / 1000}s — resetting restart budget`);
        this.restartCount = 0;
      }
    }, UnrealLspClient.STABLE_AFTER_MS);
  }

  private clearStabilityTimer(): void {
    if (this.stableTimer !== undefined) {
      clearTimeout(this.stableTimer);
      this.stableTimer = undefined;
    }
  }

  private createClient(): LanguageClient {
    const args = this.buildClangdArgs();
    this.log.info(`Spawning: ${this.clangdPath} ${args.join(' ')}`);

    const serverOptions: ServerOptions = {
      command: this.clangdPath,
      args,
      transport: TransportKind.stdio,
      options: {
        cwd: this.workspaceRoot,
      },
    };

    const clientOptions: LanguageClientOptions = {
      documentSelector: [
        { scheme: 'file', language: 'cpp' },
        { scheme: 'file', language: 'c' },
        { scheme: 'file', language: 'objective-cpp' },
      ],
      synchronize: {
        fileEvents: vscode.workspace.createFileSystemWatcher('**/{*.h,*.cpp,*.cc,*.c,*.hpp}'),
      },
      workspaceFolder: vscode.workspace.workspaceFolders?.[0],
      revealOutputChannelOn: RevealOutputChannelOn.Error,
      outputChannelName: 'clangd',
      traceOutputChannel: vscode.window.createOutputChannel('clangd LSP Trace'),
      errorHandler: {
        error: (_error, _message, count) => {
          if (count !== undefined && count <= 3) {
            return { action: ErrorAction.Continue };
          }
          this.statusBar.setStatus('error', 'Unreal C++: Server error');
          return { action: ErrorAction.Shutdown };
        },
        closed: () => {
          this.clearStabilityTimer();
          if (this.restartCount < UnrealLspClient.MAX_RESTARTS) {
            this.log.warn(`clangd exited unexpectedly (restart ${this.restartCount + 1}/${UnrealLspClient.MAX_RESTARTS})`);
            this.statusBar.setStatus('loading', 'Unreal C++: Restarting…');
            setTimeout(() => void this.restart(), 2000);
            return { action: CloseAction.DoNotRestart };
          }
          this.statusBar.setStatus('error', 'Unreal C++: Server crashed');
          void vscode.window.showErrorMessage(
            'clangd has crashed too many times. Please check Output > clangd for details.'
          );
          return { action: CloseAction.DoNotRestart };
        },
      },
      initializationOptions: {
        compilationDatabasePath: this.workspaceRoot,
        fallbackFlags: ['-std=c++17'],
        clangdFileStatus: true,
      },
    };

    const client = new LanguageClient(
      'unrealCppLanguageServer',
      'Unreal C++ Language Server',
      serverOptions,
      clientOptions
    );

    // clangd ships `textDocument/clangd.fileStatus` when --background-index is on.
    client.onNotification('textDocument/clangd.fileStatus', (params: { uri: string; state: string }) => {
      const filename = path.basename(vscode.Uri.parse(params.uri).fsPath);
      if (params.state === 'idle') {
        this.statusBar.setStatus('ready', 'Unreal C++');
      } else if (params.state === 'queued' || params.state === 'processing') {
        this.statusBar.setStatus('indexing', `Unreal C++: Indexing ${filename}`);
      }
    });

    return client;
  }

  private buildClangdArgs(): string[] {
    const args: string[] = [...this.config.clangdArguments];

    // Honour traceServer setting if the user hasn't already pinned --log themselves.
    const hasLog = args.some(a => a.startsWith('--log'));
    if (!hasLog && this.config.traceServer !== 'off') {
      args.push(`--log=${this.config.traceServer === 'verbose' ? 'verbose' : 'info'}`);
    }

    return args;
  }
}

/** Recursively measure a directory's total size and file count. Returns zeros if absent. */
async function measureDir(dir: string): Promise<{ sizeKB: number; shardCount: number }> {
  let totalBytes = 0;
  let shardCount = 0;
  async function walk(d: string): Promise<void> {
    let entries;
    try {
      entries = await fsPromises.readdir(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        try {
          const st = await fsPromises.stat(full);
          totalBytes += st.size;
          shardCount++;
        } catch {
          // ignore
        }
      }
    }
  }
  await walk(dir);
  return { sizeKB: Math.round(totalBytes / 1024), shardCount };
}
