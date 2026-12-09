import { useState } from 'react';
import { Button } from '@shared/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@shared/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@shared/components/ui/popover';
import { Input } from '@shared/components/ui/input';
import { useTranslation } from 'react-i18next';
import { type Server, type ConnectionType, servers, serverIcons } from '@/network/irc/servers';
import { getWizardNick, setWizardStep } from '@features/settings/store/settings';
import { ircConnect } from '@/network/irc/network';
import { formatHostPort, splitHostPort, toUrlHost } from '@/network/irc/hostPort';
import { Check, ChevronsUpDown } from 'lucide-react';
import { cn } from '@shared/lib/utils';
import { activateNetwork, getCurrentNick, setIsConnecting, useActiveSession } from '@features/networks/store/networks';

const POPULAR_NETWORKS = new Set(['Libera.Chat', 'OFTC', 'EFnet', 'IRCNet', 'Rizon', 'QuakeNet', 'UnderNet']);

const ServerIcon = ({ server }: { server: Server }) => {
  const svg = serverIcons[server.network];
  if (!svg) { return null; }

  const dataUri = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  return <img src={dataUri} alt="" className="w-4 h-4" />;
};

const WizardServer = () => {
  const { t } = useTranslation();

  const savedServer = useActiveSession((session) => session.server);
  const savedKnownServer = savedServer ? servers.find((s) => s.network === savedServer.network) : undefined;
  const savedIsCustom = savedServer != null && savedKnownServer == null;

  const [formServer, setFormServer] = useState<Server | undefined>(savedKnownServer);
  const [open, setOpen] = useState(false);
  const [isCustom, setIsCustom] = useState(savedIsCustom);
  const savedCustomAddress = savedIsCustom ? splitHostPort(savedServer.servers[0] ?? '') : undefined;
  const [customHost, setCustomHost] = useState(savedCustomAddress?.host ?? '');
  const [customPort, setCustomPort] = useState(savedCustomAddress?.port?.toString() ?? '6667');
  const [connectionType, setConnectionType] = useState<ConnectionType>(savedServer?.connectionType ?? 'backend');
  const [serverPassword, setServerPassword] = useState(savedServer?.serverPassword ?? '');

  const popularServers = servers.filter((s) => POPULAR_NETWORKS.has(s.network));
  const otherServers = servers.filter((s) => !POPULAR_NETWORKS.has(s.network));

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    handleClick();
  };

  const handleClick = (): void => {
    let serverToConnect: Server | undefined;

    if (isCustom && customHost) {
      const hostWithPort = customPort && customPort !== '6667' ? formatHostPort(customHost, customPort) : customHost;
      serverToConnect = {
        connectionType,
        default: 0,
        encoding: 'utf8',
        network: customHost,
        serverPassword: serverPassword || undefined,
        servers: [hostWithPort],
        tls: connectionType === 'websocket', // Default to TLS for WebSocket connections
        websocketUrl: connectionType === 'websocket' ? `wss://${toUrlHost(customHost)}${customPort && customPort !== '443' ? `:${customPort}` : ''}/` : undefined,
      };
    } else {
      serverToConnect = formServer;
    }

    if (serverToConnect !== undefined) {
      activateNetwork(serverToConnect, getWizardNick());

      // A bouncer is always a custom server: its account is asked for before connecting
      if (isCustom) {
        setWizardStep('bouncer');
        return;
      }

      const nick = getCurrentNick();

      ircConnect(serverToConnect, nick);

      setIsConnecting(true);

      setWizardStep('loading');
    }
  };

  const handleSelectServer = (server: Server) => {
    setFormServer(server);
    setIsCustom(false);
    setOpen(false);
  };

  const handleCustomToggle = () => {
    setIsCustom(true);
    setFormServer(undefined);
  };

  const isValid = isCustom ? customHost.length > 0 : formServer !== undefined;

  return (
    <>
      <h1 className="text-2xl font-semibold text-center">{t('wizard.server.title')}</h1>
      <p className="text-muted-foreground text-center mt-2">{t('wizard.server.subtitle')}</p>
      <form className="mt-8 flex flex-col items-center" onSubmit={handleSubmit}>
        <div className="w-75 mb-4">
          <p className="text-sm text-muted-foreground mb-2">{t('wizard.server.popular')}</p>
          <div className="flex flex-wrap gap-2">
            {popularServers.map((server) => (
              <Button
                key={server.network}
                type="button"
                variant={formServer?.network === server.network && !isCustom ? 'default' : 'outline'}
                size="sm"
                onClick={() => handleSelectServer(server)}
                className="gap-2"
              >
                <ServerIcon server={server} />
                {server.network}
              </Button>
            ))}
          </div>
        </div>

        <div className="w-75 mb-4">
          <p className="text-sm text-muted-foreground mb-2">{t('wizard.server.all')}</p>
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between">
                {formServer && !isCustom ? formServer.network : t('wizard.server.server')}
                <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-75 p-0">
              <Command>
                <CommandInput placeholder={t('wizard.server.server')} />
                <CommandList>
                  <CommandEmpty>{t('wizard.server.message.no.options')}</CommandEmpty>
                  <CommandGroup heading={t('wizard.server.popular')}>
                    {popularServers.map((server) => (
                      <CommandItem key={server.network} value={server.network} onSelect={() => handleSelectServer(server)}>
                        <Check className={cn('mr-2 h-4 w-4', formServer?.network === server.network && !isCustom ? 'opacity-100' : 'opacity-0')} />
                        <ServerIcon server={server} />
                        <span className="ml-2">{server.network}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                  <CommandGroup heading={t('wizard.server.other')}>
                    {otherServers.map((server) => (
                      <CommandItem key={server.network} value={server.network} onSelect={() => handleSelectServer(server)}>
                        <Check className={cn('mr-2 h-4 w-4', formServer?.network === server.network && !isCustom ? 'opacity-100' : 'opacity-0')} />
                        <ServerIcon server={server} />
                        <span className="ml-2">{server.network}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        </div>

        <div className="w-75 mb-4">
          <p className="text-sm text-muted-foreground mb-2">{t('wizard.server.custom')}</p>
          <div className="flex gap-2">
            <Input
              placeholder={t('wizard.server.host')}
              aria-label={t('wizard.server.host')}
              value={customHost}
              onChange={(e) => {
                setCustomHost(e.target.value);
                if (e.target.value) {
                  handleCustomToggle();
                } else {
                  setIsCustom(false);
                }
              }}
              className={cn('flex-1', customHost && 'bg-white')}
            />
            <Input placeholder={t('wizard.server.port')} aria-label={t('wizard.server.port')} value={customPort} onChange={(e) => setCustomPort(e.target.value)} className={cn('w-20', customPort && 'bg-white')} />
          </div>
        </div>

        {isCustom && (
          <>
            <div className="w-75 mb-4">
              <p className="text-sm text-muted-foreground mb-2">{t('wizard.server.connectionType')}</p>
              <div className="flex gap-2">
                <Button type="button" variant={connectionType === 'backend' ? 'default' : 'outline'} size="sm" onClick={() => setConnectionType('backend')} className="flex-1" aria-pressed={connectionType === 'backend'}>
                  {t('wizard.server.connectionType.backend')}
                </Button>
                <Button type="button" variant={connectionType === 'websocket' ? 'default' : 'outline'} size="sm" onClick={() => setConnectionType('websocket')} className="flex-1" aria-pressed={connectionType === 'websocket'}>
                  {t('wizard.server.connectionType.websocket')}
                </Button>
              </div>
            </div>
            <div className="w-75 mb-4">
              <p className="text-sm text-muted-foreground mb-2">{t('wizard.server.password')}</p>
              <Input
                type="password"
                placeholder={t('wizard.server.password.placeholder')}
                aria-label={t('wizard.server.password')}
                value={serverPassword}
                onChange={(e) => setServerPassword(e.target.value)}
                autoComplete="off"
                className={cn(serverPassword && 'bg-white')}
              />
            </div>
          </>
        )}

        <Button type="submit" className="w-75 mt-4 mb-4" disabled={!isValid}>
          {t('wizard.server.button.next')}
        </Button>
      </form>
    </>
  );
};

export default WizardServer;
