import type { IpcMainInvokeEvent, Session, WebContents, WebFrameMain } from 'electron';
import { isDocument } from './documents';

interface Registration { contents: WebContents; session: Session; document: string; grants: ReadonlySet<string>; active: boolean; epoch:number; cleanup: () => void }
export class WindowRegistry {
  private readonly windows = new Map<number, Registration>();
  register(contents: WebContents, session: Session, document: string, grants: ReadonlySet<string>): () => void {
    if (this.windows.has(contents.id)) throw new Error('Duplicate window registration');
    const revoke = () => { const entry = this.windows.get(contents.id); if (entry) {entry.active = false;entry.epoch++;} };
    const navigate = (_event: unknown, _url: string, inPlace: boolean, isMainFrame: boolean) => { if (isMainFrame && !inPlace) revoke(); };
    const restored = () => {
      const entry = this.windows.get(contents.id);
      if (entry && !contents.isDestroyed() && isDocument(contents.getURL(), document)) entry.active = true;
    };
    const cleanup = () => {
      contents.removeListener('did-start-navigation', navigate);
      contents.removeListener('did-finish-load', restored);
      contents.removeListener('destroyed', cleanup);
      this.windows.delete(contents.id);
    };
    this.windows.set(contents.id, { contents, session, document, grants, active: true, epoch:0, cleanup });
    contents.on('did-start-navigation', navigate);
    contents.on('did-finish-load', restored);
    contents.once('destroyed', cleanup);
    return cleanup;
  }
  authorized(contents: WebContents, frame: WebFrameMain | null, channel: string): boolean {
    try {
      const entry = this.windows.get(contents.id);
      return !!entry && entry.active && entry.contents === contents && !contents.isDestroyed() &&
        contents.session === entry.session && frame !== null && !frame.isDestroyed() &&
        frame === contents.mainFrame && isDocument(frame.url, entry.document) && entry.grants.has(channel);
    } catch { return false; }
  }
  authorize(event: Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>, channel: string): boolean {
    return this.authorized(event.sender, event.senderFrame, channel);
  }
  guard(event: Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>, channel:string):()=>boolean {
    const registration=this.windows.get(event.sender.id);
    const epoch=registration?.epoch;
    return ()=>this.windows.get(event.sender.id)===registration && registration?.epoch===epoch && this.authorize(event,channel);
  }
  deliver(channel: string, value: unknown): void {
    for (const entry of this.windows.values()) {
      const contents = entry.contents;
      try { if (this.authorized(contents, contents.mainFrame, channel)) contents.mainFrame.send(channel, value); } catch { /* A destroyed context receives nothing. */ }
    }
  }
  dispose(): void { for (const entry of [...this.windows.values()]) entry.cleanup(); }
}
