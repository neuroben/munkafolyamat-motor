import {
  useCallback,
  useContext,
  useDeferredValue,
  useMemo,
  useState,
  type Dispatch,
  type FC,
  type SetStateAction,
} from 'react'
import { Link } from 'react-router'
import { paths } from '../router/paths'
import AppSelect from '../components/AppSelect'
import DateRangePicker from '../components/DateRangePicker'
import StatusBadge from '../components/StatusBadge'
import './TaskList.css'
import { UserContext } from '../context/UserContext'
import { useTaskListHook } from '../hooks/useTaskListHook'
import { useI18n } from '../i18n/useI18n'
import { FormInstance, MainTaskView, ParticipationView, TaskFilters, getStatusLabel, getStatusTone } from '../types'
import { formatDateTime } from '../utils/formatDateTime'
import {
  getTaskInstanceTitle,
  getTaskInstanceUpdatedAt,
  mapInstanceState,
} from '../utils/taskListUtils'

type SortKey = 'form' | 'status' | 'updated'
type SortDirection = 'asc' | 'desc'

type SortConfig = {
  key: SortKey
  direction: SortDirection
}

type SortSetter = Dispatch<SetStateAction<SortConfig>>

type SortStateByView = Record<MainTaskView, SortConfig>

const DEFAULT_SORT: SortConfig = { key: 'updated', direction: 'desc' }
const PAGE_SIZE = 20
const DEFAULT_TASK_FILTERS: TaskFilters = {
  titleQuery: '',
  status: 'all',
  dateField: 'updated',
  datePreset: 'all',
  dateFrom: '',
  dateTo: '',
  actorQuery: '',
}

const createDefaultSortState = (): SortStateByView => ({
  needsAction: { ...DEFAULT_SORT },
  participation: { ...DEFAULT_SORT },
  submitted: { ...DEFAULT_SORT },
  group: { ...DEFAULT_SORT },
})

const resolveDefaultMainTaskView = (needsMyActionCount: number): MainTaskView =>
  needsMyActionCount > 0 ? 'needsAction' : 'participation'

