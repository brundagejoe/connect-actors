import './styles.css'
import { createRoot } from 'remix/component'
import { App } from './App.tsx'
import { loadDataset } from './dataset.ts'
import { buildGraph } from './graph.ts'

const root = createRoot(document.getElementById('app')!)
root.render(<p>Loading…</p>)

const data = await loadDataset()
root.render(<App data={data} g={buildGraph(data)} />)
