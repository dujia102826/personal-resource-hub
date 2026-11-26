import { useRef, useState, type FormEvent } from 'react'
import { getTagNameError } from '../lib/utils'
import { getErrorMessage } from '../services/errors'
import type { Tag } from '../types/resource'
import Button from './ui/Button'
import { Field, Input } from './ui/Field'
import Modal from './ui/Modal'

interface TagDialogProps {
  open: boolean
  mode?: 'create' | 'rename'
  initialTag?: Tag
  onClose: () => void
  onSubmit: (name: string) => Promise<void>
}

export default function TagDialog({
  open,
  mode = 'create',
  initialTag,
  onClose,
  onSubmit,
}: TagDialogProps) {
  const isRenaming = mode === 'rename'
  const [name, setName] = useState(initialTag?.name ?? '')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submittingRef.current) return
    setError(null)

    const nameError = getTagNameError(name)
    if (nameError) {
      setError(nameError)
      return
    }

    submittingRef.current = true
    setSubmitting(true)
    try {
      await onSubmit(name.trim())
    } catch (submitError) {
      setError(getErrorMessage(submitError, isRenaming ? '重命名标签失败。' : '创建标签失败。'))
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!submitting) onClose()
      }}
      title={isRenaming ? '重命名标签' : '新建标签'}
      description={
        isRenaming
          ? '重命名后，已关联资源会同步显示新名称。'
          : '标签用于标记资源，同一账号下名称不能重复。'
      }
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            取消
          </Button>
          <Button type="submit" form="tag-form" disabled={submitting}>
            {submitting ? '保存中…' : isRenaming ? '保存修改' : '创建标签'}
          </Button>
        </div>
      }
    >
      <form id="tag-form" onSubmit={handleSubmit} noValidate>
        <Field
          label="标签名称"
          htmlFor="tag-name"
          required
          hint="最多 30 个字符，不能包含逗号、顿号或空白字符。"
        >
          <Input
            id="tag-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="例如：设计灵感"
            autoFocus
          />
        </Field>

        {error && (
          <p className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-xs leading-5 text-danger">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}
