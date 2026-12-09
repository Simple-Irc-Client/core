import { create } from 'zustand';
import { type Message, type User } from '@shared/types';
import { devtools } from 'zustand/middleware';

export interface CurrentStore {
  topic: string;
  messages: Message[];
  users: User[];
  typing: string[];
  /** The first message the user hadn't seen when they came to the window: the new messages line goes above it */
  newMessagesFrom: string | undefined;

  setUpdateTopic: (topic: string) => void;
  setUpdateMessages: (messages: Message[]) => void;
  setUpdateUsers: (users: User[]) => void;
  setUpdateTyping: (typing: string[]) => void;
  setNewMessagesFrom: (messageId: string | undefined) => void;
  setClearAll: () => void;
}

export const useCurrentStore = create<CurrentStore>()(
  devtools((set) => ({
    topic: '',
    messages: [],
    users: [],
    typing: [],
    newMessagesFrom: undefined,

    setUpdateTopic: (topic: string): void => {
      set(() => ({
        topic,
      }));
    },
    setUpdateMessages: (messages: Message[]): void => {
      set(() => ({
        messages,
      }));
    },
    setUpdateUsers: (users: User[]): void => {
      set(() => ({
        users,
      }));
    },
    setUpdateTyping: (typing: string[]): void => {
      set(() => ({
        typing,
      }));
    },
    setNewMessagesFrom: (newMessagesFrom: string | undefined): void => {
      set(() => ({
        newMessagesFrom,
      }));
    },
    setClearAll: (): void => {
      set(() => ({
        topic: '',
        messages: [],
        users: [],
        typing: [],
        newMessagesFrom: undefined,
      }));
    },
  })),
);

export const setCurrentClearAll = (): void => {
  useCurrentStore.getState().setClearAll();
};
