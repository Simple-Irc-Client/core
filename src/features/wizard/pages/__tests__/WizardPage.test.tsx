import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WizardPage, { getTimeOfDayGradient } from '../WizardPage';
import * as settingsStore from '@features/settings/store/settings';
import * as wizardBackgroundFile from '../../wizardBackground';
import { type WizardBackground } from '../../wizardBackground';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

// Mock child components - paths are relative to the source file being imported
vi.mock('../../components/WizardNick', () => ({
  default: () => <div data-testid="wizard-nick">WizardPageNick</div>,
}));

vi.mock('../../components/WizardServer', () => ({
  default: () => <div data-testid="wizard-server">WizardPageServer</div>,
}));

vi.mock('../../components/WizardPassword', () => ({
  default: () => <div data-testid="wizard-password">WizardPagePassword</div>,
}));

vi.mock('../../components/WizardLoading', () => ({
  default: () => <div data-testid="wizard-loading">WizardPageLoading</div>,
}));

vi.mock('../../components/WizardChannelList', () => ({
  default: () => <div data-testid="wizard-channel-list">WizardPageChannelList</div>,
}));

const getContentDiv = (container: HTMLElement): HTMLElement => {
  // Root: div.relative.h-screen > [background div, content div]
  const root = container.firstChild as HTMLElement;
  return root.children[1] as HTMLElement;
};

