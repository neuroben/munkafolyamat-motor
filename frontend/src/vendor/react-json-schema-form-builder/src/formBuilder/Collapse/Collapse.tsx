// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import { FC, ReactNode, memo, useId } from 'react';
import { useI18n } from '../../../../../i18n/useI18n';
import { DragHandle } from '../SortableItem';

interface CollapseProps {
  isOpen: boolean;
  toggleCollapse: () => void;
  /** Name of the element, also used in the labels of its buttons. */
  title: string;
  /** Short facts about the element, shown after its name. */
  meta: string[];
  isRequired?: boolean;
  /** False for the single item of a list, which has no neighbours. */
  isMovable: boolean;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  children: ReactNode;
  'data-testid'?: string;
}

const Collapse: FC<CollapseProps> = (props) => {
  const { t } = useI18n();
  const bodyId = useId();
  const moves = [
    { label: t('formBuilder.moveElementUp'), run: props.onMoveUp, path: 'M8 13V3M4 7l4-4 4 4' },
    { label: t('formBuilder.moveElementDown'), run: props.onMoveDown, path: 'M8 3v10M4 9l4 4 4-4' },
  ];

  return (
    <div className='form-builder__item' data-testid={props['data-testid']}>
      <div className='form-builder__row'>
        {props.isMovable && <DragHandle name={props.title} />}
        <button
          type='button'
          className='form-builder__toggle'
          onClick={props.toggleCollapse}
          aria-expanded={props.isOpen}
          aria-controls={props.isOpen ? bodyId : undefined}
        >
          <svg
            className='form-builder__chevron'
            viewBox='0 0 16 16'
            width='14'
            height='14'
            fill='none'
            stroke='currentColor'
            strokeWidth='1.8'
            strokeLinecap='round'
            strokeLinejoin='round'
            aria-hidden='true'
          >
            <path d='M6 3.5 10.5 8 6 12.5' />
          </svg>
          <span className='form-builder__name'>{props.title}</span>
          <span className='form-builder__meta'>
            {props.meta.join(' · ')}
            {props.isRequired && (
              <span className='form-builder__required'>{t('formBuilder.required')}</span>
            )}
          </span>
        </button>
        {props.isMovable &&
          moves.map(({ label, run, path }) => (
            // aria-disabled keeps the focus on the button at the end of the list.
            <button
              key={label}
              type='button'
              className='form-builder__icon'
              onClick={run}
              aria-disabled={!run}
              aria-label={`${label}: ${props.title}`}
              title={label}
            >
              <svg
                viewBox='0 0 16 16'
                width='16'
                height='16'
                fill='none'
                stroke='currentColor'
                strokeWidth='1.6'
                strokeLinecap='round'
                strokeLinejoin='round'
                aria-hidden='true'
              >
                <path d={path} />
              </svg>
            </button>
          ))}
      </div>
      {props.isOpen && (
        <div id={bodyId} className='form-builder__body'>
          {props.children}
        </div>
      )}
    </div>
  );
};

export default memo(Collapse);
