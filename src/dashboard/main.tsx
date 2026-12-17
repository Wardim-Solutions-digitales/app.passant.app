import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '@fontsource-variable/fraunces';
import '@fontsource-variable/inter';

import { App } from './App';
import { httpsOf } from './secure';
import './styles.css';
import { setTheme, storedTheme } from './theme';

const secure = httpsOf(location.href);
if (secure) {
  location.replace(secure);
} else {
  // Before the first render, so the page does not change colour under the reader.
  setTheme(storedTheme());

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
