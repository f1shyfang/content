import { contextBridge } from 'electron';
import { desktop } from './generated/capabilities.generated';
contextBridge.exposeInMainWorld('desktop',desktop);
