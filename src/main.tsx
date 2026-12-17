import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const Analytics = () => null;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <Analytics />
  </StrictMode>,
);

const splashEl = document.getElementById('pampero-launch-splash');
if (splashEl) {
  window.setTimeout(() => {
    splashEl.classList.add('pampero-splash-hidden');
    window.setTimeout(() => {
      splashEl.remove();
    }, 320);
  }, 650);
}
