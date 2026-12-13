import { NavLink } from 'react-router-dom'
import { useBalance } from '../hooks/useBalance.js'
import { getBalanceView } from '../utils/balanceView.js'
import TopUpButton from './TopUpButton.jsx'

const links = [
  { to: '/', label: 'Interview' },
  { to: '/dashboard', label: 'Dashboard' },
]

function linkClass({ isActive }) {
  return isActive ? 'font-medium text-blue-600' : 'text-gray-700 hover:text-gray-900'
}

export default function Navbar() {
  const state = useBalance()
  const view = getBalanceView(state)

  return (
    <header className="border-b border-gray-200">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3">
        <div className="flex items-center gap-6">
          <span className="text-lg font-semibold">Talkmeter</span>
          <nav className="flex gap-4 text-sm">
            {links.map((link) => (
              <NavLink key={link.to} to={link.to} end className={linkClass}>
                {link.label}
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-4">
          <span className="text-sm">
            {state.balance !== null && 'Balance: '}
            <span className={view.color}>{view.text}</span>
            {view.warning && <span className={view.color}> ({view.warning})</span>}
            {view.isStale && <span className="text-gray-600"> (out of date)</span>}
          </span>
          <TopUpButton />
        </div>
      </div>
    </header>
  )
}
