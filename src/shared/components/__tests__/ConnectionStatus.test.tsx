import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import ConnectionStatus from '../ConnectionStatus';
import { useSettingsStore } from '@features/settings/store/settings';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

describe('ConnectionStatus', () => {
  beforeEach(() => {
    useSettingsStore.setState({ isConnected: true });
  });

  it('stays hidden while connected', () => {
    const { container } = render(<ConnectionStatus />);

    expect(container).toBeEmptyDOMElement();
  });

  it('announces a disconnected connection with warning semantics', () => {
    useSettingsStore.setState({ isConnected: false });

    render(<ConnectionStatus />);

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('main.chat.notConnected');
    expect(status).toHaveClass('bg-status-warning/10', 'text-status-warning');
  });
});