describe('WizardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const setupMocks = (wizardStep: string, overrides: Record<string, unknown> = {}) => {
    vi.spyOn(settingsStore, 'useSettingsStore').mockImplementation(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (selector: any) => selector({ wizardStep, isWizardHintDismissed: true, ...overrides })
    );
  };

  describe('Step rendering', () => {
    it('should render WizardPageNick when step is "nick"', () => {
      setupMocks('nick');

      render(<WizardPage />);

      expect(screen.getByTestId('wizard-nick')).toBeInTheDocument();
      expect(screen.queryByTestId('wizard-server')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-password')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-loading')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-channel-list')).not.toBeInTheDocument();
    });

    it('should render WizardPageServer when step is "server"', () => {
      setupMocks('server');

      render(<WizardPage />);

      expect(screen.queryByTestId('wizard-nick')).not.toBeInTheDocument();
      expect(screen.getByTestId('wizard-server')).toBeInTheDocument();
      expect(screen.queryByTestId('wizard-password')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-loading')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-channel-list')).not.toBeInTheDocument();
    });

    it('should render WizardPagePassword when step is "password"', () => {
      setupMocks('password');

      render(<WizardPage />);

      expect(screen.queryByTestId('wizard-nick')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-server')).not.toBeInTheDocument();
      expect(screen.getByTestId('wizard-password')).toBeInTheDocument();
      expect(screen.queryByTestId('wizard-loading')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-channel-list')).not.toBeInTheDocument();
    });

    it('should render WizardPageLoading when step is "loading"', () => {
      setupMocks('loading');

      render(<WizardPage />);

      expect(screen.queryByTestId('wizard-nick')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-server')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-password')).not.toBeInTheDocument();
      expect(screen.getByTestId('wizard-loading')).toBeInTheDocument();
      expect(screen.queryByTestId('wizard-channel-list')).not.toBeInTheDocument();
    });

    it('should render WizardPageChannelList when step is "channels"', () => {
      setupMocks('channels');

      render(<WizardPage />);

      expect(screen.queryByTestId('wizard-nick')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-server')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-password')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-loading')).not.toBeInTheDocument();
      expect(screen.getByTestId('wizard-channel-list')).toBeInTheDocument();
    });

    it('should render nothing when step is unknown', () => {
      setupMocks('unknown');

      render(<WizardPage />);

      expect(screen.queryByTestId('wizard-nick')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-server')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-password')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-loading')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-channel-list')).not.toBeInTheDocument();
    });
  });

  describe('Layout classes', () => {
    it('should use max-w-screen-md class when step is "channels"', () => {
      setupMocks('channels');

      const { container } = render(<WizardPage />);

      const contentDiv = getContentDiv(container);
      expect(contentDiv).toHaveClass('max-w-screen-md');
      expect(contentDiv).not.toHaveClass('max-w-screen-sm');
    });

    it('should use max-w-screen-sm class when step is "nick"', () => {
      setupMocks('nick');

      const { container } = render(<WizardPage />);

      const contentDiv = getContentDiv(container);
      expect(contentDiv).toHaveClass('max-w-screen-sm');
      expect(contentDiv).not.toHaveClass('max-w-screen-md');
    });

    it('should use max-w-screen-sm class when step is "server"', () => {
      setupMocks('server');

      const { container } = render(<WizardPage />);

      const contentDiv = getContentDiv(container);
      expect(contentDiv).toHaveClass('max-w-screen-sm');
    });

    it('should use max-w-screen-sm class when step is "password"', () => {
      setupMocks('password');

      const { container } = render(<WizardPage />);

      const contentDiv = getContentDiv(container);
      expect(contentDiv).toHaveClass('max-w-screen-sm');
    });

    it('should use max-w-screen-sm class when step is "loading"', () => {
      setupMocks('loading');

      const { container } = render(<WizardPage />);

      const contentDiv = getContentDiv(container);
      expect(contentDiv).toHaveClass('max-w-screen-sm');
    });
  });

  describe('Step transitions', () => {
    it('should update displayed component when step changes', () => {
      setupMocks('nick');
      const { rerender } = render(<WizardPage />);

      expect(screen.getByTestId('wizard-nick')).toBeInTheDocument();

      // Change step to server
      setupMocks('server');
      rerender(<WizardPage />);

      expect(screen.queryByTestId('wizard-nick')).not.toBeInTheDocument();
      expect(screen.getByTestId('wizard-server')).toBeInTheDocument();
    });

    it('should update layout class when transitioning to channels step', () => {
      setupMocks('nick');
      const { container, rerender } = render(<WizardPage />);

      const contentDiv = getContentDiv(container);
      expect(contentDiv).toHaveClass('max-w-screen-sm');

      // Change step to channels
      setupMocks('channels');
      rerender(<WizardPage />);

      expect(contentDiv).toHaveClass('max-w-screen-md');
    });
  });

  describe('Wizard hint', () => {
    it('should show hint on nick step when not dismissed', () => {
      setupMocks('nick', { isWizardHintDismissed: false });

      render(<WizardPage />);

      expect(screen.getByText('wizard.hint.message')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'wizard.hint.dismiss' })).toBeInTheDocument();
    });

    it('should not show hint on nick step when dismissed', () => {
      setupMocks('nick', { isWizardHintDismissed: true });

      render(<WizardPage />);

      expect(screen.queryByText('wizard.hint.message')).not.toBeInTheDocument();
    });

    it('should not show hint on non-nick steps', () => {
      setupMocks('server', { isWizardHintDismissed: false });

      render(<WizardPage />);

      expect(screen.queryByText('wizard.hint.message')).not.toBeInTheDocument();
    });

    it('should call setWizardHintDismissed when dismiss button is clicked', async () => {
      const setWizardHintDismissedSpy = vi.spyOn(settingsStore, 'setWizardHintDismissed').mockImplementation(() => {});
      setupMocks('nick', { isWizardHintDismissed: false });

      render(<WizardPage />);

      await userEvent.click(screen.getByRole('button', { name: 'wizard.hint.dismiss' }));

      expect(setWizardHintDismissedSpy).toHaveBeenCalledOnce();
    });

    it('should keep a gap between the hint and the card when there is no room to centre the card', () => {
      setupMocks('nick', { isWizardHintDismissed: false });

      render(<WizardPage />);

      expect(screen.getByRole('status').parentElement).toHaveClass('gap-4');
    });

    it('should have accessible role="status" on hint container', () => {
      setupMocks('nick', { isWizardHintDismissed: false });

      render(<WizardPage />);

      expect(screen.getByRole('status')).toBeInTheDocument();
    });
  });

  describe('getTimeOfDayGradient', () => {
    // Day spans 06:00–17:59, night spans 18:00–05:59. Marker hue 155 (teal)
    // identifies the day gradient; hue 260 (navy) identifies the night gradient.
    const DAY_MARKER = '155';
    const NIGHT_MARKER = '260';

    const setHour = (hour: number) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 0, 1, hour, 0, 0));
    };

    beforeEach(() => {
      vi.useRealTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it.each([
      { hour: 6, label: 'start of day' },
      { hour: 12, label: 'midday' },
      { hour: 17, label: 'last hour of day' },
    ])('should return the day gradient at $hour:00 ($label) in light mode', ({ hour }) => {
      setHour(hour);
      const gradient = getTimeOfDayGradient(false);
      expect(gradient).toContain(DAY_MARKER);
      expect(gradient).not.toContain(NIGHT_MARKER);
    });

    it.each([
      { hour: 18, label: 'start of night' },
      { hour: 23, label: 'late night' },
      { hour: 0, label: 'midnight' },
      { hour: 5, label: 'last hour of night' },
    ])('should return the night gradient at $hour:00 ($label) in light mode', ({ hour }) => {
      setHour(hour);
      const gradient = getTimeOfDayGradient(false);
      expect(gradient).toContain(NIGHT_MARKER);
      expect(gradient).not.toContain(DAY_MARKER);
    });

    it('should return distinct dark-mode gradients for day and night', () => {
      setHour(12);
      const day = getTimeOfDayGradient(true);
      setHour(0);
      const night = getTimeOfDayGradient(true);

      expect(day).toContain(DAY_MARKER);
      expect(night).toContain(NIGHT_MARKER);
      expect(day).not.toBe(night);
    });

    it('should return darker gradients in dark mode than light mode', () => {
      setHour(12);
      // Day gradient starts at lightness 0.65 (light) vs 0.32 (dark).
      expect(getTimeOfDayGradient(false)).toContain('oklch(0.65');
      expect(getTimeOfDayGradient(true)).toContain('oklch(0.32');
    });

    it('should switch from day to night exactly at the 18:00 boundary', () => {
      setHour(17);
      expect(getTimeOfDayGradient(false)).toContain(DAY_MARKER);
      setHour(18);
      expect(getTimeOfDayGradient(false)).toContain(NIGHT_MARKER);
    });

    it('should switch from night to day exactly at the 06:00 boundary', () => {
      setHour(5);
      expect(getTimeOfDayGradient(false)).toContain(NIGHT_MARKER);
      setHour(6);
      expect(getTimeOfDayGradient(false)).toContain(DAY_MARKER);
    });
  });

  describe('Background', () => {
    const renderOver = (background: WizardBackground) => {
      vi.spyOn(wizardBackgroundFile, 'getWizardBackground').mockReturnValue(background);
      setupMocks('nick', { isWizardHintDismissed: false });
      return render(<WizardPage />);
    };
    const getCard = () => screen.getByTestId('wizard-nick').parentElement as HTMLElement;
    const getHint = () => screen.getByRole('status').firstElementChild as HTMLElement;

    afterEach(() => {
      vi.restoreAllMocks();
      document.documentElement.removeAttribute('data-transparent-page');
    });

    it('should put frosted cards over the gradient', () => {
      const { container } = renderOver({ kind: 'gradient' });

      // jsdom drops oklch() gradients from inline styles, so only the layer itself can be seen here
      expect(container.querySelector('[aria-hidden="true"]')).not.toBeEmptyDOMElement();
      expect(getCard()).toHaveClass('backdrop-blur-md');
      expect(getHint()).toHaveClass('backdrop-blur-sm');
    });

    it('should show the picture from the address under frosted cards', () => {
      const { container } = renderOver({ kind: 'image', url: 'https://example.com/bg.png' });

      expect(container.querySelector('img')).toHaveAttribute('src', 'https://example.com/bg.png');
      expect(getCard()).toHaveClass('backdrop-blur-md');
    });

    it.each(['plain', 'transparent'] as const)('should draw no background and solid cards when it is %s', (kind) => {
      const { container } = renderOver({ kind });

      expect(container.querySelector('[aria-hidden="true"]')).toBeEmptyDOMElement();
      expect(getCard()).toHaveClass('bg-background', 'border');
      expect(getCard()).not.toHaveClass('backdrop-blur-md');
      expect(getHint()).toHaveClass('bg-background', 'border');
    });

    it('should let the page underneath show through only while the wizard is shown', () => {
      const { unmount } = renderOver({ kind: 'transparent' });
      expect(document.documentElement).toHaveAttribute('data-transparent-page');

      unmount();

      expect(document.documentElement).not.toHaveAttribute('data-transparent-page');
    });

    it('should keep the page background with a plain background', () => {
      renderOver({ kind: 'plain' });

      expect(document.documentElement).not.toHaveAttribute('data-transparent-page');
    });
  });

  describe('Unhappy paths', () => {
    it('should render nothing when wizardStep is empty string', () => {
      setupMocks('');

      render(<WizardPage />);

      expect(screen.queryByTestId('wizard-nick')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-server')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-password')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-loading')).not.toBeInTheDocument();
      expect(screen.queryByTestId('wizard-channel-list')).not.toBeInTheDocument();
    });
  });
});
