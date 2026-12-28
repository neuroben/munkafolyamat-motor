import { ReactElement, useState } from 'react';
import { createPortal } from 'react-dom';
import ConfirmDialog from '../../../../components/ConfirmDialog';
import { useI18n } from '../../../../i18n/useI18n';
import FBCheckbox from './FBCheckbox';

interface ElementActionsProps {
  title: string;
  /** A saved element has permission rules too, so its deletion is confirmed. */
  isSaved: boolean;
  isRequired: boolean;
  /** Missing for the item of a list, where it would have no effect. */
  onRequiredToggle?: () => void;
  onOpenSettings: () => void;
  onDelete?: () => void;
}

/** The bottom row of an open element. */
export default function ElementActions({
  title,
  isSaved,
  isRequired,
  onRequiredToggle,
  onOpenSettings,
  onDelete,
}: ElementActionsProps): ReactElement {
  const { t } = useI18n();
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);

  return (
    <div className='form-builder__actions'>
      {onRequiredToggle && (
        <FBCheckbox
          onChangeValue={onRequiredToggle}
          isChecked={isRequired}
          label={t('formBuilder.required')}
        />
      )}
      <button type='button' className='btn btn-link btn-sm ms-auto' onClick={onOpenSettings}>
        {t('formBuilder.additionalSettings')}
      </button>
      <button
        type='button'
        className='btn btn-link btn-sm app-flow__danger'
        aria-label={`${t('formBuilder.delete')}: ${title}`}
        onClick={() => (isSaved ? setIsDeleteOpen(true) : onDelete?.())}
      >
        {t('formBuilder.delete')}
      </button>
      {isDeleteOpen &&
        createPortal(
          <ConfirmDialog
            title={t('formBuilder.deleteElementTitle')}
            confirmLabel={t('formBuilder.delete')}
            onConfirm={() => onDelete?.()}
            onClose={() => setIsDeleteOpen(false)}
          >
            <p className='mb-0'>{t('formBuilder.deleteElementConfirm', { name: title })}</p>
            <p className='text-muted mt-2 mb-0'>{t('formBuilder.deleteElementConsequence')}</p>
          </ConfirmDialog>,
          document.body,
        )}
    </div>
  );
}
