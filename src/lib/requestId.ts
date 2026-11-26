type CryptoLike = Pick<Crypto, 'randomUUID' | 'getRandomValues'>

function fallbackUuid(cryptoApi: CryptoLike): string {
  if (typeof cryptoApi.getRandomValues !== 'function') {
    throw new Error('当前浏览器不支持安全随机数，无法创建资源。')
  }

  const bytes = new Uint8Array(16)
  try {
    cryptoApi.getRandomValues(bytes)
  } catch {
    throw new Error('当前浏览器不支持安全随机数，无法创建资源。')
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function createRequestId(
  cryptoApi: CryptoLike | null = typeof crypto === 'undefined' ? null : crypto,
): string {
  if (!cryptoApi) {
    throw new Error('当前浏览器不支持安全随机数，无法创建资源。')
  }

  if (typeof cryptoApi.randomUUID === 'function') {
    try {
      const id = cryptoApi.randomUUID()
      if (id) return id
    } catch {
      // 继续尝试 getRandomValues。
    }
  }

  return fallbackUuid(cryptoApi)
}
