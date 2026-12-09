import { useEffect } from 'react';
import { Network } from './Network';
import { initScripts } from '@features/scripts/runtime/ScriptManager';

import './i18n';

import { DrawersProvider } from '@/providers/DrawersProvider';
import { ContextMenuProvider } from '@/providers/ContextMenuProvider';
import { ContextMenu } from '@/shared/components/ContextMenu';
import MainLayout from '@/layouts/MainLayout';
import ThemeStyleInjector from '@features/themes/components/ThemeStyleInjector';
import { useSettingsStore } from '@features/settings/store/settings';
import { handleNoContextMenu } from '@shared/components/GlobalInputContextMenu';

function App() {
  const isDarkMode = useSettingsStore((state) => state.isDarkMode);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkMode);
  }, [isDarkMode]);

  // Starts enabled user scripts once the scripts store rehydrates;
  // the QuickJS engine is only fetched if at least one script is enabled
  useEffect(() => {
    initScripts();
  }, []);

  return (
    // Must wrap ContextMenu too: React bubbles through the component tree, not Radix's portal DOM
    <div onContextMenu={handleNoContextMenu}>
      <DrawersProvider>
        <ContextMenuProvider>
          <ContextMenu />
          <ThemeStyleInjector />
          <Network />
          <MainLayout />
        </ContextMenuProvider>
      </DrawersProvider>
    </div>
  );
}

export default App;
