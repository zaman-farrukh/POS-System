import { contextBridge, ipcRenderer } from 'electron';
import type {
  CompletedSaleReceipt,
  CreateSalePayload,
  PosAPI,
} from '../src/types/pos';

/**
 * Secure ContextBridge surface exposed to the React renderer as `window.posAPI`.
 *
 * Never expose raw `ipcRenderer` or Node.js modules directly to the renderer.
 * Every IPC channel is explicitly allow-listed and strictly typed.
 */
const posAPI: PosAPI = {
  products: {
    list: (query?: string) => ipcRenderer.invoke('products:list', query),
    getByBarcode: (barcode: string) =>
      ipcRenderer.invoke('products:getByBarcode', barcode),
  },
  sales: {
    create: (payload: CreateSalePayload) =>
      ipcRenderer.invoke('sales:create', payload),
    getRecent: (limit?: number) => ipcRenderer.invoke('sales:getRecent', limit),
    getById: (id: number) => ipcRenderer.invoke('sales:getById', id),
    getPendingSyncCount: () => ipcRenderer.invoke('sales:getPendingSyncCount'),
  },
  printer: {
    printReceipt: (receipt: CompletedSaleReceipt) =>
      ipcRenderer.invoke('printer:printReceipt', receipt),
    kickDrawer: () => ipcRenderer.invoke('printer:kickDrawer'),
    getStatus: () => ipcRenderer.invoke('printer:getStatus'),
  },
  system: {
    getAppInfo: () => ipcRenderer.invoke('system:getAppInfo'),
  },
};

contextBridge.exposeInMainWorld('posAPI', posAPI);
