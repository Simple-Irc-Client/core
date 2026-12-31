import { useEffect, useRef, useCallback } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';

const MENU_HEIGHT = 160;
const MENU_WIDTH = 160;

const clampPosition = (position: { x: number; y: number }): { x: number; y: number } => {
  const x = Math.min(position.x, globalThis.innerWidth - MENU_WIDTH);
  const y = position.y > globalThis.innerHeight - MENU_HEIGHT
    ? position.y - MENU_HEIGHT
    : position.y;
  return { x: Math.max(0, x), y: Math.max(0, y) };
};

interface InputContextMenuProps {
  contextMenuPosition: { x: number; y: number } | null;
  hasSelection: boolean;
  hasContent: boolean;
  allSelected: boolean;
  canPaste: boolean;
  onClose: () => void;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onSelectAll: () => void;
}

export const InputContextMenu = ({ contextMenuPosition, hasSelection, hasContent, allSelected, canPaste, onClose, onCut, onCopy, onPaste, onSelectAll }: InputContextMenuProps) => {
  const { t } = useTranslation();
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);

  const items = [
    { label: t('contextmenu.input.cut'), action: onCut, disabled: !hasSelection },
    { label: t('contextmenu.input.copy'), action: onCopy, disabled: !hasSelection },
    { label: t('contextmenu.input.paste'), action: onPaste, disabled: !canPaste },
    { label: t('contextmenu.input.selectAll'), action: onSelectAll, disabled: !hasContent || allSelected, separatorBefore: true },
  ];
  const navigableIndices = items.map((_, i) => i).filter((i) => !items[i]?.disabled);

  const focusItem = useCallback((index: number) => {
    itemRefs.current[index]?.focus();
  }, []);

  useEffect(() => {
    if (contextMenuPosition === null) { return; }

    // Focus the container, not an item, so nothing looks pre-selected (like native menus)
    requestAnimationFrame(() => menuRef.current?.focus());

    const handleClickOutside = (e: MouseEvent): void => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleEscape = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') { onClose(); }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [contextMenuPosition, onClose]);

  if (contextMenuPosition === null) { return null; }

  const clamped = clampPosition(contextMenuPosition);

  const handle = (action: () => void) => () => {
    flushSync(() => onClose());
    action();
  };

  const handleMenuKeyDown = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) { return; }
    if (navigableIndices.length === 0) { return; }

    switch (e.key) {
      case 'ArrowDown':
      case 'Home':
        e.preventDefault();
        focusItem(navigableIndices[0] as number);
        break;
      case 'ArrowUp':
      case 'End':
        e.preventDefault();
        focusItem(navigableIndices.at(-1) as number);
        break;
    }
  };

  const handleItemKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (navigableIndices.length === 0) { return; }

    const moveFocus = (targetIdx: number | undefined) => {
      if (targetIdx !== undefined) { focusItem(targetIdx); }
    };

    switch (e.key) {
      case 'ArrowDown': {
        e.preventDefault();
        const currentPos = navigableIndices.indexOf(index);
        const nextPos = currentPos < navigableIndices.length - 1 ? currentPos + 1 : 0;
        moveFocus(navigableIndices[nextPos]);
        break;
      }
      case 'ArrowUp': {
        e.preventDefault();
        const currentPos = navigableIndices.indexOf(index);
        const prevPos = currentPos > 0 ? currentPos - 1 : navigableIndices.length - 1;
        moveFocus(navigableIndices[prevPos]);
        break;
      }
      case 'Home':
        e.preventDefault();
        moveFocus(navigableIndices[0]);
        break;
      case 'End':
        e.preventDefault();
        moveFocus(navigableIndices.at(-1));
        break;
      case 'Enter':
      case ' ': {
        e.preventDefault();
        const item = items[index];
        if (item && !item.disabled) {
          handle(item.action)();
        }
        break;
      }
    }
  };

  const itemClass = (disabled: boolean) =>
    `rounded-md px-3 py-2 text-sm cursor-default select-none outline-none transition-colors ${
      disabled
        ? 'opacity-50 pointer-events-none'
        : 'hover:bg-control-hover hover:text-foreground focus:bg-control-selected focus:text-foreground active:bg-control-pressed'
    }`;

  return (
    <div
      ref={menuRef}
      role="menu"
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
      onKeyDown={handleMenuKeyDown}
      className="fixed z-100 min-w-32 origin-top-left animate-in fade-in-0 zoom-in-95 rounded-lg border bg-surface-floating p-1.5 text-popover-foreground shadow-[var(--shadow-floating)] backdrop-blur-xl outline-none duration-150"
      style={{ left: `${clamped.x}px`, top: `${clamped.y}px` }}
    >
      {items.map((item, index) => (
        <div key={item.label}>
          {item.separatorBefore && <div className="-mx-1 my-1 h-px bg-border" />}
          <div
            ref={(el) => { itemRefs.current[index] = el; }}
            role="menuitem"
            tabIndex={item.disabled ? -1 : 0}
            aria-disabled={item.disabled || undefined}
            className={itemClass(item.disabled)}
            onClick={item.disabled ? undefined : handle(item.action)}
            onKeyDown={(e) => handleItemKeyDown(e, index)}
          >
            {item.label}
          </div>
        </div>
      ))}
    </div>
  );
};
