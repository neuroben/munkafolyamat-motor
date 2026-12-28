// Modified for Munkafolyamat-motor. Original: @ginkgo-bioworks/react-json-schema-form-builder 4.1.0,
// Copyright 2020-2026 Ginkgo Bioworks, Inc., Apache License 2.0 (see the LICENSE file of this package).
import { ReactElement } from 'react';
import InfoTooltip from '../../../../components/InfoTooltip';

export default function TooltipComponent({
  text,
  inLink = false,
}: {
  text: string;
  /** Inside a link the link itself takes the focus. */
  inLink?: boolean;
}): ReactElement {
  if (!inLink) return <InfoTooltip text={text} />;

  return (
    <span title={text} aria-label={text} className='text-secondary fw-bold'>
      ?
    </span>
  );
}
