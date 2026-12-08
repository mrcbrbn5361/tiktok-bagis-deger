import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { Overlay } from './Overlay.js';
import './styles.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('#root bulunamadı');
}

createRoot(rootElement).render(
  <StrictMode>
    <Overlay />
  </StrictMode>,
);
