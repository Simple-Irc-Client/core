import { useTranslation } from 'react-i18next';

interface NewMessagesLineProps {
  fontSizeClass: string;
}

const NewMessagesLine = ({ fontSizeClass }: NewMessagesLineProps) => {
  const { t } = useTranslation();
  return (
    <div className={`sic-new-messages-line flex items-center gap-3 px-4 py-2 ${fontSizeClass}`} role="separator">
      <div className="sic-new-messages-line-rule flex-1 border-t border-destructive/60" />
      <span className="sic-new-messages-line-label text-xs font-medium text-destructive whitespace-nowrap">
        {t('main.chat.newMessages')}
      </span>
      <div className="sic-new-messages-line-rule flex-1 border-t border-destructive/60" />
    </div>
  );
};

export default NewMessagesLine;
