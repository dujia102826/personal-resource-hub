import { LoaderCircle } from 'lucide-react'

export default function LoadingState({ label = '正在加载…' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-20 text-slate-500">
      <LoaderCircle className="size-6 animate-spin text-slate-400" strokeWidth={1.8} />
      <p className="text-sm">{label}</p>
    </div>
  )
}