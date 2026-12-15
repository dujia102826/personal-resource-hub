import { useRef, useState, type FormEvent } from 'react'
import { resourceTypeOptions } from '../config/resourceTypes'
import { getErrorMessage, isAmbiguousResourceCreateError } from '../services/errors'
import { legacyCreateIsUnconfirmed } from '../services/resourcesService'
import { MAX_RESOURCE_TAGS, getTagNameError, splitTags } from '../lib/utils'
import { createRequestId } from '../lib/requestId'
import {
  PENDING_CREATE_VERSION,
  clearPendingCreate,
  loadPendingCreate,
  savePendingCreate,
  type PendingReadResult,
} from '../lib/pendingResourceCreate'
import type { Category, NewResource, Resource, ResourceType } from '../types/resource'
import Button from './ui/Button'
import { Field, Input, Select, Textarea } from './ui/Field'
import Modal from './ui/Modal'

interface AddResourceDialogProps {
  open: boolean
  userId: string
  categories: Category[]
  mode?: 'create' | 'edit'
  initialResource?: Resource
  initialCategoryId?: string
  onClose: () => void
  onSubmit: (resource: NewResource, requestId?: string) => Promise<void>
  onCleanupWarning?: (message: string) => void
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

type FormErrors = Partial<Record<'title' | 'url' | 'tags', string>>

export default function AddResourceDialog({
  open,
  userId,
  categories,
  mode = 'create',
  initialResource,
  initialCategoryId,
  onClose,
  onSubmit,
  onCleanupWarning,
}: AddResourceDialogProps) {
  const isEditing = mode === 'edit'
  const [pending, setPending] = useState<PendingReadResult>(() =>
    isEditing ? { status: 'none' } : loadPendingCreate(userId),
  )
  const pendingDraft =
    pending.status === 'pending' || pending.status === 'expired' ? pending.draft : null
  const pendingCorrupt = pending.status === 'corrupt'
  const pendingUnavailable = pending.status === 'unavailable'
  const [storageWarning, setStorageWarning] = useState<string | null>(null)
  const [cleanupFailed, setCleanupFailed] = useState(false)
  const [successCleanupFailed, setSuccessCleanupFailed] = useState(false)
  const [form, setForm] = useState<FormState>(() =>
    createInitialForm(categories, initialResource, pendingDraft?.payload, initialCategoryId),
  )
  const [errors, setErrors] = useState<FormErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [uncertain, setUncertain] = useState(Boolean(pendingDraft))
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)
  const uncertainRef = useRef(Boolean(pendingDraft))
  const requestIdRef = useRef<string | null>(pendingDraft?.requestId ?? null)
  const pendingPayloadRef = useRef<NewResource | null>(pendingDraft?.payload ?? null)
  const pendingCreatedAtRef = useRef<number | null>(pendingDraft?.createdAt ?? null)
  const pendingPersistedRef = useRef(Boolean(pendingDraft))

  const resetPendingRefs = () => {
    requestIdRef.current = null
    pendingPayloadRef.current = null
    pendingCreatedAtRef.current = null
    pendingPersistedRef.current = false
    uncertainRef.current = false
    setUncertain(false)
  }

  const applyPendingResult = (next: PendingReadResult) => {
    setPending(next)

    if (next.status === 'pending' || next.status === 'expired') {
      const draft = next.draft
      setForm(createInitialForm(categories, undefined, draft.payload))
      requestIdRef.current = draft.requestId
      pendingPayloadRef.current = draft.payload
      pendingCreatedAtRef.current = draft.createdAt
      pendingPersistedRef.current = true
      uncertainRef.current = true
      setUncertain(true)
      setCleanupFailed(false)
      setStorageWarning(null)
      return
    }

    pendingPersistedRef.current = false
    setCleanupFailed(false)
    requestIdRef.current = null
    pendingPayloadRef.current = null
    pendingCreatedAtRef.current = null
    uncertainRef.current = false
    setUncertain(false)
  }

