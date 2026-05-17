import * as vscode from 'vscode';

export type StatusKind = 'loading' | 'ready' | 'indexing' | 'error' | 'warning';

interface StatusEntry {
  kind: StatusKind;
  text: string;
  tooltip?: string;
}

export class StatusBar {
  private readonly item: vscode.StatusBarItem;
  private current: StatusEntry = { kind: 'loading', text: 'Unreal C++' };

  constructor(
    context: vscode.ExtensionContext,
    private readonly config: { showInStatusBar: string }
  ) {
    this.item = vscode.window.createStatusBarItem(
      'unrealCpp.status',
      vscode.StatusBarAlignment.Left,
      100
    );
    this.item.name = 'Unreal C++ IntelliSense';
    this.item.command = 'unrealCpp.showIndexStatus';
    context.subscriptions.push(this.item);

    if (config.showInStatusBar !== 'never') {
      this.item.show();
    }

    this.render();
  }

  setStatus(kind: StatusKind, text: string, tooltip?: string): void {
    this.current = { kind, text, tooltip };
    this.render();

    if (this.config.showInStatusBar === 'onError') {
      if (kind === 'error') {
        this.item.show();
      } else {
        this.item.hide();
      }
    }
  }

  dispose(): void {
    this.item.dispose();
  }

  private render(): void {
    const { kind, text, tooltip } = this.current;

    const icons: Record<StatusKind, string> = {
      loading: '$(loading~spin)',
      ready:   '$(check)',
      indexing:'$(sync~spin)',
      error:   '$(error)',
      warning: '$(warning)',
    };

    const colors: Record<StatusKind, vscode.ThemeColor | undefined> = {
      loading:  new vscode.ThemeColor('statusBar.foreground'),
      ready:    undefined,
      indexing: new vscode.ThemeColor('statusBar.foreground'),
      error:    new vscode.ThemeColor('statusBarItem.errorBackground'),
      warning:  new vscode.ThemeColor('statusBarItem.warningBackground'),
    };

    this.item.text = `${icons[kind]} ${text}`;
    this.item.backgroundColor = colors[kind];
    this.item.tooltip = tooltip ?? (kind === 'ready' ? 'Click to show index status' : text);
  }
}
