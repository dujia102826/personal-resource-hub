import { useState, type FormEvent } from 'react'
import { CATEGORY_ACCENT_VALUES, type CategoryAccent, type NewCategory } from '../types/resource'
import { ACCENT_LABELS } from '../config/categoryAccents'
import { getErrorMessage } from '../services/errors'
import Button from './ui/Button'
import { Field, Input, Select, Textarea } from './ui/Field'
import Modal from './ui/Modal'

interface CategoryDialogProps {
  open: boolean
  onClose: () => void
  onSubmit: (input: NewCategory) => Promise<void>
}

export default function CategoryDialog({ open, onClose, onSubmit }: CategoryDialogProps) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [accent, setAccent] = useState<CategoryAccent>('indigo')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)

    if (!name.trim()) {
      setError('请输入分类名称。')
      return
    }

    setSubmitting(true)
    try {
      await onSubmit({ name: name.trim(), description: description.trim(), accent })
    } catch (submitError) {
      setError(getErrorMessage(submitError, '创建分类失败。'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="新建分类"
      description="分类用于组织资源，同一账号下名称不能重复。"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            取消
          </Button>
          <Button type="submit" form="category-form" disabled={submitting}>
            {submitting ? '保存中…' : '保存分类'}
          </Button>
        </div>
      }
    >
      <form id="category-form" className="space-y-4" onSubmit={handleSubmit} noValidate>
        <Field label="分类名称" htmlFor="category-name" required>
          <Input
            id="category-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="例如：设计灵感"
            autoFocus
          />
        </Field>

        <Field label="描述" htmlFor="category-description">
          <Textarea
            id="category-description"
            rows={2}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="这个分类收纳什么内容（可选）"
          />
        </Field>

        <Field label="标识颜色" htmlFor="category-accent">
          <Select
            id="category-accent"
            value={accent}
            onChange={(event) => setAccent(event.target.value as CategoryAccent)}
          >
            {CATEGORY_ACCENT_VALUES.map((value) => (
              <option key={value} value={value}>
                {ACCENT_LABELS[value]}
              </option>
            ))}
          </Select>
        </Field>

        {error && (
          <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}