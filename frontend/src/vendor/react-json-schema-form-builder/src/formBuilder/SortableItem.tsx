// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import {
  createContext,
  ReactElement,
  ReactNode,
  useContext,
  useMemo,
} from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useI18n } from '../../../../i18n/useI18n';

interface SortableItemProps {
  id: string;
  children: ReactNode;
}

type HandleProps = Pick<
  ReturnType<typeof useSortable>,
  'attributes' | 'listeners' | 'setActivatorNodeRef'
>;

const HandleContext = createContext<HandleProps | null>(null);

export default function SortableItem({
  id,
  children,
}: SortableItemProps): ReactElement {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const handle = useMemo(
    () => ({ attributes, listeners, setActivatorNodeRef }),
    [attributes, listeners, setActivatorNodeRef],
  );

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div ref={setNodeRef} style={style}>
      <HandleContext value={handle}>{children}</HandleContext>
    </div>
  );
}

/**
 * Only the handle starts dragging. With the listeners on the whole item, the
 * space key would start a drag while typing in one of its inputs.
 */
export function DragHandle({ name }: { name: string }): ReactElement | null {
  const { t } = useI18n();
  const handle = useContext(HandleContext);
  if (!handle) return null;

  return (
    <button
      type='button'
      ref={handle.setActivatorNodeRef}
      {...handle.attributes}
      {...handle.listeners}
      className='form-builder__icon form-builder__handle'
      aria-label={`${t('formBuilder.dragElement')}: ${name}`}
      title={t('formBuilder.dragElement')}
    >
      <svg viewBox='0 0 16 16' width='16' height='16' fill='currentColor' aria-hidden='true'>
        {[3.5, 8, 12.5].map((y) => (
          <g key={y}>
            <circle cx='5.5' cy={y} r='1.2' />
            <circle cx='10.5' cy={y} r='1.2' />
          </g>
        ))}
      </svg>
    </button>
  );
}
