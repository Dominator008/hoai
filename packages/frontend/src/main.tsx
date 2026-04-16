import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

window.onerror = function(msg, url, line, col, error) {
  console.error("GLOBAL ERROR:", msg, "at", url, line, col, error);
  document.body.innerHTML = `<div style="background:#020617;color:red;padding:20px;font-family:monospace"><h1>CRITICAL CRASH</h1><p>${msg}</p><p>Line: ${line} Col: ${col}</p><pre>${error?.stack}</pre></div>`;
  return false;
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
