import { api } from './api';

export interface HearingParticipant {
  _id: string;
  fullName: string;
  email?: string;
  role: 'judge' | 'lawyer' | 'litigant' | 'admin';
}

export interface Hearing {
  _id: string;
  title: string;
  case: { _id: string; caseNumber?: string; status?: string } | string;
  caseNumber?: string;
  scheduledAt: string;
  startTime?: string;
  durationMinutes: number;
  participants: HearingParticipant[];
  status: 'scheduled' | 'ongoing' | 'completed' | 'cancelled';
}

export interface JoinDetails {
  appId: string;
  channel: string;
  token: string;
  uid: string;
  displayName: string;
}

export interface ScheduleResult {
  meeting: Hearing;
  invitations: { sent: number; failed: number };
  /** Roles on the case that have no account yet, so they couldn't be invited */
  missingParticipants: string[];
}

// Online hearings. Participants always come from the case on the server.
export const meetingService = {
  schedule: async (data: { caseId: string; scheduledAt: string; startTime?: string; durationMinutes: number; title?: string }) => {
    const response = await api.post<ScheduleResult>('/meeting/schedule', data);
    return response.data;
  },

  /** My upcoming hearings, or every hearing on one case when caseId is given */
  list: async (params: { caseId?: string; includePast?: boolean } = {}) => {
    const response = await api.get<Hearing[]>('/meeting', { params });
    return response.data;
  },

  get: async (id: string) => {
    const response = await api.get<Hearing>(`/meeting/${id}`);
    return response.data;
  },

  join: async (id: string) => {
    const response = await api.post<JoinDetails>(`/meeting/${id}/join`);
    return response.data;
  },
};

/** Join opens 15 minutes before the start (the server enforces the same rule). */
export const canJoinNow = (hearing: Pick<Hearing, 'scheduledAt' | 'durationMinutes' | 'status'>) => {
  if (hearing.status === 'completed' || hearing.status === 'cancelled') return false;
  const start = new Date(hearing.scheduledAt).getTime();
  return Date.now() >= start - 15 * 60 * 1000 && Date.now() <= start + (hearing.durationMinutes + 120) * 60 * 1000;
};
