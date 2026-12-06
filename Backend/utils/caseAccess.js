// Who can see and change an e-filed case.
// Kept free of database calls so the rules can be unit-tested with plain objects.

// Compare two user references, whether they are ObjectIds, strings or populated documents.
const sameId = (a, b) => {
  if (!a || !b) return false;
  return String(a._id ?? a) === String(b._id ?? b);
};

// MongoDB filter for the cases a user is allowed to list.
const caseFilterFor = (user) => {
  switch (user.role) {
    case 'admin':
      return {};
    case 'judge':
      return { assignedJudge: user._id };
    case 'lawyer':
      return { $or: [{ assignedLawyer: user._id }, { filedBy: user._id }] };
    case 'litigant':
      return { $or: [{ litigantUser: user._id }, { filedBy: user._id }] };
    default:
      // Unknown role: match nothing rather than everything.
      return { _id: null };
  }
};

const canViewCase = (user, efiledCase) => {
  if (!user || !efiledCase) return false;
  switch (user.role) {
    case 'admin':
      return true;
    case 'judge':
      return sameId(efiledCase.assignedJudge, user);
    case 'lawyer':
      return sameId(efiledCase.assignedLawyer, user) || sameId(efiledCase.filedBy, user);
    case 'litigant':
      return sameId(efiledCase.litigantUser, user) || sameId(efiledCase.filedBy, user);
    default:
      return false;
  }
};

// Editing the filing details is only allowed before a judge has acted on the case.
const EDITABLE_STATUSES = ['draft', 'pending'];

const canEditCaseDetails = (user, efiledCase) => {
  if (!user || !efiledCase) return false;
  if (user.role === 'admin') return true;
  if (!EDITABLE_STATUSES.includes(efiledCase.status)) return false;
  if (user.role === 'lawyer') {
    return sameId(efiledCase.assignedLawyer, user) || sameId(efiledCase.filedBy, user);
  }
  if (user.role === 'litigant') {
    return sameId(efiledCase.filedBy, user);
  }
  return false;
};

const isAssignedJudge = (user, efiledCase) =>
  Boolean(user && efiledCase && user.role === 'judge' && sameId(efiledCase.assignedJudge, user));

module.exports = { sameId, caseFilterFor, canViewCase, canEditCaseDetails, isAssignedJudge };
