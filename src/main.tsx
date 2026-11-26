import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { installFocusReturnTracker } from './lib/focusReturn'

// 在应用启动前安装焦点追踪：记录弹窗之外最后获得焦点的元素，用于关闭后归还焦点
installFocusReturnTracker()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)