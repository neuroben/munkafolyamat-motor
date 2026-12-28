import type { FC } from 'react'
import { Outlet, useNavigation } from 'react-router'
import Navbar from '../components/Navbar'

const AppLayout: FC = () => {
  const navigation = useNavigation()

  return (
    <div className="app-shell d-flex flex-column min-vh-100">
      <Navbar />
      <main className="app-main flex-grow-1" aria-busy={navigation.state !== 'idle' || undefined}>
        <div className="container-fluid py-4 app-content"><Outlet /></div>
      </main>
    </div>
  )
}

export default AppLayout
