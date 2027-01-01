import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import DemoBanner from './demo/Banner';
import { DEMO } from './demo/hooks';
import './styles.css';

const qc = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });
createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={qc}><App />{DEMO && <DemoBanner />}</QueryClientProvider></StrictMode>);
