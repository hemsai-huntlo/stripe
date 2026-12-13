import { Route, Routes } from 'react-router-dom'
import Navbar from './components/Navbar.jsx'
import { BalanceProvider } from './context/BalanceContext.jsx'
import { UsageProvider } from './context/UsageContext.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Interview from './pages/Interview.jsx'

export default function App() {
  return (
    <BalanceProvider>
      <UsageProvider>
        <Navbar />
        <main className="mx-auto max-w-6xl px-4 py-6">
          <Routes>
            <Route path="/" element={<Interview />} />
            <Route path="/dashboard" element={<Dashboard />} />
          </Routes>
        </main>
      </UsageProvider>
    </BalanceProvider>
  )
}
