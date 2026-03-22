import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './theme.css'
import './global.css'
import './widgets/agent-list'
import './widgets/costs'
import './widgets/qa'
import './widgets/activity-feed'
import './widgets/agent-output'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
