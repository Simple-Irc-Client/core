import { create } from 'zustand';
import { type UserMode, type Message, type User, ChannelCategory } from '@shared/types';
import { devtools } from 'zustand/middleware';
import { activeSlice, updateActiveSlice, useActiveSlice, type NetworkSlices } from '@features/networks/store/networkSlices';
import { getCaseMapping, getCurrentChannelName, getCurrentNick, isSameName } from '@features/networks/store/networks';
import { useCurrentStore } from '@features/chat/store/current';
import { clearTyping, getChannel, setAddMessage } from '@features/channels/store/channels';
import { calculateMaxPermission } from '@/network/irc/helpers';
import { foldName, type CaseMapping } from '@shared/lib/caseMapping';

const MAX_USERS = 50_000;

// Folded nick -> position in `users`, rebuilt when `users` or CASEMAPPING changes, and carried over by updates that move
// no one: a linear scan per lookup or update made NAMES and WHO on a big channel quadratic
let indexedUsers: User[] | null = null;
let indexedMapping: CaseMapping | null = null;
let positionByNick = new Map<string, number>();

/** The active network's users */
export const useActiveUsers = <T>(selector: (slice: UsersSlice) => T): T => useActiveSlice(useUsersStore, selector);

const getAllUsers = (): User[] => activeSlice(useUsersStore.getState()).users;

const getPositions = (users: User[]): Map<string, number> => {
  const mapping = getCaseMapping();

  if (users !== indexedUsers || mapping !== indexedMapping) {
    positionByNick = new Map<string, number>();
    users.forEach((user, position) => {
      const key = foldName(user.nick, mapping);
      if (!positionByNick.has(key)) {
        positionByNick.set(key, position);
      }
    });
    indexedUsers = users;
    indexedMapping = mapping;
  }

  return positionByNick;
};

const findPosition = (users: User[], nick: string): number | undefined => getPositions(users).get(foldName(nick, getCaseMapping()));

/** `users` with one user replaced, or `users` itself when `update` changes nothing; the index carries over. */
const replaceUser = (users: User[], nick: string, update: (user: User) => User): User[] => {
  const position = findPosition(users, nick);
  const user = position === undefined ? undefined : users[position];
  if (position === undefined || user === undefined) {
    return users;
  }

  const updated = update(user);
  if (updated === user) {
    return users;
  }

  const replaced = users.slice();
  replaced[position] = updated;
  indexedUsers = replaced;
  return replaced;
};

/** `users` without the user at `position`; the index is rebuilt on the next lookup. */
const withoutUserAt = (users: User[], position: number): User[] => users.filter((_user, index) => index !== position);

/** An update that sets these fields, or none when they already hold these values. */
const assign = (changes: Partial<User>) => (user: User): User =>
  (Object.keys(changes) as (keyof User)[]).every((field) => user[field] === changes[field]) ? user : { ...user, ...changes };

// `localeCompare` reparses its options on every call
const nickCollator = new Intl.Collator();

let currentUsersSyncScheduled = false;

// Reads the current channel at call time, so a sync scheduled before a channel switch stays correct
export const flushCurrentUsers = (): void => {
  currentUsersSyncScheduled = false;
  useCurrentStore.getState().setUpdateUsers(getUsersFromChannelSortedByMode(getCurrentChannelName()));
};

// Microtask-batched: a burst of roster lines from one frame recomputes once, still before paint
const scheduleCurrentUsersSync = (): void => {
  if (currentUsersSyncScheduled) {
    return;
  }

  currentUsersSyncScheduled = true;
  queueMicrotask(() => {
    // A channel switch or a disconnect may have flushed it already
    if (currentUsersSyncScheduled) {
      flushCurrentUsers();
    }
  });
};

/** Metadata that arrives before JOIN (e.g. after QUIT+reconnect), keyed by folded nick */
export const pendingMetadata = new Map<string, Partial<User>>();

const metadataKey = (nick: string): string => foldName(nick, getCaseMapping());

export interface NamesUser {
  nick: string;
  ident: string;
  hostname: string;
  flags: string[];
  maxPermission: number;
}

/** One reply of a WHO we sent for a channel */
export interface WhoUser {
  nick: string;
  ident: string;
  hostname: string;
  channel: string;
  flags: string[];
  maxPermission: number;
  /** Empty when the server sent none */
  realname: string;
  /** Only "gone" is reported for sure: a reply without it leaves the away state as it was */
  isAway: boolean;
  /** WHOX only: null when not logged in, undefined when not asked for */
  account: string | null | undefined;
}

