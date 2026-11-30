import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { startKeepAwake } from './lib/keepAwake.js'
import './index.css'

// Tablet yang sudah tersambung: layar tidak mati sendiri.
startKeepAwake()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
