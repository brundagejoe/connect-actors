import { createRoot } from 'remix/component'
import { App } from './App.tsx'

const root = createRoot(document.getElementById('app')!)
root.render(<App />)