/** What a WHO reply says about someone already known */
const whoChanges = ({ ident, hostname, realname, isAway, account }: WhoUser): Partial<User> => ({
  ident,
  hostname,
  ...(realname !== '' && { realname }),
  ...(isAway && { away: true }),
  ...(account !== undefined && { account: account ?? undefined }),
});

interface UsersSlice {
  users: User[];
}

const NO_USERS: UsersSlice = { users: [] };

interface UsersStore extends NetworkSlices<UsersSlice> {
  setAddUser: (newUser: User) => void;
  setNamesUsers: (channelName: string, entries: NamesUser[]) => void;
  setWhoUsers: (entries: WhoUser[]) => void;
  setRemoveUser: (nick: string, channelName: string) => void;
  /** We left the channel: its whole roster goes, in one update */
  setLeaveChannel: (channelName: string) => void;
  setQuitUser: (nick: string) => void;
  setRenameUser: (from: string, to: string) => void;
  setJoinUser: (nick: string, channelName: string, flags?: string[], maxPermission?: number) => void;
  /** IRCv3 METADATA */
  setUserAvatar: (nick: string, avatar: string | undefined) => void;
  /** IRCv3 METADATA */
  setUserColor: (nick: string, color: string | undefined) => void;
  /** IRCv3 account-notify / account-tag */
  setUserAccount: (nick: string, account: string | null) => void;
  /** IRCv3 away-notify */
  setUserAway: (nick: string, away: boolean, reason?: string) => void;
  setUserHost: (nick: string, ident: string, hostname: string) => void;
  /** IRCv3 extended-join / SETNAME */
  setUserRealname: (nick: string, realname: string) => void;
  /** IRCv3 METADATA */
  setUserDisplayName: (nick: string, displayName: string | undefined) => void;
  /** IRCv3 METADATA */
  setUserStatus: (nick: string, status: string | undefined) => void;
  /** IRCv3 METADATA */
  setUserHomepage: (nick: string, homepage: string | undefined) => void;
  /** IRCv3 METADATA / draft/bot tag / WHOIS 335 / user mode +B */
  setUserBot: (nick: string, bot: boolean) => void;
  setUpdateUserFlag: (nick: string, channelName: string, plusMinus: string, newFlag: string, serverModes: UserMode[]) => void;
  setClearAll: () => void;
}

