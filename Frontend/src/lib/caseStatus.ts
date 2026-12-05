// One place for how case statuses look, used by the case list, case page and dashboards.
export type CaseStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'processing' | 'disposed';

const STATUS_INFO: Record<CaseStatus, { label: string; className: string; help: string }> = {
  draft: { label: 'Draft', className: 'bg-slate-500/10 text-slate-600 border-slate-200', help: 'The lawyer is preparing the filing' },
  pending: { label: 'Filed', className: 'bg-yellow-500/10 text-yellow-700 border-yellow-200', help: 'Waiting for the court to review' },
  approved: { label: 'Admitted', className: 'bg-green-500/10 text-green-700 border-green-200', help: 'Accepted by the court' },
  processing: { label: 'In hearing', className: 'bg-blue-500/10 text-blue-700 border-blue-200', help: 'Hearings are under way' },
  rejected: { label: 'Rejected', className: 'bg-red-500/10 text-red-700 border-red-200', help: 'Not admitted by the court' },
  disposed: { label: 'Disposed', className: 'bg-gray-500/10 text-gray-700 border-gray-300', help: 'The case is closed' },
};

export const caseStatusInfo = (status?: string) =>
  STATUS_INFO[(status || 'pending').toLowerCase() as CaseStatus] ?? {
    label: status || 'Unknown',
    className: 'bg-gray-500/10 text-gray-600 border-gray-200',
    help: '',
  };

export const SEVERITY_LABELS: Record<string, string> = { high: 'High', medium: 'Medium', low: 'Low' };

export const DISPOSAL_OUTCOMES = [
  { value: 'allowed', label: 'Allowed' },
  { value: 'dismissed', label: 'Dismissed' },
  { value: 'withdrawn', label: 'Withdrawn' },
  { value: 'settled', label: 'Settled' },
] as const;
