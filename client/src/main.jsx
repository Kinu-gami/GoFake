import '@fontsource/bagel-fat-one/latin.css';
import '@fontsource-variable/figtree';
import './styles/index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.jsx';
import { startTheme } from './utils/theme.js';

startTheme();

// Only for the "no internet" page: public/sw.js stores nothing else.
if (import.meta.env.PROD) navigator.serviceWorker?.register('/sw.js').catch(() => {});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