export const useUsersStore = create<UsersStore>()(
  devtools((set) => {
    const updateUser = (nick: string, update: (user: User) => User): void => {
      set((state) => updateActiveSlice(state, (slice) => {
        const users = replaceUser(slice.users, nick, update);
        return users === slice.users ? slice : { users };
      }));
    };

    return {
      byNetwork: {},
      emptySlice: NO_USERS,

      setAddUser: (newUser: User): void => {
        set((state) => updateActiveSlice(state, (slice) => ({
          users: [...slice.users, newUser],
        })));
      },
      setNamesUsers: (channelName: string, entries: NamesUser[]): void => {
        set((state) => updateActiveSlice(state, (slice) => {
          const mapping = getCaseMapping();
          const indexByNick = new Map(getPositions(slice.users));

          const users = [...slice.users];
          let changed = false;

          for (const entry of entries) {
            const key = foldName(entry.nick, mapping);
            const index = indexByNick.get(key);

            if (index === undefined) {
              if (users.length >= MAX_USERS) {
                continue;
              }
              const buffered = pendingMetadata.get(key);
              if (buffered !== undefined) {
                pendingMetadata.delete(key);
              }
              indexByNick.set(key, users.length);
              users.push({
                nick: entry.nick,
                ident: entry.ident,
                hostname: entry.hostname,
                flags: [],
                channels: [{ name: channelName, flags: entry.flags, maxPermission: entry.maxPermission }],
                ...buffered,
              });
              changed = true;
              continue;
            }

            const user = users[index];
            if (user === undefined) {
              continue;
            }

            const existingChannel = user.channels.find((channel) => isSameName(channel.name, channelName));
            if (existingChannel === undefined) {
              users[index] = { ...user, channels: [...user.channels, { name: channelName, flags: entry.flags, maxPermission: entry.maxPermission }] };
              changed = true;
            } else if (entry.flags.length > 0) {
              users[index] = {
                ...user,
                channels: user.channels.map((channel) =>
                  isSameName(channel.name, channelName) ? { ...channel, flags: entry.flags, maxPermission: entry.maxPermission } : channel,
                ),
              };
              changed = true;
            }
          }

          if (!changed) {
            return slice;
          }
          // Only appended to: the positions worked out above are the new index
          indexedUsers = users;
          positionByNick = indexByNick;
          return { users };
        }));
      },
      setWhoUsers: (entries: WhoUser[]): void => {
        set((state) => updateActiveSlice(state, (slice) => {
          const mapping = getCaseMapping();
          const indexByNick = new Map(getPositions(slice.users));
          const users = [...slice.users];

          for (const entry of entries) {
            const key = foldName(entry.nick, mapping);
            const index = indexByNick.get(key);
            const user = index === undefined ? undefined : users[index];

            if (index !== undefined && user !== undefined) {
              users[index] = assign(whoChanges(entry))(user);
              continue;
            }
            if (users.length >= MAX_USERS) {
              continue;
            }
            const buffered = pendingMetadata.get(key);
            pendingMetadata.delete(key);
            indexByNick.set(key, users.length);
            users.push({
              nick: entry.nick,
              ident: entry.ident,
              hostname: entry.hostname,
              flags: [],
              channels: [{ name: entry.channel, flags: entry.flags, maxPermission: entry.maxPermission }],
              ...whoChanges(entry),
              ...buffered,
            });
          }

          // Only appended to: the positions worked out above are the new index
          indexedUsers = users;
          positionByNick = indexByNick;
          return { users };
        }));
      },
      setRemoveUser: (nick: string, channelName: string): void => {
        set((state) => updateActiveSlice(state, (slice) => {
          const position = findPosition(slice.users, nick);
          const user = position === undefined ? undefined : slice.users[position];
          if (position === undefined || user === undefined) {
            return slice;
          }

          const channels = user.channels.filter((channel) => !isSameName(channel.name, channelName));
          if (channels.length === 0) {
            return { users: withoutUserAt(slice.users, position) };
          }
          return { users: replaceUser(slice.users, nick, (current) => ({ ...current, channels })) };
        }));
      },
      setLeaveChannel: (channelName: string): void => {
        set((state) => updateActiveSlice(state, (slice) => ({
          users: slice.users.flatMap((user) => {
            const channels = user.channels.filter((channel) => !isSameName(channel.name, channelName));
            if (channels.length === user.channels.length) {
              return [user];
            }
            return channels.length === 0 ? [] : [{ ...user, channels }];
          }),
        })));
      },
      setQuitUser: (nick: string): void => {
        set((state) => updateActiveSlice(state, (slice) => {
          const position = findPosition(slice.users, nick);
          return position === undefined ? slice : { users: withoutUserAt(slice.users, position) };
        }));
      },
      setRenameUser: (from: string, to: string): void => {
        set((state) => updateActiveSlice(state, (slice) => {
          const users = replaceUser(slice.users, from, (user) => ({ ...user, nick: to }));
          // The renamed user is indexed under another key now
          indexedUsers = null;
          return { users };
        }));
      },
      setJoinUser: (nick: string, channel: string, flags?: string[], maxPermission?: number): void => {
        updateUser(nick, (user) => {
          const existingChannel = user.channels.find((c) => isSameName(c.name, channel));
          if (existingChannel === undefined) {
            return { ...user, channels: [...user.channels, { name: channel, flags: flags ?? [], maxPermission: maxPermission ?? -1 }] };
          }
          if (flags === undefined || flags.length === 0) {
            return user;
          }
          return {
            ...user,
            channels: user.channels.map((c) =>
              isSameName(c.name, channel) ? { ...c, flags, maxPermission: maxPermission ?? c.maxPermission } : c,
            ),
          };
        });
      },
      setUserAvatar: (nick: string, avatar: string | undefined): void => updateUser(nick, assign({ avatar })),
      setUserColor: (nick: string, color: string | undefined): void => updateUser(nick, assign({ color })),
      setUserAccount: (nick: string, account: string | null): void => updateUser(nick, assign({ account: account ?? undefined })),
      setUserAway: (nick: string, away: boolean, reason?: string): void => updateUser(nick, assign({ away, awayReason: reason })),
      setUserHost: (nick: string, ident: string, hostname: string): void => updateUser(nick, assign({ ident, hostname })),
      setUserRealname: (nick: string, realname: string): void => updateUser(nick, assign({ realname })),
      setUserDisplayName: (nick: string, displayName: string | undefined): void => updateUser(nick, assign({ displayName })),
      setUserStatus: (nick: string, status: string | undefined): void => updateUser(nick, assign({ status })),
      setUserHomepage: (nick: string, homepage: string | undefined): void => updateUser(nick, assign({ homepage })),
      setUserBot: (nick: string, bot: boolean): void => updateUser(nick, assign({ bot })),
      setUpdateUserFlag: (nick: string, channelName: string, plusMinus: string, newFlag: string, serverModes: UserMode[]): void => {
        updateUser(nick, (user) => ({
          ...user,
          channels: user.channels.map((channel) => {
            if (!isSameName(channel.name, channelName)) {
              return channel;
            }
            const flags = plusMinus === '+' ? [...channel.flags, newFlag] : channel.flags.filter((flag) => flag !== newFlag);
            return { ...channel, flags, maxPermission: calculateMaxPermission(flags, serverModes) };
          }),
        }));
      },
      setClearAll: (): void => {
        set((state) => updateActiveSlice(state, () => ({
          users: [],
        })));
      },
    };
  }),
);

