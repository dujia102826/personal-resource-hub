function integrationOrigin() {
  const config = import.meta.env.VITE_PRH_ASSISTANT_API_URL?.trim()
  if (!config) return null
  try {
    const url = new URL(config)
    const local = import.meta.env.DEV && url.protocol === 'http:' && url.hostname === '127.0.0.1'
    return (url.protocol === 'https:' || local) && !url.username && !url.password &&
      url.pathname === '/' && !url.search && !url.hash ? url.origin : null
  } catch { return null }
}

export const assistantManagementOrigin = integrationOrigin()
