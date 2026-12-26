import { getInitData, notifyReady } from './utils/telegramLaunch';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './global.css';
import App from './App.tsx';
import { installHorizontalWheel } from './utils/desktopWheel';
import { useRegistrationStageStore } from './stores/useRegistrationStageStore';

installHorizontalWheel();

// демо-сборка: снимки экранов открывают шаги записи (tools/ui-shots/audit.mjs, итог записи)
if (import.meta.env.MODE === 'demo') (window as unknown as { __warphubStages: typeof useRegistrationStageStore }).__warphubStages = useRegistrationStageStore;

function mount() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  requestAnimationFrame(notifyReady);
}

// On a WebView reload without the original fragment the SDK can restore
// its session. Never wait for it on a fresh Telegram launch.
const sdk = document.getElementById('telegram-sdk');
if (!getInitData() && !window.Telegram?.WebApp && sdk && 'TelegramWebviewProxy' in window) {
  const start = () => {
    clearTimeout(timer);
    sdk.removeEventListener('load', start);
    sdk.removeEventListener('error', start);
    mount();
  };
  const timer = setTimeout(start, 1500);
  sdk.addEventListener('load', start);
  sdk.addEventListener('error', start);
} else {
  mount();
}