export const setAddUser = (newUser: User): void => {
  if (getHasUser(newUser.nick)) {
    const channel = newUser.channels[0];
    if (channel !== undefined) {
      setJoinUser(newUser.nick, channel.name);
    }
  } else {
    if (getAllUsers().length >= MAX_USERS) { return; }
    const buffered = pendingMetadata.get(metadataKey(newUser.nick));
    if (buffered) {
      useUsersStore.getState().setAddUser({ ...newUser, ...buffered });
      pendingMetadata.delete(metadataKey(newUser.nick));
    } else {
      useUsersStore.getState().setAddUser(newUser);
    }
  }

  syncCurrentChannelUsers(newUser.nick);
};

// One update per roster: adding nicks one by one was O(n²) on busy channels
export const setNamesUsers = (channelName: string, entries: NamesUser[]): void => {
  if (entries.length === 0) {
    return;
  }

  useUsersStore.getState().setNamesUsers(channelName, entries);

  // A roster can also name the peer of an open DM window, whose participant list is derived from the same users
  if (affectsCurrentView([channelName], entries.map((entry) => entry.nick))) {
    scheduleCurrentUsersSync();
  }
};

// One update per channel's WHO: a setter per reply field was quadratic on busy channels
export const setWhoUsers = (entries: WhoUser[]): void => {
  if (entries.length === 0) {
    return;
  }

  useUsersStore.getState().setWhoUsers(entries);

  const channels = [...new Set(entries.map((entry) => entry.channel))];
  if (affectsCurrentView(channels, entries.map((entry) => entry.nick))) {
    scheduleCurrentUsersSync();
  }
};

// Keyed by folded name so RPL_ENDOFNAMES finds it whatever casing the server echoes
const namesBuffer = new Map<string, { channelName: string; entries: NamesUser[] }>();

// Flush early so a server that never sends RPL_ENDOFNAMES can't strand the roster
const MAX_BUFFERED_NAMES = 1000;

// Lines are held until RPL_ENDOFNAMES; applying each one was quadratic on big channels
export const bufferNamesUsers = (channelName: string, entries: NamesUser[]): void => {
  if (entries.length === 0) {
    return;
  }

  const key = foldName(channelName, getCaseMapping());
  const buffered = namesBuffer.get(key);

  if (buffered === undefined) {
    namesBuffer.set(key, { channelName, entries: [...entries] });
  } else {
    for (const entry of entries) {
      buffered.entries.push(entry);
    }
  }

  if ((namesBuffer.get(key)?.entries.length ?? 0) >= MAX_BUFFERED_NAMES) {
    flushNamesUsers(channelName);
  }
};

/** On RPL_ENDOFNAMES, or the safety valve above */
export const flushNamesUsers = (channelName: string): void => {
  const key = foldName(channelName, getCaseMapping());
  const buffered = namesBuffer.get(key);

  if (buffered === undefined) {
    return;
  }

  namesBuffer.delete(key);
  // The name from the roster itself, not the one on the closing line
  setNamesUsers(buffered.channelName, buffered.entries);
};

