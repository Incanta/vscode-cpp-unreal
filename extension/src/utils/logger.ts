import * as vscode from 'vscode';

export class Logger {
  private readonly channel: vscode.OutputChannel;
  private static channels: Map<string, Logger> = new Map();

  private constructor(channelName: string) {
    this.channel = vscode.window.createOutputChannel(channelName);
  }

  static forChannel(name: string): Logger {
    if (!Logger.channels.has(name)) {
      Logger.channels.set(name, new Logger(name));
    }
    return Logger.channels.get(name)!;
  }

  debug(msg: string): void {
    this.log('DEBUG', msg);
  }

  info(msg: string): void {
    this.log('INFO ', msg);
  }

  warn(msg: string): void {
    this.log('WARN ', msg);
  }

  error(msg: string): void {
    this.log('ERROR', msg);
    // Errors always visible
    this.channel.show(true);
  }

  show(): void {
    this.channel.show(false);
  }

  private log(level: string, msg: string): void {
    const ts = new Date().toISOString();
    this.channel.appendLine(`[${ts}] [${level}] ${msg}`);
  }
}
