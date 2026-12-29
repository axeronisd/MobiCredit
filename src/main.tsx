import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// After the move this address answers with a page that takes the sign-in to the new one.
// A tab opened before it would go on showing debts from the base where nobody writes any more, so it looks for that page and reloads.
const look = async () => {
  if (document.hidden) return;
  const page = await fetch('/', {cache: 'no-store'}).then((r) => r.text()).catch(() => ''); // no connection: next time
  if (page.includes('<title>MobileCredit переехал</title>')) location.reload();
};
setInterval(look, 300_000);
document.addEventListener('visibilitychange', look);