export const setRemoveUser = (nick: string, channelName: string): void => {
  if (isSameName(nick, getCurrentNick())) {
    const usersFromChannel = getAllUsers().filter((user) => user.channels.some((channel) => isSameName(channel.name, channelName)));
    useUsersStore.getState().setLeaveChannel(channelName);
    for (const userFromChannel of usersFromChannel) {
      clearTyping(channelName, userFromChannel.nick);
    }
  } else {
    useUsersStore.getState().setRemoveUser(nick, channelName);
    clearTyping(channelName, nick);
  }

  if (isSameName(getCurrentChannelName(), channelName)) {
    scheduleCurrentUsersSync();
  }
};

export const setQuitUser = (nick: string, message: Omit<Message, 'target'>): void => {
  const channels = getUser(nick)?.channels ?? [];

  for (const channel of channels) {
    setAddMessage({ ...message, target: channel.name });
    clearTyping(channel.name, nick);
  }

  // An open DM window with the quitting user is not in their channel list - notify it too
  if (isPrivChannel(nick)) {
    setAddMessage({ ...message, target: nick });
    clearTyping(nick, nick);
  }

  useUsersStore.getState().setQuitUser(nick);

  if (affectsCurrentView(channels.map((channel) => channel.name), [nick])) {
    scheduleCurrentUsersSync();
  }
};

export const setRenameUser = (from: string, to: string): void => {
  useUsersStore.getState().setRenameUser(from, to);

  const channels = getUser(to)?.channels ?? [];

  for (const channel of channels) {
    clearTyping(channel.name, from);
  }

  if (affectsCurrentView(channels.map((channel) => channel.name), [from, to])) {
    scheduleCurrentUsersSync();
  }
};

export const getUser = (nick: string): User | undefined => {
  const users = getAllUsers();
  const position = findPosition(users, nick);
  return position === undefined ? undefined : users[position];
};

export const getUserChannels = (nick: string): string[] => {
  return getUser(nick)?.channels.map((channel) => channel.name) ?? [];
};

export const getHasUser = (nick: string): boolean => {
  return getUser(nick) !== undefined;
};

export const setJoinUser = (nick: string, channelName: string, flags?: string[], maxPermission?: number): void => {
  useUsersStore.getState().setJoinUser(nick, channelName, flags, maxPermission);

  if (isSameName(getCurrentChannelName(), channelName)) {
    scheduleCurrentUsersSync();
  }
};

const isPrivChannel = (channelName: string): boolean => {
  return getChannel(channelName)?.category === ChannelCategory.priv;
};

/** Whether changes to these users show in the open window: a channel they're on, or a DM they take part in (the peer or us) */
const affectsCurrentView = (channelNames: string[], nicks: string[]): boolean => {
  const currentChannelName = getCurrentChannelName();
  if (channelNames.some((name) => isSameName(name, currentChannelName))) {
    return true;
  }
  if (!isPrivChannel(currentChannelName)) {
    return false;
  }
  const myNick = getCurrentNick();
  return nicks.some((nick) => isSameName(nick, currentChannelName) || isSameName(nick, myNick));
};

const createStubUser = (nick: string): User => {
  return { nick, ident: '', hostname: '', flags: [], channels: [] };
};

/** A DM window always contains exactly the two participants: us and the peer the window is named after */
const getPrivParticipants = (privName: string): User[] => {
  const myNick = getCurrentNick();
  const nicks = isSameName(privName, myNick) ? [privName] : [myNick, privName];

  return nicks
    .filter((nick) => nick.length > 0)
    .map((nick) => getUser(nick) ?? createStubUser(nick))
    .sort((a: User, b: User) => a.nick.toLowerCase().localeCompare(b.nick.toLowerCase()));
};

export const getUsersFromChannelSortedByMode = (channelName: string): User[] => {
  if (isPrivChannel(channelName)) {
    return getPrivParticipants(channelName);
  }

  // Sort keys computed once per user, not per comparison
  const entries: { user: User; permission: number; sortKey: string }[] = [];

  for (const user of getAllUsers()) {
    const channel = user.channels.find((c) => isSameName(c.name, channelName));
    if (channel === undefined) {
      continue;
    }
    entries.push({ user, permission: channel.maxPermission, sortKey: user.nick.toLowerCase() });
  }

  entries.sort((a, b) => (a.permission === b.permission ? nickCollator.compare(a.sortKey, b.sortKey) : b.permission - a.permission));

  return entries.map((entry) => entry.user);
};

