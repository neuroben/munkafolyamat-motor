import type { ArrayFieldItemTemplateProps, ArrayFieldTemplateProps, FieldPathId } from '@rjsf/utils'
import { buttonId, getUiOptions } from '@rjsf/utils'
import { useI18n } from '../i18n/useI18n'

const Icon = ({ path }: { path: string }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={path} />
  </svg>
)

/** The positions of the list items around a field, counted from one. */
const getItemNumbers = (fieldPathId: FieldPathId): number[] =>
  fieldPathId.path.filter((part): part is number => typeof part === 'number').map((position) => position + 1)

/** A list the user can extend: its title, the items and one button to add another. */
export const FormList = ({
  title, schema, uiSchema, fieldPathId, items, canAdd, disabled, readonly, required, optionalDataControl, onAddClick, registry,
}: ArrayFieldTemplateProps) => {
  const { t } = useI18n()
  const options = getUiOptions(uiSchema)
  const { ArrayFieldTitleTemplate: Title, ArrayFieldDescriptionTemplate: Description } = registry.templates
  const isLocked = Boolean(disabled || readonly)
  const listTitle = options.title || title
  const shared = { fieldPathId, schema, uiSchema, registry }

  return (
    <div className={getItemNumbers(fieldPathId).length > 0 ? 'form-list form-list--nested' : 'form-list'}>
      <Title {...shared} title={listTitle && required ? `${listTitle}*` : listTitle} required={required} optionalDataControl={isLocked ? undefined : optionalDataControl} />
      <Description {...shared} description={options.description || schema.description} />
      {items.length > 0 && <div className="form-list__items">{items}</div>}
      {items.length === 0 && isLocked && <p className="text-muted mb-0">{t('formList.empty')}</p>}
      {canAdd && !isLocked && (
        <button
          type="button"
          id={buttonId(fieldPathId, 'add')}
          className="btn btn-outline-primary btn-sm form-list__add"
          onClick={onAddClick}
        >
          <Icon path="M12 5v14M5 12h14" /> {listTitle ? t('formList.addTo', { list: listTitle }) : t('formList.add')}
        </button>
      )}
    </div>
  )
}

/** An item with its own fields has a numbered head; a single value shares its row with the buttons. */
export const FormListItem = ({ children, buttonsProps, schema, totalItems }: ArrayFieldItemTemplateProps) => {
  const { t } = useI18n()
  const { disabled, readonly, fieldPathId, hasMoveUp, hasMoveDown, hasRemove, onMoveUpItem, onMoveDownItem, onRemoveItem } = buttonsProps
  const isLocked = Boolean(disabled || readonly)
  const isSingleValue = schema.type !== 'object'
  const itemName = t('formList.itemName', { number: getItemNumbers(fieldPathId).join('.') })

  const actions = !isLocked && (
    <div className="form-list__actions">
      {(hasMoveUp || hasMoveDown) && totalItems > 1 && (
        <div className="btn-group">
          <button
            type="button"
            id={buttonId(fieldPathId, 'moveUp')}
            className="btn btn-outline-secondary btn-sm"
            title={t('formList.moveUp')}
            aria-label={`${t('formList.moveUp')}: ${itemName}`}
            disabled={!hasMoveUp}
            onClick={onMoveUpItem}
          >
            <Icon path="M12 19V5M6 11l6-6 6 6" />
          </button>
          <button
            type="button"
            id={buttonId(fieldPathId, 'moveDown')}
            className="btn btn-outline-secondary btn-sm"
            title={t('formList.moveDown')}
            aria-label={`${t('formList.moveDown')}: ${itemName}`}
            disabled={!hasMoveDown}
            onClick={onMoveDownItem}
          >
            <Icon path="M12 5v14M6 13l6 6 6-6" />
          </button>
        </div>
      )}
      {hasRemove && (
        <button
          type="button"
          id={buttonId(fieldPathId, 'remove')}
          className="btn btn-link btn-sm app-flow__danger"
          aria-label={`${t('common.delete')}: ${itemName}`}
          onClick={onRemoveItem}
        >
          {t('common.delete')}
        </button>
      )}
    </div>
  )

  if (isSingleValue) {
    return (
      <div className="form-list__item form-list__item--single">
        <div className="form-list__fields">{children}</div>
        {actions}
      </div>
    )
  }

  return (
    <div className="form-list__item" role="group" aria-label={itemName}>
      <div className="form-list__head">
        <span className="form-list__number">{itemName}</span>
        {actions}
      </div>
      <div className="form-list__fields">{children}</div>
    </div>
  )
}
