import '@fontsource-variable/public-sans';
import './styles.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth.jsx';
import Layout from './Layout.jsx';
import { ToastProvider } from './toast.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import DoersPage from './pages/DoersPage.jsx';
import { ChooseOwnPassword, LoginPage } from './pages/LoginPage.jsx';
import PerformancePage from './pages/PerformancePage.jsx';
import TasksPage from './pages/TasksPage.jsx';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, retry: (n, err) => n < 2 && !(err.status >= 400 && err.status < 500) },
  },
});

function App() {
  const { user } = useAuth();
  if (!user) return <LoginPage />;
  if (user.mustChangePassword) return <ChooseOwnPassword />;
  const admin = user.role === 'ADMIN';
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<DashboardPage key={user.id} />} />
        <Route path="tasks" element={<TasksPage key="main" scope={admin ? 'all' : 'assigned'} />} />
        {!admin && <Route path="assigned" element={<TasksPage key="created" scope="created" />} />}
        {admin && <Route path="performance" element={<PerformancePage />} />}
        {admin && <Route path="doers" element={<DoersPage />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <App />
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
