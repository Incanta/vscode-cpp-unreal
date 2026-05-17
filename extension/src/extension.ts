import * as vscode from 'vscode';
import { UnrealLspClient } from './lspClient';
import { BuildFileWatcher } from './watcher/buildFileWatcher';
import { StatusBar } from './status/statusBar';
import { UBTRunner } from './ubt/ubtRunner';
import { CompileCommandsProvider } from './ubt/compileCommandsProvider';
import { ExtensionConfig } from './config/extensionConfig';
import { Logger } from './utils/logger';
import { findUProjectFile, findUEInstallation } from './utils/ueInstall';
import { findClangd, clangdInstallHint } from './utils/clangdFinder';
import * as path from 'path';
import * as fs from 'fs';

let lspClient: UnrealLspClient | undefined;
let buildWatcher: BuildFileWatcher | undefined;
let statusBar: StatusBar | undefined;
let ubtRunner: UBTRunner | undefined;
let compileCommandsProvider: CompileCommandsProvider | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const log = Logger.forChannel('Unreal C++');
  log.info('Activating vscode-cpp-unreal');

  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!workspaceRoot) {
    log.warn('No workspace folder open — extension inactive');
    return;
  }

  // Mark context key so menus/palette show our commands
  await vscode.commands.executeCommand('setContext', 'unrealCpp.active', true);

  const uprojectFile = await findUProjectFile(workspaceRoot);
  if (!uprojectFile) {
    log.warn('No .uproject file found in workspace root — extension inactive');
    await vscode.commands.executeCommand('setContext', 'unrealCpp.active', false);
    return;
  }

  log.info(`Found .uproject: ${uprojectFile}`);

  const config = new ExtensionConfig(workspaceRoot, uprojectFile, context);
  statusBar = new StatusBar(context, config);
  statusBar.setStatus('loading', 'Unreal C++: Initializing…');

  const ueInstall = await resolveEngineInstall(config, uprojectFile, log);
  if (!ueInstall) {
    statusBar.setStatus('error', 'Unreal C++: Engine not found');
    void vscode.window.showErrorMessage(
      'Unreal C++ IntelliSense: Could not locate Unreal Engine installation. ' +
      'Set `unrealCpp.enginePath` in settings.'
    );
    return;
  }

  log.info(`UE installation: ${ueInstall}`);

  ubtRunner = new UBTRunner(ueInstall, workspaceRoot, uprojectFile, config, log);
  compileCommandsProvider = new CompileCommandsProvider(ubtRunner, workspaceRoot, log, config.buildTarget, config.buildConfiguration);

  statusBar.setStatus('loading', 'Unreal C++: Generating compile commands…');

  try {
    await compileCommandsProvider.ensureCurrent();
  } catch (err) {
    log.error(`Failed to generate compile_commands.json: ${String(err)}`);
    statusBar.setStatus('error', 'Unreal C++: Compile commands failed');
    void vscode.window.showWarningMessage(
      `Unreal C++: Failed to generate compile_commands.json. ` +
      `IntelliSense may be incomplete. See Output > Unreal C++ for details.`
    );
    // Continue — clangd can still start with a stale or missing compile_commands.json
  }

  // Locate clangd
  const clangdPath = await findClangd(config.clangdPath, log);
  if (!clangdPath) {
    statusBar.setStatus('error', 'Unreal C++: clangd not found');
    void vscode.window.showErrorMessage(`Unreal C++ IntelliSense: ${clangdInstallHint()}`);
    return;
  }

  // Deploy default .clangd template to the workspace root if the user doesn't
  // already have one — this silences common clang-on-Windows noise for UE files.
  await deployDefaultClangdConfig(workspaceRoot, context, log);

  lspClient = new UnrealLspClient(clangdPath, workspaceRoot, config, statusBar, log);
  await lspClient.start(context);

  // Watch build files for changes
  buildWatcher = new BuildFileWatcher(workspaceRoot, log, async (changedFile) => {
    if (!config.autoRegenerateCompileCommands) {return;}
    log.info(`Build file changed: ${changedFile} — regenerating compile commands`);
    statusBar?.setStatus('loading', 'Unreal C++: Regenerating compile commands…');
    try {
      await compileCommandsProvider!.regenerate();
      statusBar?.setStatus('ready', 'Unreal C++');
    } catch (err) {
      log.error(`Regeneration failed: ${String(err)}`);
      statusBar?.setStatus('error', 'Unreal C++: Regen failed');
    }
  });
  buildWatcher.start();

  registerCommands(context, config, log);

  log.info('vscode-cpp-unreal activated successfully');
}

export async function deactivate(): Promise<void> {
  await lspClient?.stop();
  buildWatcher?.dispose();
  statusBar?.dispose();
}

// ─── Helpers ────────────────────────────────────────────────────────────────

async function resolveEngineInstall(
  config: ExtensionConfig,
  uprojectFile: string,
  log: Logger
): Promise<string | undefined> {
  if (config.enginePath) {
    return config.enginePath;
  }
  const detected = await findUEInstallation(uprojectFile, log);
  if (detected) {
    log.info(`Auto-detected UE installation: ${detected}`);
  }
  return detected;
}

