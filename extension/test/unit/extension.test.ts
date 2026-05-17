import * as assert from 'assert';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';

// Mock vscode before importing extension modules
jest.mock('vscode', () => ({
  workspace: {
    getConfiguration: jest.fn(() => ({
      get: jest.fn((key: string, def: unknown) => def),
    })),
    workspaceFolders: undefined,
    createFileSystemWatcher: jest.fn(() => ({
      onDidChange: jest.fn(),
      onDidCreate: jest.fn(),
      onDidDelete: jest.fn(),
      dispose: jest.fn(),
    })),
  },
  window: {
    createOutputChannel: jest.fn(() => ({
      appendLine: jest.fn(),
      show: jest.fn(),
      dispose: jest.fn(),
    })),
    createStatusBarItem: jest.fn(() => ({
      show: jest.fn(),
      hide: jest.fn(),
      dispose: jest.fn(),
    })),
    showInformationMessage: jest.fn(),
    showWarningMessage: jest.fn(),
    showErrorMessage: jest.fn(),
  },
  commands: {
    executeCommand: jest.fn(),
    registerCommand: jest.fn(() => ({ dispose: jest.fn() })),
  },
  StatusBarAlignment: { Left: 1, Right: 2 },
  ThemeColor: jest.fn(),
  Uri: {
    parse: jest.fn((uri: string) => ({ fsPath: uri.replace('file://', '') })),
  },
  ConfigurationTarget: { Workspace: 2, Global: 1 },
  RelativePattern: jest.fn(),
  Disposable: jest.fn(() => ({ dispose: jest.fn() })),
}), { virtual: true });

describe('UE Install Detection', () => {
  const { findUProjectFile } = jest.requireActual<typeof import('../../src/utils/ueInstall')>('../../src/utils/ueInstall');

  describe('findUProjectFile', () => {
    it('finds a .uproject file in a directory', async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ue-test-'));
      const uproject = path.join(dir, 'MyGame.uproject');
      fs.writeFileSync(uproject, JSON.stringify({ EngineAssociation: '5.3', FileVersion: 3 }));

      const result = await findUProjectFile(dir);
      expect(result).toBe(uproject);

      fs.rmSync(dir, { recursive: true });
    });

    it('returns undefined when no .uproject exists', async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ue-test-'));
      const result = await findUProjectFile(dir);
      expect(result).toBeUndefined();
      fs.rmSync(dir, { recursive: true });
    });

    it('returns undefined for non-existent directory', async () => {
      const result = await findUProjectFile('/nonexistent/path');
      expect(result).toBeUndefined();
    });
  });
});

describe('ExtensionConfig', () => {
  const mockVscode = require('vscode');

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('derives projectName from uprojectFile', () => {
    const { ExtensionConfig } = require('../../src/config/extensionConfig');
    mockVscode.workspace.getConfiguration.mockReturnValue({
      get: (_key: string, def: unknown) => def,
    });
    const config = new ExtensionConfig('/workspace', '/workspace/MyGame.uproject', {});
    expect(config.projectName).toBe('MyGame');
  });

  it('derives Editor target name correctly', () => {
    const { ExtensionConfig } = require('../../src/config/extensionConfig');
    mockVscode.workspace.getConfiguration.mockReturnValue({
      get: (key: string, def: unknown) => key === 'buildTarget' ? 'Editor' : def,
    });
    const config = new ExtensionConfig('/workspace', '/workspace/ShooterGame.uproject', {});
    expect(config.ubtTargetName).toBe('ShooterGameEditor');
  });

  it('derives Game target name correctly', () => {
    const { ExtensionConfig } = require('../../src/config/extensionConfig');
    mockVscode.workspace.getConfiguration.mockReturnValue({
      get: (key: string, def: unknown) => key === 'buildTarget' ? 'Game' : def,
    });
    const config = new ExtensionConfig('/workspace', '/workspace/ShooterGame.uproject', {});
    expect(config.ubtTargetName).toBe('ShooterGame');
  });

  it('derives clangdIndexPath under workspace .cache/clangd', () => {
    const { ExtensionConfig } = require('../../src/config/extensionConfig');
    mockVscode.workspace.getConfiguration.mockReturnValue({
      get: (_key: string, def: unknown) => def,
    });
    const config = new ExtensionConfig('/workspace', '/workspace/MyGame.uproject', {});
    expect(config.clangdIndexPath).toBe(path.join('/workspace', '.cache', 'clangd'));
  });
});

describe('BuildFileWatcher', () => {
  const mockVscode = require('vscode');

  it('debounces rapid changes', async () => {
    const { BuildFileWatcher } = require('../../src/watcher/buildFileWatcher');

    // Minimal logger stub — avoids dependency on resetAllMocks clearing the channel mock
    const stubLog = {
      debug: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    const cb = jest.fn().mockResolvedValue(undefined);

    let changeHandler: ((uri: { fsPath: string }) => void) | undefined;
    mockVscode.workspace.createFileSystemWatcher.mockReturnValue({
      onDidChange: jest.fn((fn: (uri: { fsPath: string }) => void) => {
        changeHandler = fn;
      }),
      onDidCreate: jest.fn(),
      onDidDelete: jest.fn(),
      dispose: jest.fn(),
    });

    const watcher = new BuildFileWatcher('/workspace', stubLog, cb);
    watcher.start();

    // Trigger 5 rapid changes — only last should call cb after debounce
    if (changeHandler) {
      for (let i = 0; i < 5; i++) {
        changeHandler({ fsPath: '/workspace/Source/MyGame/MyGame.Build.cs' });
      }
    }

    // Before debounce fires, callback not called
    expect(cb).not.toHaveBeenCalled();
    expect(stubLog.debug).toHaveBeenCalledTimes(5);

    watcher.dispose();
  });
});
