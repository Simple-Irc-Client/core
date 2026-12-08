import { vi } from 'vitest';
import { type CurrentStore } from '@features/chat/store/current';

/** The current window's store for a component test: an empty window unless overridden */
export const currentStoreState = (overrides: Partial<CurrentStore> = {}): CurrentStore => ({
  topic: '',
  messages: [],
  users: [],
  typing: [],
  newMessagesFrom: undefined,
  setUpdateTopic: vi.fn(),
  setUpdateMessages: vi.fn(),
  setUpdateUsers: vi.fn(),
  setUpdateTyping: vi.fn(),
  setNewMessagesFrom: vi.fn(),
  setClearAll: vi.fn(),
  ...overrides,
});
