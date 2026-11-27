import AppRoot from './app/AppRoot'
import OfflineBanner from './components/pwa/OfflineBanner'
import UpdateToast from './components/pwa/UpdateToast'
import AuthProvider from './contexts/AuthProvider'
import ThemeProvider from './theme/ThemeProvider'

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppRoot />
        {/* 3.2-B：断网提示与新版本提示挂在应用根部，登录页同样生效 */}
        <OfflineBanner />
        <UpdateToast />
      </AuthProvider>
    </ThemeProvider>
  )
}