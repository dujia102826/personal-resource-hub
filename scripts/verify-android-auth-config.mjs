export function verifyAndroidAuthConfig({ url, expectedUrl, key }) {
  function hostedOrigin(value) {
    const parsed = new URL(value)
    const host = parsed.hostname
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password ||
        parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.port ||
        !host.includes('.') || /\.(?:invalid|test|example|localhost|local)$/.test(host) ||
        /^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      throw new Error('Android requires a verified HTTPS Auth origin.')
    }
    return parsed.origin
  }

  if (!url || !expectedUrl || hostedOrigin(url) !== hostedOrigin(expectedUrl)) {
    throw new Error('Android Auth URL must match the independently verified project URL.')
  }
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key ?? '')) {
    throw new Error('Android requires a Supabase publishable client key.')
  }
}