  const handleRecheckStorage = () => {
    applyPendingResult(loadPendingCreate(userId))
    setSubmitError(null)
  }

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    if (Object.keys(errors).length > 0) setErrors({})
    if (submitError) setSubmitError(null)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submittingRef.current) return
    setSubmitError(null)

    if (pendingUnavailable) {
      setSubmitError('浏览器存储不可用，无法检查待确认请求。请先重新检查存储。')
      return
    }

    if (pendingCorrupt) {
      setSubmitError('待确认请求记录损坏，已阻止创建新请求。请先清除损坏记录。')
      return
    }

    const nextErrors: FormErrors = {}
    const title = form.title.trim()
    const url = form.url.trim()
    const tags = splitTags(form.tags)

    if (!title) nextErrors.title = '请输入资源标题'
    if (!url) {
      nextErrors.url = '请输入资源网址'
    } else if (!/^https?:\/\/\S+$/i.test(url)) {
      nextErrors.url = '网址需要以 http:// 或 https:// 开头'
    }

    if (tags.length > MAX_RESOURCE_TAGS) {
      nextErrors.tags = `最多只能添加 ${MAX_RESOURCE_TAGS} 个标签`
    } else {
      const invalidTag = tags.find((tag) => getTagNameError(tag))
      if (invalidTag) {
        nextErrors.tags = getTagNameError(invalidTag) ?? '标签名称不符合要求'
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      return
    }

    const submittedPayload: NewResource =
      !isEditing && uncertainRef.current && pendingPayloadRef.current
        ? pendingPayloadRef.current
        : {
            title,
            url,
            type: form.type,
            description: form.description.trim(),
            categoryId: form.categoryId || null,
            tags,
            note: form.note.trim(),
          }

    let requestId: string | undefined
    try {
      requestId = isEditing
        ? undefined
        : requestIdRef.current ?? createRequestId()
    } catch (idError) {
      setSubmitError(getErrorMessage(idError, '无法生成安全请求标识，请稍后重试。'))
      return
    }

    if (!isEditing) {
      pendingPayloadRef.current = submittedPayload
      requestIdRef.current = requestId ?? null

      // 3H：首次请求必须先持久化，才能发送给服务器。
      if (!pendingPersistedRef.current) {
        const createdAt = pendingCreatedAtRef.current ?? Date.now()
        pendingCreatedAtRef.current = createdAt
        const saved = savePendingCreate({
          version: PENDING_CREATE_VERSION,
          userId,
          requestId: requestId!,
          payload: submittedPayload,
          createdAt,
        })

        if (!saved) {
          setStorageWarning(
            '待确认请求保存失败，资源尚未发送到服务器。请检查浏览器存储后重试。',
          )
          setSubmitError('待确认请求保存失败，未发送创建请求。')
          return
        }
        pendingPersistedRef.current = true
      }
    }

    submittingRef.current = true
    setSubmitting(true)
    try {
      await onSubmit(submittedPayload, requestId)

      if (!isEditing) {
        const cleared = clearPendingCreate(userId)
        if (cleared) {
          resetPendingRefs()
          setCleanupFailed(false)
          setSuccessCleanupFailed(false)
          setPending({ status: 'none' })
          setStorageWarning(null)
          onClose()
        } else {
          // 资源已经成功保存；清理失败不能判为创建失败，但必须冻结保护。
          const message =
            '资源已成功创建，但本地待确认记录清理失败。弹窗将保持冻结，请重新清理。'
          setSuccessCleanupFailed(true)
          setCleanupFailed(false)
          setStorageWarning(null)
          onCleanupWarning?.(message)
        }
      }
    } catch (submitFailure) {
      const wasUncertain = uncertainRef.current
      const ambiguous = isAmbiguousResourceCreateError(submitFailure)

      if ((ambiguous || wasUncertain) && !isEditing && requestId) {
        // 结果未知或之前已经未知：保留原 requestId、payload 和 pending 记录。
        pendingPayloadRef.current = submittedPayload
        uncertainRef.current = true
        setUncertain(true)
        setCleanupFailed(false)
        setSuccessCleanupFailed(false)

        if (!pendingPersistedRef.current) {
          const createdAt = pendingCreatedAtRef.current ?? Date.now()
          pendingCreatedAtRef.current = createdAt
          const saved = savePendingCreate({
            version: PENDING_CREATE_VERSION,
            userId,
            requestId,
            payload: submittedPayload,
            createdAt,
          })
          pendingPersistedRef.current = saved
          setStorageWarning(
            saved
              ? null
              : '当前会话无法保存待确认请求，请不要关闭弹窗；关闭或刷新后可能重复创建。',
          )
        }
      } else if (!isEditing && pendingPersistedRef.current) {
        // 请求确定失败，但本地清理失败：必须继续保持保护。
        const cleared = clearPendingCreate(userId)
        if (!cleared) {
          uncertainRef.current = true
          setUncertain(true)
          setCleanupFailed(true)
          setSuccessCleanupFailed(false)
          setStorageWarning(
            '请求已确定失败，但本地待确认记录清理失败，仍保持冻结。请重新清理后再创建。',
          )
        } else {
          resetPendingRefs()
          setCleanupFailed(false)
          setSuccessCleanupFailed(false)
          setPending({ status: 'none' })
          setStorageWarning(null)
        }
      } else {
        resetPendingRefs()
        setCleanupFailed(false)
        setSuccessCleanupFailed(false)
      }

      setSubmitError(getErrorMessage(submitFailure, '保存资源失败，请稍后重试。'))
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const handleRetryCleanup = () => {
    const retryingSuccess = successCleanupFailed
    const confirmed = window.confirm(
      retryingSuccess
        ? '资源已成功创建。重新清理本地记录后弹窗将关闭；确定继续吗？'
        : '重新清理会结束本地待确认保护；原请求可能已经保存，重新创建可能产生重复资源。确定继续吗？',
    )
    if (!confirmed) return

    if (!clearPendingCreate(userId)) {
      if (retryingSuccess) {
        setSuccessCleanupFailed(true)
      } else {
        setCleanupFailed(true)
      }
      setStorageWarning('本地待确认记录清理失败，记录仍被保留；请稍后重试。')
      return
    }

    resetPendingRefs()
    setCleanupFailed(false)
    setSuccessCleanupFailed(false)
    setPending({ status: 'none' })
    setStorageWarning(null)
    if (retryingSuccess) onClose()
  }

  const requestClose = () => {
    if (submittingRef.current) return

    if (uncertainRef.current || pendingCorrupt || cleanupFailed || successCleanupFailed) {
      const confirmed = window.confirm(
        successCleanupFailed
          ? '资源已成功创建，但本地待确认记录仍在。关闭前需要清理；确定继续吗？'
          : '上次提交结果尚未确认，资源可能已经保存。关闭后重新创建可能产生重复资源。确定要关闭吗？',
      )
      if (!confirmed) return
      if (!clearPendingCreate(userId)) {
        if (successCleanupFailed) setSuccessCleanupFailed(true)
        else setCleanupFailed(true)
        setStorageWarning('本地待确认记录清理失败，记录仍被保留；请稍后重试。')
        return
      }
      resetPendingRefs()
      setCleanupFailed(false)
      setSuccessCleanupFailed(false)
      setPending({ status: 'none' })
      setStorageWarning(null)
    }

    onClose()
  }

  const handleClearCorrupt = () => {
    if (!window.confirm('确定清除损坏的待确认记录吗？清除后仍可能重复创建。')) return
    if (!clearPendingCreate(userId)) {
      setStorageWarning('本地损坏记录清理失败，记录仍被保留；请稍后重试。')
      return
    }
    resetPendingRefs()
    setPending({ status: 'none' })
    setSubmitError(null)
    setStorageWarning(null)
  }

  return (
    <Modal
      open={open}
      onClose={requestClose}
      title={isEditing ? '编辑资源' : '添加资源'}
      description={isEditing ? '修改后立即更新资源列表。' : '保存后会出现在资源列表顶部。'}
      footer={
        <div className="flex items-center gap-2 pb-2.5">
          <Button
            variant="secondary"
            className="flex-1"
            onClick={requestClose}
            disabled={submitting}
          >
            取消
          </Button>
          <Button
            type="submit"
            form="add-resource-form"
            className="flex-1"
            disabled={submitting || pendingCorrupt || pendingUnavailable || cleanupFailed || successCleanupFailed ||
              (uncertain && legacyCreateIsUnconfirmed(requestIdRef.current))}
          >
            {submitting ? '保存中…' : isEditing ? '保存修改' : '保存资源'}
          </Button>
        </div>
      }
    >
      <form id="add-resource-form" onSubmit={handleSubmit} noValidate>
        <fieldset
          disabled={submitting || uncertain || pendingCorrupt || pendingUnavailable || successCleanupFailed}
          className="contents"
          aria-label="资源表单字段"
        >
          <div className="grid grid-cols-2 gap-x-2.5 gap-y-3">
          <Field
            label="资源标题"
            htmlFor="resource-title"
            required
            error={errors.title}
            className="col-span-2"
          >
            <Input
              id="resource-title"
              value={form.title}
              onChange={(event) => update('title', event.target.value)}
              placeholder="例如：React 官方文档"
              data-autofocus="true"
            />
          </Field>

          <Field
            label="资源网址"
            htmlFor="resource-url"
            required
            error={errors.url}
            className="col-span-2"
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

          <Field label="分类" htmlFor="resource-category" hint="留空为未分类">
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

          <Field label="资源描述" htmlFor="resource-description" className="col-span-2">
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
              className="col-span-2"
            >
              <Input
                id="resource-tags-readonly"
                value={initialResource?.tags.join('、') || '无标签'}
                disabled
                className="bg-subtle text-muted"
              />
            </Field>
          ) : (
            <Field
              label="标签"
              htmlFor="resource-tags"
              hint="用逗号或空格分隔，例如：React 文档 基础"
              error={errors.tags}
              className="col-span-2"
            >
              <Input
                id="resource-tags"
                value={form.tags}
                onChange={(event) => update('tags', event.target.value)}
                placeholder="React, 文档, 基础"
              />
            </Field>
          )}

          <Field label="个人备注" htmlFor="resource-note" className="col-span-2">
            <Textarea
              id="resource-note"
              rows={2}
              value={form.note}
              onChange={(event) => update('note', event.target.value)}
              placeholder="记录为什么收藏它（可选）"
            />
          </Field>
          </div>
        </fieldset>

        {pending.status === 'expired' && (
          <p className="mt-3 rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-xs leading-5 text-warn">
            上次待确认请求已超过 24 小时，但仍保留原请求。请明确选择重试或放弃；不要直接创建新请求，否则可能重复。
          </p>
        )}

        {pendingUnavailable && (
          <div className="mt-3 rounded-lg border border-danger-line bg-danger-soft px-3 py-2 text-xs leading-5 text-danger">
            <p>浏览器存储不可用，无法确认是否存在待确认请求。为避免重复创建，已阻止提交。</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mt-2"
              onClick={handleRecheckStorage}
            >
              重新检查存储
            </Button>
          </div>
        )}

        {pendingCorrupt && (
          <div className="mt-3 rounded-lg border border-danger-line bg-danger-soft px-3 py-2 text-xs leading-5 text-danger">
            <p>检测到损坏的待确认请求记录，已阻止创建新请求。</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mt-2"
              onClick={handleClearCorrupt}
            >
              清除损坏记录
            </Button>
          </div>
        )}

        {successCleanupFailed && (
          <div className="mt-3 rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-xs leading-5 text-warn">
            <p>资源已成功创建，但本地待确认记录清理失败。弹窗保持冻结，不会再次提交创建。</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mt-2"
              onClick={handleRetryCleanup}
            >
              重新清理本地记录
            </Button>
          </div>
        )}

        {cleanupFailed && (
          <div className="mt-3 rounded-lg border border-danger-line bg-danger-soft px-3 py-2 text-xs leading-5 text-danger">
            <p>本地待确认记录清理失败，原请求保护仍然保留。</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mt-2"
              onClick={handleRetryCleanup}
            >
              重新清理待确认记录
            </Button>
          </div>
        )}

        {storageWarning && (
          <p className="mt-3 rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-xs leading-5 text-warn">
            {storageWarning}
          </p>
        )}

        {uncertain && (
          <p className="mt-3 rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-xs leading-5 text-warn">
            {legacyCreateIsUnconfirmed(requestIdRef.current)
              ? '兼容接口的保存结果尚未确认。请先保留网址与备注，返回资源列表核对后再决定是否重新添加。'
              : '上次提交结果尚未确认。再次提交会复用同一请求标识，或读取已保存资源。'}
          </p>
        )}

        {submitError && (
          <p className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-xs leading-5 text-danger">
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
  pendingPayload?: NewResource,
  initialCategoryId?: string,
): FormState {
  const source = pendingPayload ?? resource
  return {
    title: source?.title ?? '',
    url: source?.url ?? '',
    type: source?.type ?? 'article',
    description: source?.description ?? '',
    categoryId: source ? (source.categoryId ?? '') :
      initialCategoryId === 'uncategorized' ? '' :
      (categories.find((category) => category.id === initialCategoryId)?.id ?? categories[0]?.id ?? ''),
    tags: source?.tags.join(', ') ?? '',
    note: source?.note ?? '',
  }
}
