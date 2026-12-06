import axios from 'axios';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

export const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Add auth token to requests if it exists
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Handle response errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const isLoginRequest = String(error.config?.url ?? '').includes('/auth/login');
    // 401: bad or expired token. 403 ACCOUNT_NOT_ACTIVE: the account was suspended or deactivated.
    // (Login itself returns ACCOUNT_NOT_ACTIVE for unapproved accounts; the form shows that message.)
    if (status === 401 || (status === 403 && error.response?.data?.code === 'ACCOUNT_NOT_ACTIVE' && !isLoginRequest)) {
      localStorage.removeItem('token');
      window.location.href = '/auth';
    }
    return Promise.reject(error);
  }
);

interface RegisterData {
  email: string;
  password: string;
  fullName: string;
  role: string;
  profile?: {
    phoneNumber?: string;
    address?: string;
    courtId?: string;
    jurisdiction?: string[];
    barNumber?: string;
    specialization?: string[];
    yearsOfExperience?: number;
    practiceLocations?: { state: string; district: string }[];
    bio?: string;
  };
}

export const auth = {
  login: async (email: string, password: string) => {
    try {
      const response = await api.post('/auth/login', { email, password });
      return response.data;
    } catch (error: any) {
      console.error('API login error:', error.response || error);
      if (error.response?.data?.message) {
        throw new Error(error.response.data.message);
      }
      throw error;
    }
  },
  
  register: async (userData: RegisterData) => {
    try {
      const response = await api.post('/auth/register', userData);
      return response.data;
    } catch (error: any) {
      console.error('API register error:', error.response || error);
      if (error.response?.data?.message) {
        throw new Error(error.response.data.message);
      }
      throw error;
    }
  },
  
  getCurrentUser: async () => {
    try {
      const response = await api.get('/auth/me');
      return response.data;
    } catch (error: any) {
      console.error('API getCurrentUser error:', error.response || error);
      if (error.response?.data?.message) {
        throw new Error(error.response.data.message);
      }
      throw error;
    }
  },

  getLawyers: async () => {
    try {
      const response = await api.get('/auth/lawyers');
      return response.data;
    } catch (error: any) {
      console.error('API getLawyers error:', error.response || error);
      throw error;
    }
  },
};

// Analytics API functions
export const analytics = {
  getDashboard: async () => {
    try {
      const response = await api.get('/analytics/dashboard');
      return response.data;
    } catch (error: any) {
      console.error('API getDashboard error:', error.response || error);
      throw error;
    }
  },

  getCourtPerformance: async (period = '30d') => {
    try {
      const response = await api.get(`/analytics/court-performance?period=${period}`);
      return response.data;
    } catch (error: any) {
      console.error('API getCourtPerformance error:', error.response || error);
      throw error;
    }
  },

  getCaseTrends: async (start?: string, end?: string) => {
    try {
      const params = new URLSearchParams();
      if (start) params.append('start', start);
      if (end) params.append('end', end);
      const response = await api.get(`/analytics/case-trends?${params.toString()}`);
      return response.data;
    } catch (error: any) {
      console.error('API getCaseTrends error:', error.response || error);
      throw error;
    }
  },

  getUserStats: async () => {
    try {
      const response = await api.get('/analytics/user-stats');
      return response.data;
    } catch (error: any) {
      console.error('API getUserStats error:', error.response || error);
      throw error;
    }
  },
};

// Cases API functions
export interface CaseListParams {
  status?: string;
  search?: string;
  category?: string;
  severity?: string;
  /** Judges only */
  tag?: string;
  sort?: 'filingDate' | 'priority' | 'nextHearing';
  page?: number;
  limit?: number;
  /** Admin only: pass false to list cases that have no judge yet */
  assigned?: boolean;
}

