import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
// Shared design tokens (@aivis/ui-tokens v1.1.1, vendored by `npm run sync:tokens` because the dev
// container mounts only src/): self-hosted Pretendard (woff2 in public/fonts), CSS variables, base in a
// cascade layer, component primitives. App-only tokens next, then index.css (Tailwind + legacy .ui-* primitives,
// which still win over the package components for existing screens).
import './styles/ui-tokens/fonts.css';
import './styles/ui-tokens/tokens.css';
import './styles/base-layer.css';
import './styles/ui-tokens/components.css';
import './styles/app-tokens.css';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