async function deployDefaultClangdConfig(
  workspaceRoot: string,
  context: vscode.ExtensionContext,
  log: Logger
): Promise<void> {
  const dest = path.join(workspaceRoot, '.clangd');
  if (fs.existsSync(dest)) {return;} // Respect existing user config

  const template = path.join(context.extensionPath, 'resources', 'default.clangd');
  if (!fs.existsSync(template)) {
    log.warn('default.clangd template not found in extension resources');
    return;
  }

  try {
    fs.copyFileSync(template, dest);
    log.info(`Deployed default .clangd config to ${dest}`);
    const action = await vscode.window.showInformationMessage(
      'Unreal C++: A .clangd configuration file was added to your workspace with recommended UE settings.',
      'Open File'
    );
    if (action === 'Open File') {
      const doc = await vscode.workspace.openTextDocument(dest);
      await vscode.window.showTextDocument(doc);
    }
  } catch (err) {
    log.warn(`Could not deploy .clangd template: ${String(err)}`);
  }
}

function registerCommands(
  context: vscode.ExtensionContext,
  config: ExtensionConfig,
  log: Logger
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('unrealCpp.restartLanguageServer', async () => {
      log.info('Restarting language server (user command)');
      statusBar?.setStatus('loading', 'Unreal C++: Restarting…');
      await lspClient?.restart();
      statusBar?.setStatus('ready', 'Unreal C++');
    }),

    vscode.commands.registerCommand('unrealCpp.regenerateCompileCommands', async () => {
      log.info('Regenerating compile commands (user command)');
      statusBar?.setStatus('loading', 'Unreal C++: Regenerating…');
      try {
        await compileCommandsProvider?.regenerate();
        statusBar?.setStatus('ready', 'Unreal C++');
        void vscode.window.showInformationMessage('Unreal C++: compile_commands.json regenerated.');
      } catch (err) {
        statusBar?.setStatus('error', 'Unreal C++: Regen failed');
        void vscode.window.showErrorMessage(`Unreal C++: Regeneration failed: ${String(err)}`);
      }
    }),

    vscode.commands.registerCommand('unrealCpp.clearIndex', async () => {
      const confirm = await vscode.window.showWarningMessage(
        'This will delete clangd\'s background index. Re-indexing will take several minutes.',
        'Clear Index', 'Cancel'
      );
      if (confirm !== 'Clear Index') {return;}
      log.info('Clearing clangd index (user command)');
      try {
        await lspClient?.clearIndex();
        await lspClient?.restart();
        void vscode.window.showInformationMessage('Unreal C++: Index cleared. Re-indexing will begin shortly.');
      } catch (err) {
        void vscode.window.showErrorMessage(`Unreal C++: Failed to clear index: ${String(err)}`);
      }
    }),

    vscode.commands.registerCommand('unrealCpp.showIndexStatus', async () => {
      const status = await lspClient?.requestIndexStatus();
      if (status) {
        void vscode.window.showInformationMessage(
          `Index: ${status.shardCount} shards, ${status.sizeKB} KB at ${status.path}`
        );
      } else {
        void vscode.window.showInformationMessage('Index status unavailable — clangd may not have started indexing yet.');
      }
    }),

    vscode.commands.registerCommand('unrealCpp.runUHT', async () => {
      log.info('Running UHT (user command)');
      statusBar?.setStatus('loading', 'Unreal C++: Running UHT…');
      try {
        await ubtRunner?.runUHT();
        statusBar?.setStatus('ready', 'Unreal C++');
        void vscode.window.showInformationMessage('Unreal C++: UHT completed.');
      } catch (err) {
        statusBar?.setStatus('error', 'Unreal C++: UHT failed');
        void vscode.window.showErrorMessage(`Unreal C++: UHT failed: ${String(err)}`);
      }
    }),

    vscode.commands.registerCommand('unrealCpp.switchTarget', async () => {
      const targets = ['Editor', 'Game', 'Server'];
      const configs = ['Development', 'Debug', 'DebugGame', 'Shipping'];
      const targetPick = await vscode.window.showQuickPick(
        targets.map(t => ({ label: t, picked: t === config.buildTarget })),
        { title: 'Select build target type' }
      );
      if (!targetPick) {return;}
      const configPick = await vscode.window.showQuickPick(
        configs.map(c => ({ label: c, picked: c === config.buildConfiguration })),
        { title: 'Select build configuration' }
      );
      if (!configPick) {return;}

      await vscode.workspace.getConfiguration('unrealCpp').update('buildTarget', targetPick.label, vscode.ConfigurationTarget.Workspace);
      await vscode.workspace.getConfiguration('unrealCpp').update('buildConfiguration', configPick.label, vscode.ConfigurationTarget.Workspace);

      log.info(`Switched target: ${targetPick.label} ${configPick.label}`);
      void vscode.window.showInformationMessage(
        `Unreal C++: Target switched to ${targetPick.label} ${configPick.label}. Regenerating compile commands…`
      );
      await compileCommandsProvider?.regenerate();
      await lspClient?.restart();
    })
  );
}
