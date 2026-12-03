import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './utils/debugLog'
import App from './App.tsx'
import { bootstrapDemoMode } from './adapters/demo/index'
import { CTraderCallback } from './components/CTraderCallback'
import { TooltipLayer } from './components/shared/TooltipLayer'

const TestingChart = lazy(() =>
  import('./components/chart/TestingChart').then((m) => ({ default: m.TestingChart }))
)

// Dev-only: every dialog side by side (?dev=dialogs). Not included in production builds.
const DialogGallery = lazy(() =>
  import('./dev/DialogGallery').then((m) => ({ default: m.DialogGallery }))
)

const params = new URLSearchParams(window.location.search)
const test   = params.get('test')
const showDialogGallery = import.meta.env.DEV && params.get('dev') === 'dialogs'

// Demo mode: intercepts all REST + WebSocket, runs with synthetic NQ data.
// Activate with ?demo=true  OR  build-time VITE_DEMO=true env var
if (params.get('demo') === 'true' || import.meta.env.VITE_DEMO === 'true') {
  bootstrapDemoMode()
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {showDialogGallery ? (
      <Suspense fallback={null}>
        <DialogGallery />
      </Suspense>
    ) : window.location.pathname === '/auth/ctrader/callback' ? (
      <CTraderCallback />
    ) : test === 'orderline' ? (
      <Suspense fallback={null}>
        <TestingChart />
      </Suspense>
    ) : (
      <App />
    )}
    <TooltipLayer />
  </StrictMode>,
)
