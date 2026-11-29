import api from '@/api/http'
import { unpack } from './resultEnvelope'
import { isChatExecutionStatus, type ChatSession, type ChatSessionActivity } from '@/types/chat'

const CHAT_ACTIVITY_TIMEOUT_MS = 2500

/**
 * Validates one session row.
 *
 * `active` locks input only when this is the selected conversation, while any active row keeps the
 * shared Board protected and drives background-completion polling. A missing flag would read as
 * `undefined` → falsy → idle, hiding work and unlocking the Board while the server is still writing.
 * So an incomplete row is an error, not a default.
 */
const validateChatSession = (value: unknown, context: string): ChatSession => {
  const session = value as Partial<ChatSession> | null;
  if (!session
      || typeof session.id !== 'string' || !session.id
      || typeof session.userId !== 'number' || !Number.isFinite(session.userId)
      // `title` is nullable on the DTO, and an omitted field carries the same information as an
      // explicit null — rejecting only the absent form would throw away the whole session list over
      // one untitled row.
      || (session.title !== null && session.title !== undefined && typeof session.title !== 'string')
      || typeof session.updatedAt !== 'string'
      || typeof session.active !== 'boolean'
      || (session.latestTerminalMessageId !== null
        && (typeof session.latestTerminalMessageId !== 'number'
          || !Number.isSafeInteger(session.latestTerminalMessageId)
          || session.latestTerminalMessageId <= 0))
      || (session.latestExecutionStatus !== null
        && !isChatExecutionStatus(session.latestExecutionStatus))
      || typeof session.hasUnreadUpdate !== 'boolean'
      || ((session.latestTerminalMessageId == null) !== (session.latestExecutionStatus == null))
      || (session.hasUnreadUpdate && session.latestTerminalMessageId == null)) {
    throw new Error(`${context} is incomplete`);
  }
  return session as ChatSession;
}

export const getSessionList = async (): Promise<ChatSession[]> => {
  const response = await api.get<any>('/chat/sessions');
  const sessions = unpack<unknown>(response);
  if (!Array.isArray(sessions)) {
    throw new Error('Chat session list response is incomplete');
  }
  return sessions.map((session, index) =>
    validateChatSession(session, `Chat session list row ${index}`));
}

export const createSession = async (signal?: AbortSignal): Promise<ChatSession> => {
  const response = await api.post<any>('/chat/sessions', null, { signal });
  return validateChatSession(unpack<unknown>(response), 'Created chat session');
}

export const markSessionTerminalSeen = async (
    sessionId: string,
    terminalMessageId: number
): Promise<void> => {
  if (!Number.isSafeInteger(terminalMessageId) || terminalMessageId <= 0) {
    throw new Error('Terminal message id must be a positive safe integer');
  }
  await api.post(
    `/chat/sessions/${encodeURIComponent(sessionId)}/seen`,
    { terminalMessageId }
  );
}

export const requestSessionStop = async (
    sessionId: string,
    turnId?: string,
    authToken?: string | null
): Promise<void> => {
  await api.post(
    `/chat/sessions/${sessionId}/stop`,
    { turnId: turnId?.trim() || null },
    {
      timeout: CHAT_ACTIVITY_TIMEOUT_MS,
      ...(authToken ? { headers: { Authorization: `Bearer ${authToken}` } } : {})
    }
  );
}

export const deleteSession = async (sessionId: string): Promise<void> => {
  await api.delete(`/chat/sessions/${sessionId}`);
}

export const getSessionActivity = async (
    sessionId: string,
    options: { timeoutMs?: number; signal?: AbortSignal } = {}
): Promise<ChatSessionActivity> => {
  const response = await api.get<any>(`/chat/sessions/${sessionId}/activity`, {
    timeout: options.timeoutMs ?? CHAT_ACTIVITY_TIMEOUT_MS,
    signal: options.signal
  });
  const activity = unpack<ChatSessionActivity>(response);
  if (!activity || activity.sessionId !== sessionId || typeof activity.active !== 'boolean') {
    throw new Error('Chat session activity response is incomplete');
  }
  return activity;
}
