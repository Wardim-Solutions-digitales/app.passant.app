import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '@fontsource-variable/fraunces';
import '@fontsource-variable/inter';

import { App } from './App';
import './styles.css';
import { setTheme, storedTheme } from './theme';

// Before the first render, so the page does not change colour under the reader.
setTheme(storedTheme());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
