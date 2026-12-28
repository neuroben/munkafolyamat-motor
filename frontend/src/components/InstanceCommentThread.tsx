import { FC, useCallback, useEffect, useState } from 'react'
import { getInstanceComments, postInstanceComment, type InstanceComment } from '../api/instanceComments'
import { USERS_BY_ID } from '../api/getUsers'
import { useToast } from '../context/ToastContext'
import { useI18n } from '../i18n/useI18n'
import { ApiError } from '../utils/apiError'
import { formatDateTime } from '../utils/formatDateTime'

interface InstanceCommentThreadProps {
  instanceId: string
  isClosed: boolean
}

const resolveAuthorName = (authorUserId: string): string => {
  if (!authorUserId) {
    return ''
  }

  return USERS_BY_ID[authorUserId]?.name ?? authorUserId
}

const sendErrorKeyFor = (error: unknown): string => {
  if (error instanceof ApiError) {
    if (error.code === 'COMMENT_BODY_REQUIRED') {
      return 'instanceComments.bodyRequired'
    }
    if (error.code === 'COMMENT_BODY_TOO_LONG') {
      return 'instanceComments.bodyTooLong'
    }
    if (error.code === 'COMMENT_INSTANCE_CLOSED') {
      return 'instanceComments.closedReadOnly'
    }
  }

  return 'instanceComments.sendError'
}

const InstanceCommentThread: FC<InstanceCommentThreadProps> = ({ instanceId, isClosed }) => {
  const { locale, t } = useI18n()
  const { addToast } = useToast()
  const [comments, setComments] = useState<InstanceComment[]>([])
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [draft, setDraft] = useState<string>('')
  const [isSending, setIsSending] = useState<boolean>(false)

  useEffect(() => {
    let cancelled = false
    // oxlint-disable-next-line react-hooks/set-state-in-effect -- resetting thread state when switching instances is an intentional sync effect
    setIsLoading(true)
    getInstanceComments(instanceId)
      .then((loaded) => {
        if (!cancelled) {
          setComments(loaded)
        }
      })
      .catch(() => {
        if (!cancelled) {
          addToast('error', t('instanceComments.loadError'))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [addToast, instanceId, t])

  const handleSend = useCallback(async (): Promise<void> => {
    if (isSending || isClosed) {
      return
    }

    const body = draft.trim()
    if (!body) {
      addToast('error', t('instanceComments.bodyRequired'))
      return
    }

    setIsSending(true)
    try {
      const created = await postInstanceComment(instanceId, body)
      setComments((previous) => [...previous, created])
      setDraft('')
    } catch (error) {
      addToast('error', t(sendErrorKeyFor(error)))
    } finally {
      setIsSending(false)
    }
  }, [addToast, draft, instanceId, isClosed, isSending, t])

  return (
    <section aria-labelledby="instance-comments-title">
      <h2 id="instance-comments-title" className="h5 mb-2">
        {t('instanceComments.title')}
        {comments.length > 0 && <span className="text-muted fw-normal"> ({comments.length})</span>}
      </h2>

      {isLoading ? (
        <p className="small text-muted">{t('common.loading')}</p>
      ) : comments.length > 0 && (
        <ul className="list-unstyled mb-3">
          {comments.map((comment) => (
            <li key={comment.id} className="form-viewer__comment">
              <div className="d-flex flex-wrap justify-content-between column-gap-2">
                <small className="fw-semibold" title={USERS_BY_ID[comment.authorUserId]?.email}>
                  {resolveAuthorName(comment.authorUserId)}
                </small>
                <small className="text-muted">{formatDateTime(comment.createdAt, locale)}</small>
              </div>
              <div className="form-viewer__comment-body">{comment.body}</div>
            </li>
          ))}
        </ul>
      )}

      {isClosed ? (
        <p className="small text-muted mb-0">{t('instanceComments.closedReadOnly')}</p>
      ) : (
        <>
          <textarea
            className="form-control mb-2"
            rows={3}
            value={draft}
            maxLength={2000}
            aria-label={t('instanceComments.placeholder')}
            placeholder={t('instanceComments.placeholder')}
            onChange={(event) => setDraft(event.target.value)}
            disabled={isSending}
          />
          <button
            type="button"
            className="btn btn-sm btn-outline-primary"
            onClick={() => void handleSend()}
            disabled={isSending || !draft.trim()}
          >
            {isSending ? t('instanceComments.sending') : t('instanceComments.send')}
          </button>
        </>
      )}
    </section>
  )
}

export default InstanceCommentThread
