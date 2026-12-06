import { api } from './api';

export interface PracticeLocation {
  state: string;
  district: string;
}

export interface LawyerListing {
  _id: string;
  fullName: string;
  matchesDistrict: boolean;
  profile?: {
    specialization?: string[];
    practiceLocations?: PracticeLocation[];
    yearsOfExperience?: number;
    bio?: string;
  };
}

export type RequestStatus = 'pending' | 'accepted' | 'declined' | 'withdrawn' | 'expired';

interface PartyInfo {
  _id: string;
  fullName: string;
  /** Only present once the request is accepted */
  email?: string;
  profile?: { phoneNumber?: string; specialization?: string[] };
}

export interface CaseRequest {
  _id: string;
  category: string;
  subType?: string;
  state: string;
  district: string;
  summary: string;
  message?: string;
  status: RequestStatus;
  declineReason?: string;
  expiresAt: string;
  createdAt: string;
  efiledCase?: string;
  lawyer: PartyInfo | string;
  litigant: PartyInfo | string;
}

export interface NewCaseRequest {
  lawyerId: string;
  category: string;
  subType?: string;
  state: string;
  district: string;
  summary: string;
  message?: string;
}

export const lawyers = {
  search: async (params: { category: string; state: string; district?: string; page?: number }) => {
    const response = await api.get<{ lawyers: LawyerListing[]; pagination: { total: number; page: number; pages: number } }>('/lawyers', { params });
    return response.data;
  },
};

export const caseRequests = {
  create: async (data: NewCaseRequest) => (await api.post<CaseRequest>('/case-requests', data)).data,
  /** Requests I sent (litigant) or received (lawyer) */
  list: async (status?: RequestStatus) => (await api.get<CaseRequest[]>('/case-requests', { params: status ? { status } : {} })).data,
  accept: async (id: string) => (await api.put<{ request: CaseRequest; caseId: string }>(`/case-requests/${id}/accept`)).data,
  decline: async (id: string, reason?: string) => (await api.put<CaseRequest>(`/case-requests/${id}/decline`, { reason })).data,
  withdraw: async (id: string) => (await api.put<CaseRequest>(`/case-requests/${id}/withdraw`)).data,
};

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  pending: 'Waiting for reply',
  accepted: 'Accepted',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
  expired: 'Expired',
};
