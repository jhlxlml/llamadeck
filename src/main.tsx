import { createRoot } from 'react-dom/client';
import App from './SimpleApp';
import ErrorBoundary from './ErrorBoundary';
import './base.css';
import './design-system.css';
// StrictMode intentionally runs effects twice in development. This desktop app
// performs engine scans and IPC diagnostics in effects, so avoid duplicate work
// and keep page navigation responsive while using npm run dev.
createRoot(document.getElementById('root')!).render(<ErrorBoundary><App /></ErrorBoundary>);
