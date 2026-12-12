import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
// Shared design tokens (@aivis/ui-tokens v1.1.1, vendored by `npm run sync:tokens` because the dev
// container mounts only src/). Loaded before index.css so the legacy :root block and .ui-* primitives
// still win for existing screens until the full token migration.
import './styles/ui-tokens/tokens.css';
import './styles/ui-tokens/components.css';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
