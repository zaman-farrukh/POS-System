import React from 'react';
import ReactDOM from 'react-dom/client';
import { createBrowserDemoApi } from '@/services/browserDemoApi';
import App from './App';
import './index.css';

// When opened in a standard browser (e.g., Vercel web demo), provide a localStorage
// fallback mirroring `window.posAPI`. Inside Electron, preload.ts injects the real IPC API.
if (!window.posAPI) {
  window.posAPI = createBrowserDemoApi();
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
