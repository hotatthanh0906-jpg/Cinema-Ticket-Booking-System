import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import App from '@/app/App.jsx';
import AuthBootstrap from '@/app/auth-bootstrap.jsx';
import { routes } from '@/app/router.jsx';
import './styles.css';

const router = createBrowserRouter(routes);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AuthBootstrap>
      <App router={router} />
    </AuthBootstrap>
  </StrictMode>,
);
