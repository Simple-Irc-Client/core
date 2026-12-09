import { useTranslation } from 'react-i18next';
import { Lock, LockOpen } from 'lucide-react';

import { MessageColor } from '@/config/theme';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@shared/components/ui/tooltip';
import type { Message } from '@shared/types';

interface E2eeIndicatorProps {
  /** `outsideEncryption`: a plaintext message from the peer of an encrypted conversation */
  state: NonNullable<Message['e2ee']> | 'outsideEncryption';
}

const LABEL_KEYS: Record<E2eeIndicatorProps['state'], string> = {
  ok: 'e2ee.indicator.encrypted',
  decrypting: 'e2ee.indicator.decrypting',
  failed: 'e2ee.indicator.failed',
  outsideEncryption: 'e2ee.indicator.outsideEncryption',
};

/** A failed decryption or a message outside the encryption gets an open, error-coloured lock, so it isn't missed. */
const E2eeIndicator = ({ state }: E2eeIndicatorProps) => {
  const { t } = useTranslation();

  const failed = state === 'failed' || state === 'outsideEncryption';
  const Icon = failed ? LockOpen : Lock;
  const label = t(LABEL_KEYS[state]);

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Icon
            className="sic-msg-e2ee h-3 w-3 inline-block ml-1"
            style={{ color: failed ? MessageColor.error : state === 'ok' ? MessageColor.e2ee : MessageColor.time }}
            aria-label={label}
          />
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

export default E2eeIndicator;
