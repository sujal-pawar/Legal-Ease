import { api } from './api';

export interface ChatMessage {
  _id: string;
  caseId: string;
  content: string;
  createdAt: string;
  sender: { _id: string; fullName: string; role: string };
  readBy: string[];
}

export interface Conversation {
  caseId: string;
  caseNumber: string;
  subject?: string;
  otherParty?: { _id: string; fullName: string };
  lastMessage: { content: string; createdAt: string; sender: string } | null;
  unread: number;
}

// History over REST; sending and live updates go over the socket (context/SocketContext.tsx)
export const messages = {
  history: async (caseId: string, before?: string) =>
    (await api.get<{ messages: ChatMessage[]; hasMore: boolean }>(`/messages/${caseId}`, { params: before ? { before } : {} })).data,
  conversations: async () => (await api.get<Conversation[]>('/messages/conversations')).data,
};
