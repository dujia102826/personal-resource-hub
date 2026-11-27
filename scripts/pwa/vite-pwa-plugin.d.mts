import type { Plugin } from 'vite'

export interface PrhPwaOptions {
  outDir?: string
  templatePath?: string
}

export function prhPwa(options?: PrhPwaOptions): Plugin