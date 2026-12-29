import { contextBridge, ipcRenderer } from 'electron';
import type {
  AdjustStockPayload,
  CompletedSaleReceipt,
  CreateProductPayload,
  CreateReturnPayload,
  CreateSalePayload,
  CsvImportRowInput,
  PosAPI,
  SalesHistoryFilters,
  UpdateProductPayload,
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
    listAll: (query?: string) => ipcRenderer.invoke('products:listAll', query),
    getByBarcode: (barcode: string) =>
      ipcRenderer.invoke('products:getByBarcode', barcode),
    create: (payload: CreateProductPayload) =>
      ipcRenderer.invoke('products:create', payload),
    update: (payload: UpdateProductPayload) =>
      ipcRenderer.invoke('products:update', payload),
    adjustStock: (payload: AdjustStockPayload) =>
      ipcRenderer.invoke('products:adjustStock', payload),
    setActive: (id: number, isActive: boolean) =>
      ipcRenderer.invoke('products:setActive', id, isActive),
    bulkImport: (rows: CsvImportRowInput[]) =>
      ipcRenderer.invoke('products:bulkImport', rows),
  },
  sales: {
    create: (payload: CreateSalePayload) =>
      ipcRenderer.invoke('sales:create', payload),
    getRecent: (limit?: number) => ipcRenderer.invoke('sales:getRecent', limit),
    search: (filters?: SalesHistoryFilters) =>
      ipcRenderer.invoke('sales:search', filters),
    getById: (id: number) => ipcRenderer.invoke('sales:getById', id),
    getPendingSyncCount: () => ipcRenderer.invoke('sales:getPendingSyncCount'),
    createReturn: (payload: CreateReturnPayload) =>
      ipcRenderer.invoke('sales:createReturn', payload),
    getReturnsBySaleId: (saleId: number) =>
      ipcRenderer.invoke('sales:getReturnsBySaleId', saleId),
  },
  reports: {
    getZReport: (date?: string) => ipcRenderer.invoke('reports:getZReport', date),
  },
  shifts: {
    getCurrent: () => ipcRenderer.invoke('shifts:getCurrent'),
    open: (openingCash: number, openedBy?: string) =>
      ipcRenderer.invoke('shifts:open', openingCash, openedBy),
    close: (closingCashActual: number, notes?: string) =>
      ipcRenderer.invoke('shifts:close', closingCashActual, notes),
    listRecent: (limit?: number) =>
      ipcRenderer.invoke('shifts:listRecent', limit),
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