const TaskList: FC = () => {
  const context = useContext(UserContext)
  const currentUser = context?.currentUser ?? null
  const { locale, t } = useI18n()
  const [filters, setFilters] = useState<TaskFilters>(DEFAULT_TASK_FILTERS)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [participationView, setParticipationView] = useState<ParticipationView>('ahead')
  const [selectedMainTab, setSelectedMainTab] = useState<MainTaskView | null>(null)
  const [sortByView, setSortByView] = useState<SortStateByView>(() => createDefaultSortState())
  const [pagination, setPagination] = useState({ key: '', page: 0 })

  const deferredFilters = useDeferredValue(filters)
  const {
    titleByTemplateId,
    needsMyAction,
    needsMyGroupAction,
    participationAheadInstances,
    participationCompletedInstances,
    startedByMe,
    refresh,
    isLoading,
    hasError,
  } = useTaskListHook({
    currentUserId: currentUser?.id,
    filters: deferredFilters,
  })

  const defaultMainTab = resolveDefaultMainTaskView(needsMyAction.length)
  const activeMainTab = selectedMainTab ?? defaultMainTab
  const isCustomDateRange = filters.datePreset === 'custom'

  const hasActiveFilters = useMemo(
    () => (
      filters.titleQuery.trim().length > 0
      || filters.actorQuery.trim().length > 0
      || filters.status !== 'all'
      || filters.dateField !== DEFAULT_TASK_FILTERS.dateField
      || filters.datePreset !== DEFAULT_TASK_FILTERS.datePreset
      || filters.dateFrom.trim().length > 0
      || filters.dateTo.trim().length > 0
    ),
    [filters]
  )

  const statusOptions = useMemo(
    () => [
      { value: 'all', label: t('tasks.filterStatusAll') },
      { value: 'open', label: t('tasks.filterStatusOpen') },
      { value: 'closed', label: t('tasks.filterStatusClosed') },
    ],
    [t]
  )

  const dateFieldOptions = useMemo(
    () => [
      { value: 'updated', label: t('tasks.filterDateFieldUpdated') },
      { value: 'created', label: t('tasks.filterDateFieldCreated') },
    ],
    [t]
  )

  const datePresetOptions = useMemo(
    () => [
      { value: 'all', label: t('tasks.filterDatePresetAll') },
      { value: 'today', label: t('tasks.filterDatePresetToday') },
      { value: 'last7', label: t('tasks.filterDatePresetLast7') },
      { value: 'last30', label: t('tasks.filterDatePresetLast30') },
      { value: 'thisMonth', label: t('tasks.filterDatePresetThisMonth') },
      { value: 'custom', label: t('tasks.filterDatePresetCustom') },
    ],
    [t]
  )

  const sortInstances = useCallback((instances: FormInstance[], sort: SortConfig) => {
    const sorted = [...instances]

    sorted.sort((left, right) => {
      let leftValue: string | number = ''
      let rightValue: string | number = ''

      if (sort.key === 'form') {
        leftValue = getTaskInstanceTitle(left, titleByTemplateId).toLowerCase()
        rightValue = getTaskInstanceTitle(right, titleByTemplateId).toLowerCase()
      }

      if (sort.key === 'status') {
        const leftStatusState = mapInstanceState(left)
        const rightStatusState = mapInstanceState(right)
        const leftStateName = left.actors.states.find((state) => state.index === left.currentStepIndex)?.name
        const rightStateName = right.actors.states.find((state) => state.index === right.currentStepIndex)?.name

        leftValue = getStatusLabel(leftStatusState, (key) => t(key), leftStateName).toLowerCase()
        rightValue = getStatusLabel(rightStatusState, (key) => t(key), rightStateName).toLowerCase()
      }

      if (sort.key === 'updated') {
        leftValue = new Date(getTaskInstanceUpdatedAt(left)).getTime()
        rightValue = new Date(getTaskInstanceUpdatedAt(right)).getTime()
      }

      if (leftValue < rightValue) return sort.direction === 'asc' ? -1 : 1
      if (leftValue > rightValue) return sort.direction === 'asc' ? 1 : -1
      return 0
    })

    return sorted
  }, [t, titleByTemplateId])

  const participationInstances = useMemo(
    () => participationView === 'ahead' ? participationAheadInstances : participationCompletedInstances,
    [participationAheadInstances, participationCompletedInstances, participationView]
  )

  const sortedInstancesByView = useMemo<Record<MainTaskView, FormInstance[]>>(
    () => ({
      needsAction: sortInstances(needsMyAction, sortByView.needsAction),
      participation: sortInstances(participationInstances, sortByView.participation),
      submitted: sortInstances(startedByMe, sortByView.submitted),
      group: sortInstances(needsMyGroupAction, sortByView.group),
    }),
    [needsMyAction, needsMyGroupAction, participationInstances, sortByView, sortInstances, startedByMe]
  )

  const tabCounts = useMemo<Record<MainTaskView, number>>(
    () => ({
      needsAction: needsMyAction.length,
      participation: new Set([...participationAheadInstances, ...participationCompletedInstances].map(instance => instance.id)).size,
      submitted: startedByMe.length,
      group: needsMyGroupAction.length,
    }),
    [needsMyAction.length, needsMyGroupAction.length, participationAheadInstances, participationCompletedInstances, startedByMe.length]
  )

  const updateFilter = <K extends keyof TaskFilters,>(key: K, value: TaskFilters[K]) => {
    setSelectedMainTab(activeMainTab)
    setFilters((previousFilters) => ({
      ...previousFilters,
      [key]: value,
    }))
  }

  const updateDatePreset = (nextPreset: TaskFilters['datePreset']) => {
    setSelectedMainTab(activeMainTab)
    if (nextPreset === 'custom') setFiltersOpen(true)
    setFilters((previousFilters) => ({
      ...previousFilters,
      datePreset: nextPreset,
      dateFrom: nextPreset === 'custom' ? previousFilters.dateFrom : '',
      dateTo: nextPreset === 'custom' ? previousFilters.dateTo : '',
    }))
  }

  const createSortSetter = useCallback((view: MainTaskView): SortSetter => (
    (nextSort) => {
      setSortByView((previousState) => {
        const previousSort = previousState[view]
        const resolvedSort = typeof nextSort === 'function'
          ? nextSort(previousSort)
          : nextSort

        if (resolvedSort.key === previousSort.key && resolvedSort.direction === previousSort.direction) {
          return previousState
        }

        return {
          ...previousState,
          [view]: resolvedSort,
        }
      })
    }
  ), [])

  const resetFilters = () => {
    setFilters(DEFAULT_TASK_FILTERS)
    setSelectedMainTab(activeMainTab)
  }

  if (!context) {
    return <div className="alert alert-danger">{t('errors.contextNotAvailable')}</div>
  }

  const toggleSort = (key: SortKey, setSort: SortSetter) => {
    setSort((previousSort) => {
      if (previousSort.key === key) {
        return {
          key,
          direction: previousSort.direction === 'asc' ? 'desc' : 'asc',
        }
      }

      return {
        key,
        direction: key === 'updated' ? 'desc' : 'asc',
      }
    })
  }

  const ariaSort = (key: SortKey, sort: SortConfig): 'ascending' | 'descending' | undefined =>
    sort.key !== key ? undefined : sort.direction === 'asc' ? 'ascending' : 'descending'

  const renderSortIndicator = (key: SortKey, sort: SortConfig) => {
    if (sort.key !== key) {
      return <span aria-hidden="true" className="text-muted ms-1">&harr;</span>
    }

    if (sort.direction === 'asc') {
      return <span aria-hidden="true" className="ms-1">&uarr;</span>
    }

    return <span aria-hidden="true" className="ms-1">&darr;</span>
  }

  const renderInstanceTable = (
    instances: FormInstance[],
    emptyMessage: string,
    sort: SortConfig,
    setSort: SortSetter
  ) => {
    if (instances.length === 0) {
      return (
        <div className="task-page__empty" role="status">
          <h2>{t('tasks.emptyTitle')}</h2>
          {(hasActiveFilters || emptyMessage) && <p>{hasActiveFilters ? t('tasks.emptyFiltered') : emptyMessage}</p>}
          {hasActiveFilters && <button type="button" className="btn btn-outline-secondary" onClick={resetFilters}>{t('tasks.clearFilters')}</button>}
        </div>
      )
    }

    return (
      <div className="table-responsive">
        <table className="task-page__table table table-sm align-middle mb-0">
          <thead className="app-table-head">
            <tr>
              <th aria-sort={ariaSort('form', sort)}>
                <button
                  type="button"
                  className="btn btn-link btn-sm p-0 text-decoration-none"
                  onClick={() => toggleSort('form', setSort)}
                >
                  {t('tasks.formColumn')}
                  {renderSortIndicator('form', sort)}
                </button>
              </th>
              <th aria-sort={ariaSort('status', sort)}>
                <button
                  type="button"
                  className="btn btn-link btn-sm p-0 text-decoration-none"
                  onClick={() => toggleSort('status', setSort)}
                >
                  {t('tasks.statusColumn')}
                  {renderSortIndicator('status', sort)}
                </button>
              </th>
              <th aria-sort={ariaSort('updated', sort)}>
                <button
                  type="button"
                  className="btn btn-link btn-sm p-0 text-decoration-none"
                  onClick={() => toggleSort('updated', setSort)}
                >
                  {t('tasks.updatedColumn')}
                  {renderSortIndicator('updated', sort)}
                </button>
              </th>
              <th className="text-end">{t('tasks.actionColumn')}</th>
            </tr>
          </thead>
          <tbody>
            {instances.map((instance) => {
              const statusState = mapInstanceState(instance)
              const activeTemplateStateName = instance.actors.states.find(
                (state) => state.index === instance.currentStepIndex
              )?.name
              const title = getTaskInstanceTitle(instance, titleByTemplateId)

              return (
                <tr key={instance.id}>
                  <td>
                    <Link to={paths.instanceView(instance.id)} className="task-page__name">{title}</Link>
                  </td>
                  <td>
                    <StatusBadge tone={getStatusTone(statusState)}>
                      {getStatusLabel(statusState, (key) => t(key), activeTemplateStateName)}
                    </StatusBadge>
                  </td>
                  <td className="task-page__updated">{formatDateTime(getTaskInstanceUpdatedAt(instance), locale)}</td>
                  <td className="text-end">
                    <Link
                      to={paths.instanceView(instance.id)}
                      className="btn btn-sm btn-outline-primary"
                      aria-label={`${t('common.open')}: ${title}`}
                    >
                      {t('common.open')}
                    </Link>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    )
  }

  const activeInstances = sortedInstancesByView[activeMainTab]
  const activeSort = sortByView[activeMainTab]
  const activeSortSetter = createSortSetter(activeMainTab)
  const paginationKey = JSON.stringify([activeMainTab, participationView, deferredFilters, activeSort])
  const totalPages = Math.max(1, Math.ceil(activeInstances.length / PAGE_SIZE))
  const page = Math.min(pagination.key === paginationKey ? pagination.page : 0, totalPages - 1)
  const setPage = (nextPage: number) => setPagination({ key: paginationKey, page: Math.max(0, Math.min(nextPage, totalPages - 1)) })
  const pageInstances = activeInstances.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const activeEmptyMessage = (() => {
    if (activeMainTab === 'needsAction') {
      return ''
    }

    if (activeMainTab === 'group') {
      return t('tasks.emptyGroupPending')
    }

    if (activeMainTab === 'submitted') {
      return t('tasks.emptySubmitted')
    }

    return participationView === 'ahead'
      ? t('tasks.emptyParticipationAhead')
      : t('tasks.emptyParticipationCompleted')
  })()

  const mainTabs = [
    { key: 'needsAction' as const, label: t('tasks.needsMyAction') },
    { key: 'group' as const, label: t('tasks.groupActionRequired') },
    { key: 'participation' as const, label: t('tasks.participationTitle') },
    { key: 'submitted' as const, label: t('tasks.submittedByMe') },
  ]

  return (
    <div className="task-page">
      <header className="task-page__heading">
        <h1>{t('tasks.title')}</h1>
      </header>
      <section className="task-page__workspace" aria-label={t('tasks.title')}>
          <div className="task-page__navigation">
            <div className="task-page__main-tabs" role="tablist" aria-label={t('tasks.title')}>
              {mainTabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  id={`task-tab-${tab.key}`}
                  aria-controls="task-results"
                  tabIndex={activeMainTab === tab.key ? 0 : -1}
                  aria-selected={activeMainTab === tab.key}
                  className={`task-page__main-tab ${activeMainTab === tab.key ? 'is-active' : ''}`}
                  onClick={() => setSelectedMainTab(tab.key)}
                  onKeyDown={(event) => {
                    const index = mainTabs.findIndex((item) => item.key === tab.key)
                    const next = event.key === 'Home' ? 0 : event.key === 'End' ? mainTabs.length - 1
                      : event.key === 'ArrowRight' ? (index + 1) % mainTabs.length
                        : event.key === 'ArrowLeft' ? (index - 1 + mainTabs.length) % mainTabs.length : -1
                    if (next < 0) return
                    event.preventDefault()
                    setSelectedMainTab(mainTabs[next].key)
                    document.getElementById(`task-tab-${mainTabs[next].key}`)?.focus()
                  }}
                >
                  <span>{tab.label}</span>
                  <span className="badge task-page__main-tab-count">
                    {tabCounts[tab.key]}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div className="task-page__toolbar">
            <div className="task-page__search">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></svg>
              <input id="task-filter-title" type="search" aria-label={t('tasks.filterTitleLabel')}
                value={filters.titleQuery} placeholder={t('tasks.filterTitlePlaceholder')}
                onChange={(event) => updateFilter('titleQuery', event.target.value)} />
            </div>
            <div className="task-page__status" role="group" aria-label={t('tasks.filterStatusLabel')}>
              {statusOptions.map((option) => <button key={option.value} type="button"
                aria-pressed={filters.status === option.value}
                onClick={() => updateFilter('status', option.value as TaskFilters['status'])}>{option.label}</button>)}
            </div>
            <div className="task-page__period">
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4m10-4v4M3 11h18" /></svg>
              <AppSelect id="task-filter-period" value={filters.datePreset} ariaLabel={t('tasks.filterDateLabel')}
                options={datePresetOptions} onChange={(value) => updateDatePreset(value as TaskFilters['datePreset'])} />
            </div>
            <button type="button" className="task-page__filter-button" aria-expanded={filtersOpen}
              aria-controls="task-filter-details" onClick={() => setFiltersOpen(!filtersOpen)}>
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M4 7h16M4 17h16" /><circle cx="9" cy="7" r="2" fill="var(--app-input-bg)" /><circle cx="15" cy="17" r="2" fill="var(--app-input-bg)" /></svg>
              {t('tasks.refineFilters')}
              {(filters.actorQuery || filters.dateField !== 'updated' || isCustomDateRange) && <span className="task-page__filter-dot" />}
            </button>
          </div>
          {filtersOpen && <div className="task-page__filter-details" id="task-filter-details">
            <div className="task-page__detail-field">
              <label htmlFor="task-filter-actor">{t('tasks.filterActorLabel')}</label>
              <input id="task-filter-actor" type="search" className="form-control" value={filters.actorQuery}
                placeholder={t('tasks.filterActorPlaceholder')} onChange={(event) => updateFilter('actorQuery', event.target.value)} />
            </div>
            <div className="task-page__detail-field">
              <label htmlFor="task-filter-date-field">{t('tasks.filterDateFieldLabel')}</label>
              <AppSelect id="task-filter-date-field" value={filters.dateField} ariaLabel={t('tasks.filterDateFieldLabel')}
                options={dateFieldOptions} onChange={(value) => updateFilter('dateField', value as TaskFilters['dateField'])} />
            </div>
            <div className="task-page__detail-field">
              <DateRangePicker
                from={filters.dateFrom} to={filters.dateTo} initiallyOpen={isCustomDateRange && !filters.dateFrom}
                onChange={(dateFrom, dateTo) => {
                  setSelectedMainTab(activeMainTab)
                  setFilters((previous) => ({ ...previous, datePreset: 'custom', dateFrom, dateTo }))
                }} />
            </div>
          </div>}
          {hasActiveFilters && <div className="task-page__applied-filters" role="group" aria-label={t('tasks.activeFilters')}>
            <span>{t('tasks.activeFilters')}</span>
            {filters.titleQuery.trim() && <button type="button" onClick={() => updateFilter('titleQuery', '')}>{t('tasks.filterTitleLabel')}: {filters.titleQuery} <span aria-hidden="true">×</span></button>}
            {filters.actorQuery.trim() && <button type="button" onClick={() => updateFilter('actorQuery', '')}>{t('tasks.filterActorLabel')}: {filters.actorQuery} <span aria-hidden="true">×</span></button>}
            {filters.status !== 'all' && <button type="button" onClick={() => updateFilter('status', 'all')}>{statusOptions.find((option) => option.value === filters.status)?.label} <span aria-hidden="true">×</span></button>}
            {(filters.datePreset !== 'all' || filters.dateField !== 'updated') && <button type="button" onClick={() => {
              setSelectedMainTab(activeMainTab)
              setFilters((previous) => ({ ...previous, dateField: 'updated', datePreset: 'all', dateFrom: '', dateTo: '' }))
            }}>{dateFieldOptions.find((option) => option.value === filters.dateField)?.label}: {isCustomDateRange && (filters.dateFrom || filters.dateTo) ? `${filters.dateFrom || '…'} – ${filters.dateTo || '…'}` : datePresetOptions.find((option) => option.value === filters.datePreset)?.label} <span aria-hidden="true">×</span></button>}
            <button type="button" className="task-page__clear" onClick={resetFilters}>{t('tasks.clearFilters')}</button>
          </div>}
          <div className="task-page__results" id="task-results" role="tabpanel" aria-labelledby={`task-tab-${activeMainTab}`} aria-busy={isLoading}>
            <div className="task-page__results-heading">
            {activeMainTab === 'participation' && (
              <div className="task-page__participation-toggle" role="group" aria-label={t('tasks.participationTitle')}>
                <button
                  type="button"
                  aria-pressed={participationView === 'ahead'}
                  className={participationView === 'ahead' ? 'is-active' : ''}
                  onClick={() => setParticipationView('ahead')}
                >
                  {t('tasks.participationAhead')}
                  <span className="badge task-page__main-tab-count ms-2">{participationAheadInstances.length}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={participationView === 'completed'}
                  className={participationView === 'completed' ? 'is-active' : ''}
                  onClick={() => setParticipationView('completed')}
                >
                  {t('tasks.participationCompleted')}
                  <span className="badge task-page__main-tab-count ms-2">{participationCompletedInstances.length}</span>
                </button>
              </div>
            )}
              {!isLoading && !hasError && <span className="task-page__result-count">{t('tasks.resultCount', { count: activeInstances.length })}</span>}
            </div>

            {isLoading ? <div className="task-page__empty" role="status">{t('common.loading')}</div>
              : hasError ? <div className="task-page__empty" role="alert">
                <p>{t('errors.failedToLoadData')}</p>
                <button type="button" className="btn btn-outline-secondary" onClick={refresh}>{t('common.retry')}</button>
              </div> : renderInstanceTable(
              pageInstances,
              activeEmptyMessage,
              activeSort,
              activeSortSetter
            )}

            {!isLoading && !hasError && totalPages > 1 && (
              <nav className="mt-3" aria-label="Pagination">
                <ul className="pagination pagination-sm justify-content-center mb-0">
                  <li className={`page-item ${page === 0 ? 'disabled' : ''}`}>
                    <button
                      type="button"
                      className="page-link"
                      disabled={page === 0}
                      onClick={() => setPage(page - 1)}
                    >
                      &laquo; {t('common.previous')}
                    </button>
                  </li>
                  {Array.from({ length: totalPages }, (_, i) => (
                    <li key={i} className={`page-item ${i === page ? 'active' : ''}`}>
                      <button
                        type="button"
                        className="page-link"
                        onClick={() => setPage(i)}
                      >
                        {i + 1}
                      </button>
                    </li>
                  ))}
                  <li className={`page-item ${page >= totalPages - 1 ? 'disabled' : ''}`}>
                    <button
                      type="button"
                      className="page-link"
                      disabled={page >= totalPages - 1}
                      onClick={() => setPage(page + 1)}
                    >
                      {t('common.next')} &raquo;
                    </button>
                  </li>
                </ul>
              </nav>
            )}
          </div>
      </section>
    </div>
  )
}

export default TaskList
