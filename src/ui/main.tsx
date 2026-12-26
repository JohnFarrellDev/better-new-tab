import '@fontsource-variable/atkinson-hyperlegible-next/wght.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { takeFocus } from './takeFocus';

void takeFocus().then((leaving) => {
  if (leaving) return;
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