export const cases = {
  getCases: async (params: CaseListParams = {}) => {
    try {
      const response = await api.get('/efiled-cases', { params });
      return response.data;
    } catch (error: any) {
      console.error('API getCases error:', error.response || error);
      throw error;
    }
  },

  getCaseById: async (id: string) => {
    try {
      const response = await api.get(`/efiled-cases/${id}`);
      return response.data;
    } catch (error: any) {
      console.error('API getCaseById error:', error.response || error);
      throw error;
    }
  },

  createCase: async (caseData: any) => {
    try {
      const response = await api.post('/efiled-cases', caseData);
      return response.data;
    } catch (error: any) {
      console.error('API createCase error:', error.response || error);
      throw error;
    }
  },

  updateCase: async (id: string, caseData: any) => {
    try {
      const response = await api.put(`/efiled-cases/${id}`, caseData);
      return response.data;
    } catch (error: any) {
      console.error('API updateCase error:', error.response || error);
      throw error;
    }
  },

  /** Upload a file (PDF, DOCX, JPG or PNG, max 10 MB). Returns the updated case. */
  addDocument: async (id: string, file: File, options: { title?: string; onProgress?: (percent: number) => void } = {}) => {
    const form = new FormData();
    form.append('file', file);
    if (options.title) form.append('title', options.title);
    // axios sees FormData and lets the browser set the multipart Content-Type (with its boundary)
    const response = await api.post(`/efiled-cases/${id}/documents`, form, {
      onUploadProgress: (e) => {
        if (options.onProgress && e.total) options.onProgress(Math.round((e.loaded / e.total) * 100));
      },
    });
    return response.data;
  },

  /** A signed link to open one document; it expires after a few minutes, so fetch it on click. */
  getDocumentUrl: async (id: string, docId: string): Promise<string> => {
    const response = await api.get<{ url: string }>(`/efiled-cases/${id}/documents/${docId}/url`);
    return response.data.url;
  },

  /** Litigant fills in their own details on a draft their lawyer is preparing */
  saveLitigantDetails: async (id: string, data: { name: string; mobileNumber: string; aadharNumber: string; address: string; state: string; district: string }) =>
    (await api.put(`/efiled-cases/${id}/litigant-details`, data)).data,

  /** Lawyer files a draft case (created when they accepted a litigant's request) */
  submitDraft: async (id: string, data: { litigant: any; case: any; category?: string; subType?: string }) =>
    (await api.put(`/efiled-cases/${id}/submit`, data)).data,

  // ---- Assigned judge only ----
  setNextHearing: async (id: string, data: { date: string; hearingType: 'online' | 'offline'; durationMinutes?: number; note?: string; lastOutcome?: string; lastSummary?: string }) =>
    (await api.put(`/efiled-cases/${id}/next-hearing`, data)).data,
  dispose: async (id: string, data: { outcome: string; summary?: string }) =>
    (await api.put(`/efiled-cases/${id}/dispose`, data)).data,
  uploadJudgment: async (id: string, file: File, summary?: string) => {
    const form = new FormData();
    form.append('file', file);
    if (summary) form.append('summary', summary);
    return (await api.post(`/efiled-cases/${id}/judgment`, form)).data;
  },
  addNote: async (id: string, text: string) =>
    (await api.post<{ judgeNotes: any[] }>(`/efiled-cases/${id}/notes`, { text })).data.judgeNotes,
  deleteNote: async (id: string, noteId: string) =>
    (await api.delete<{ judgeNotes: any[] }>(`/efiled-cases/${id}/notes/${noteId}`)).data.judgeNotes,
  setTags: async (id: string, tags: string[]) =>
    (await api.put<{ tags: string[] }>(`/efiled-cases/${id}/tags`, { tags })).data.tags,

  /** Signed link to the judgment (expires after a few minutes) */
  getJudgmentUrl: async (id: string): Promise<string> =>
    (await api.get<{ url: string }>(`/efiled-cases/${id}/judgment/url`)).data.url,

  assignJudge: async (id: string, judgeId: string) => {
    const response = await api.put(`/efiled-cases/${id}/assign-judge`, { judgeId });
    return response.data;
  },

  performAction: async (id: string, actionData: any) => {
    try {
      const response = await api.put(`/efiled-cases/${id}/action`, actionData);
      return response.data;
    } catch (error: any) {
      console.error('API performAction error:', error.response || error);
      throw error;
    }
  },
};

// Meetings API functions
export type UserStatus = 'active' | 'inactive' | 'pending' | 'suspended';

export interface UserSummary {
  _id: string;
  fullName: string;
  email: string;
  role: 'judge' | 'lawyer' | 'litigant' | 'admin';
  status: UserStatus;
  createdAt?: string;
  profile?: {
    barNumber?: string;
    courtId?: string;
    jurisdiction?: string[];
    specialization?: string[];
    practiceLocations?: { state: string; district: string }[];
    bio?: string;
    yearsOfExperience?: number;
  };
}

// User management (list and setStatus are admin-only)
export const users = {
  list: async (params: { role?: string; status?: UserStatus } = {}): Promise<UserSummary[]> => {
    const response = await api.get('/users', { params });
    return response.data;
  },

  /** Update your own profile (lawyers: specialization, practiceLocations, bio) */
  updateProfile: async (id: string, data: { fullName?: string; profile?: Record<string, unknown> }) =>
    (await api.put(`/users/${id}`, data)).data,

  setStatus: async (id: string, status: UserStatus): Promise<UserSummary> => {
    const response = await api.put(`/users/${id}/status`, { status });
    return response.data;
  },
};
