// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import {
  memo,
  ReactElement,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import { useI18n } from '../../../../i18n/useI18n';
import type { ModLabels } from './types';

function Add({
  addElem,
  hidden,
  tooltipDescription,
  labels,
}: {
  addElem: (choice: string) => void;
  hidden?: boolean;
  tooltipDescription?: string;
  labels?: ModLabels;
}): ReactElement {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const [createChoice, setCreateChoice] = useState<'card' | 'section'>('card');
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleDocumentClick = (event: MouseEvent): void => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleDocumentClick);
    return () => document.removeEventListener('mousedown', handleDocumentClick);
  }, [isOpen]);

  const handleToggle = useCallback(() => {
    setIsOpen((previous) => !previous);
  }, []);

  const handleClose = useCallback(() => {
    setIsOpen(false);
  }, []);

  const handleChoiceChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      if (event.target.value === 'section') {
        setCreateChoice('section');
        return;
      }

      setCreateChoice('card');
    },
    [],
  );

  const handleCreate = useCallback(() => {
    addElem(createChoice);
    setIsOpen(false);
  }, [addElem, createChoice]);

  if (hidden) return <></>;

  return (
    <div
      ref={containerRef}
      className='position-relative d-flex align-items-center justify-content-center py-1 my-1'
    >
      <button
        type='button'
        className={`btn btn-sm rounded-circle ${isOpen ? 'btn-primary' : 'btn-outline-secondary'}`}
        aria-label={t('templateBuilder.createNewElementAria')}
        title={tooltipDescription || t('templateBuilder.addElementHere')}
        onClick={handleToggle}
        style={{ width: '32px', height: '32px', padding: 0, lineHeight: 1 }}
      >
        +
      </button>

      {isOpen && (
        <div
          className='card shadow-sm border position-absolute top-100 start-50 translate-middle-x mt-2'
          style={{ minWidth: '260px', zIndex: 20 }}
        >
          <div className='card-body p-3'>
            <h6 className='fw-bold mb-3'>{t('formBuilder.createNew')}</h6>

            <div className='d-flex flex-column gap-2'>
              <div className='form-check'>
                <input
                  id='create-card'
                  className='form-check-input'
                  type='radio'
                  name='builder-create-type'
                  value='card'
                  checked={createChoice === 'card'}
                  onChange={handleChoiceChange}
                />
                <label className='form-check-label' htmlFor='create-card'>
                  {labels?.addElementLabel ?? t('formBuilder.formElement')}
                </label>
              </div>

              <div className='form-check'>
                <input
                  id='create-section'
                  className='form-check-input'
                  type='radio'
                  name='builder-create-type'
                  value='section'
                  checked={createChoice === 'section'}
                  onChange={handleChoiceChange}
                />
                <label className='form-check-label' htmlFor='create-section'>
                  {labels?.addSectionLabel ?? t('formBuilder.formSection')}
                </label>
              </div>
            </div>

            <div className='d-flex justify-content-end gap-2 mt-3'>
              <button
                type='button'
                className='btn btn-sm btn-outline-secondary'
                onClick={handleClose}
              >
                {t('formBuilder.cancel')}
              </button>
              <button
                type='button'
                className='btn btn-sm btn-primary'
                onClick={handleCreate}
              >
                {t('formBuilder.create')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default memo(Add);
