import AppRoot from './app/AppRoot'
import AuthProvider from './contexts/AuthProvider'
import ThemeProvider from './theme/ThemeProvider'

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppRoot />
      </AuthProvider>
    </ThemeProvider>
  )
}