const syncCurrentChannelUsers = (nick: string): void => {
  const channels = getUser(nick)?.channels ?? [];

  if (affectsCurrentView(channels.map((channel) => channel.name), [nick])) {
    scheduleCurrentUsersSync();
  }
};

const bufferMetadata = (nick: string, data: Partial<User>): void => {
  const key = metadataKey(nick);
  const existing = pendingMetadata.get(key) ?? {};
  pendingMetadata.set(key, { ...existing, ...data });
};

export const setUserAvatar = (nick: string, avatar: string | undefined): void => {
  if (getHasUser(nick)) {
    useUsersStore.getState().setUserAvatar(nick, avatar);
    syncCurrentChannelUsers(nick);
  } else {
    bufferMetadata(nick, { avatar });
  }
};

export const setUserColor = (nick: string, color: string | undefined): void => {
  if (getHasUser(nick)) {
    useUsersStore.getState().setUserColor(nick, color);
    syncCurrentChannelUsers(nick);
  } else {
    bufferMetadata(nick, { color });
  }
};

export const setUserAccount = (nick: string, account: string | null): void => {
  if (getHasUser(nick)) {
    useUsersStore.getState().setUserAccount(nick, account);
  } else {
    bufferMetadata(nick, { account: account ?? undefined });
  }
};

export const setUserAway = (nick: string, away: boolean, reason?: string): void => {
  if (getHasUser(nick)) {
    useUsersStore.getState().setUserAway(nick, away, reason);
    syncCurrentChannelUsers(nick);
  } else {
    bufferMetadata(nick, { away, awayReason: reason });
  }
};

export const setUserHost = (nick: string, ident: string, hostname: string): void => {
  if (getHasUser(nick)) {
    useUsersStore.getState().setUserHost(nick, ident, hostname);
    syncCurrentChannelUsers(nick);
  } else {
    bufferMetadata(nick, { ident, hostname });
  }
};

export const setUserRealname = (nick: string, realname: string): void => {
  if (getHasUser(nick)) {
    useUsersStore.getState().setUserRealname(nick, realname);
  } else {
    bufferMetadata(nick, { realname });
  }
};

export const setUserDisplayName = (nick: string, displayName: string | undefined): void => {
  if (getHasUser(nick)) {
    useUsersStore.getState().setUserDisplayName(nick, displayName);
    syncCurrentChannelUsers(nick);
  } else {
    bufferMetadata(nick, { displayName });
  }
};

export const setUserStatus = (nick: string, status: string | undefined): void => {
  if (getHasUser(nick)) {
    useUsersStore.getState().setUserStatus(nick, status);
    syncCurrentChannelUsers(nick);
  } else {
    bufferMetadata(nick, { status });
  }
};

export const setUserHomepage = (nick: string, homepage: string | undefined): void => {
  if (getHasUser(nick)) {
    useUsersStore.getState().setUserHomepage(nick, homepage);
  } else {
    bufferMetadata(nick, { homepage });
  }
};

export const setUserBot = (nick: string, bot: boolean): void => {
  if (getHasUser(nick)) {
    useUsersStore.getState().setUserBot(nick, bot);
    syncCurrentChannelUsers(nick);
  } else {
    bufferMetadata(nick, { bot });
  }
};

export const setUpdateUserFlag = (nick: string, channelName: string, plusMinus: string, newFlag: string, serverModes: UserMode[]): void => {
  useUsersStore.getState().setUpdateUserFlag(nick, channelName, plusMinus, newFlag, serverModes);

  const currentChannelName = getCurrentChannelName();

  if (isSameName(channelName, currentChannelName)) {
    scheduleCurrentUsersSync();
  }
};

export const getCurrentUserChannelModes = (channelName: string): string[] => {
  const currentNick = getCurrentNick();
  const user = getUser(currentNick);
  const channel = user?.channels.find((ch) => isSameName(ch.name, channelName));
  return channel?.flags ?? [];
};

export const setUsersClearAll = (): void => {
  pendingMetadata.clear();
  // A roster half-received when the connection dropped belongs to the old session
  namesBuffer.clear();
  useUsersStore.getState().setClearAll();
};
