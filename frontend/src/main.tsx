import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'bootstrap/dist/css/bootstrap.min.css'
import './index.css'
import App from './App'
import { applyTheme, getInitialThemeMode, getInitialThemeName } from './theme/theme'

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Root element not found')
}

applyTheme(getInitialThemeName(), getInitialThemeMode())

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
