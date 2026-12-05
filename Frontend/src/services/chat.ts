import { api } from './api';

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

/**
 * Ask the legal assistant. The backend adds its own system prompt and calls the AI model,
 * so no API key is needed (or exposed) in the browser. System messages are not sent.
 */
export async function sendChat(messages: ChatMessage[]): Promise<string> {
  const conversation = messages
    .filter((m) => m.role !== 'system')
    .map(({ role, content }) => ({ role, content }));

  try {
    const response = await api.post<{ reply: string }>('/chat', { messages: conversation });
    return response.data.reply;
  } catch (error: any) {
    throw new Error(error.response?.data?.message || 'Failed to get a response from the assistant');
  }
}
