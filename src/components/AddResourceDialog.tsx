import { useRef, useState, type FormEvent } from 'react'
import { resourceTypeOptions } from '../config/resourceTypes'
import { getErrorMessage } from '../services/errors'
import { splitTags } from '../lib/utils'
import type { Category, NewResource, Resource, ResourceType } from '../types/resource'
import Button from './ui/Button'
import { Field, Input, Select, Textarea } from './ui/Field'
import Modal from './ui/Modal'

interface AddResourceDialogProps {
  open: boolean
  categories: Category[]
  mode?: 'create' | 'edit'
  initialResource?: Resource
  onClose: () => void
  onSubmit: (resource: NewResource) => Promise<void>
}

interface FormState {
  title: string
  url: string
  type: ResourceType
  description: string
  categoryId: string
  tags: string
  note: string
}

type FormErrors = Partial<Record<'title' | 'url', string>>

export default function AddResourceDialog({
  open,
  categories,
  mode = 'create',
  initialResource,
  onClose,
  onSubmit,
}: AddResourceDialogProps) {
  const isEditing = mode === 'edit'
  const [form, setForm] = useState<FormState>(() =>
    createInitialForm(categories, initialResource),
  )
  const [errors, setErrors] = useState<FormErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    if (Object.keys(errors).length > 0) setErrors({})
    if (submitError) setSubmitError(null)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submittingRef.current) return
    setSubmitError(null)

    const nextErrors: FormErrors = {}
    const title = form.title.trim()
    const url = form.url.trim()

    if (!title) nextErrors.title = '请输入资源标题'
    if (!url) {
      nextErrors.url = '请输入资源网址'
    } else if (!/^https?:\/\/\S+$/i.test(url)) {
      nextErrors.url = '网址需要以 http:// 或 https:// 开头'
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      return
    }

    submittingRef.current = true
    setSubmitting(true)
    try {
      await onSubmit({
        title,
        url,
        type: form.type,
        description: form.description.trim(),
        categoryId: form.categoryId || null,
        tags: splitTags(form.tags),
        note: form.note.trim(),
      })
    } catch (submitFailure) {
      setSubmitError(getErrorMessage(submitFailure, '保存资源失败，请稍后重试。'))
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
      title={isEditing ? '编辑资源' : '添加资源'}
      description={isEditing ? '修改后立即更新资源列表。' : '保存后会出现在资源列表顶部。'}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            取消
          </Button>
          <Button type="submit" form="add-resource-form" disabled={submitting}>
            {submitting ? '保存中…' : isEditing ? '保存修改' : '保存资源'}
          </Button>
        </div>
      }
    >
      <form id="add-resource-form" onSubmit={handleSubmit} noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="资源标题"
            htmlFor="resource-title"
            required
            error={errors.title}
            className="sm:col-span-2"
          >
            <Input
              id="resource-title"
              value={form.title}
              onChange={(event) => update('title', event.target.value)}
              placeholder="例如：React 官方文档"
              autoFocus
            />
          </Field>

          <Field
            label="资源网址"
            htmlFor="resource-url"
            required
            error={errors.url}
            className="sm:col-span-2"
          >
            <Input
              id="resource-url"
              type="url"
              inputMode="url"
              value={form.url}
              onChange={(event) => update('url', event.target.value)}
              placeholder="https://"
            />
          </Field>

          <Field label="资源类型" htmlFor="resource-type">
            <Select
              id="resource-type"
              value={form.type}
              onChange={(event) => update('type', event.target.value as ResourceType)}
            >
              {resourceTypeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="分类" htmlFor="resource-category" hint="分类为空时归入未分类">
            <Select
              id="resource-category"
              value={form.categoryId}
              onChange={(event) => update('categoryId', event.target.value)}
            >
              <option value="">未分类</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="资源描述" htmlFor="resource-description" className="sm:col-span-2">
            <Textarea
              id="resource-description"
              rows={2}
              value={form.description}
              onChange={(event) => update('description', event.target.value)}
              placeholder="一句话说明这条资源的内容"
            />
          </Field>

          {isEditing ? (
            <Field
              label="标签"
              htmlFor="resource-tags-readonly"
              hint="标签暂不支持编辑，保存时会保留原标签。"
              className="sm:col-span-2"
            >
              <Input
                id="resource-tags-readonly"
                value={initialResource?.tags.join('、') || '无标签'}
                disabled
                className="bg-slate-50 text-slate-500"
              />
            </Field>
          ) : (
            <Field
              label="标签"
              htmlFor="resource-tags"
              hint="用逗号或空格分隔，例如：React 文档 基础"
              className="sm:col-span-2"
            >
              <Input
                id="resource-tags"
                value={form.tags}
                onChange={(event) => update('tags', event.target.value)}
                placeholder="React, 文档, 基础"
              />
            </Field>
          )}

          <Field label="个人备注" htmlFor="resource-note" className="sm:col-span-2">
            <Textarea
              id="resource-note"
              rows={2}
              value={form.note}
              onChange={(event) => update('note', event.target.value)}
              placeholder="记录为什么收藏它（可选）"
            />
          </Field>
        </div>

        {submitError && (
          <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">
            {submitError}
          </p>
        )}
      </form>
    </Modal>
  )
}

function createInitialForm(
  categories: Category[],
  resource?: Resource,
): FormState {
  return {
    title: resource?.title ?? '',
    url: resource?.url ?? '',
    type: resource?.type ?? 'article',
    description: resource?.description ?? '',
    categoryId: resource ? (resource.categoryId ?? '') : (categories[0]?.id ?? ''),
    tags: resource?.tags.join(', ') ?? '',
    note: resource?.note ?? '',
  }
}