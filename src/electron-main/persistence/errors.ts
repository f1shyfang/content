export class ResourceWriteError extends Error {
  constructor(readonly committed:boolean){super('Resource replacement failed');this.name='ResourceWriteError';}
}
