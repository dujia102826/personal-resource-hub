import { LoaderCircle } from 'lucide-react'

export default function LoadingState({ label = '正在加载…' }: { label?: string }) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-3 px-6 py-20 text-muted"
      role="status"
      aria-live="polite"
    >
      <LoaderCircle className="size-6 animate-spin text-accent" strokeWidth={1.8} />
      <p className="text-sm">{label}</p>
    </div>
  )
}