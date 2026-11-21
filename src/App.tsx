import AppRoot from './app/AppRoot'
import AuthProvider from './contexts/AuthProvider'

export default function App() {
  return (
    <AuthProvider>
      <AppRoot />
    </AuthProvider>
  )
}