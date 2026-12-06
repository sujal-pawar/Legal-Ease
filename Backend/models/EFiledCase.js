const mongoose = require('mongoose');
const { CATEGORY_KEYS } = require('../constants/caseCategories');
const { nextCaseNumber } = require('../utils/caseNumber');

// Draft cases are created when a lawyer accepts a litigant's request (see routes/caseRequests.js).
// The lawyer fills in the filing details later, so those fields are only required once filed.
const requiredUnlessDraft = function requiredUnlessDraft() {
  return this.status !== 'draft';
};
// Inside the nested `litigant` / `case` objects `this` is still the case document
const filingField = (type) => ({ type, required: requiredUnlessDraft });

const CASE_STATUSES = ['draft', 'pending', 'approved', 'rejected', 'processing', 'disposed'];
const DISPOSAL_OUTCOMES = ['allowed', 'dismissed', 'withdrawn', 'settled'];
const SEVERITY_PRIORITY = { high: 3, medium: 2, low: 1 };

const userRef = { type: mongoose.Schema.Types.ObjectId, ref: 'User' };

const eFiledCaseSchema = new mongoose.Schema({
  // Litigant Information
  litigant: {
    name: filingField(String),
    mobileNumber: filingField(String),
    aadharNumber: filingField(String),
    address: filingField(String),
    state: filingField(String),
    district: filingField(String)
  },

  // Case Information
  case: {
    courtType: filingField(String),
    caseType: filingField(String),
    causeOfAction: filingField(String),
    dateOfAction: filingField(Date),
    subject: filingField(String),
    valuation: filingField(String),
    causeAgainstWhom: filingField(String),
    actDetails: filingField(String),
    sectionDetails: filingField(String),
    relief: filingField(String)
  },

  // Shared category list (constants/caseCategories.js), used for filtering and lawyer matching
  category: {
    type: String,
    enum: [...CATEGORY_KEYS, null]
  },
  subType: String,

  // draft -> pending -> approved -> processing -> disposed, or pending -> rejected
  status: {
    type: String,
    enum: CASE_STATUSES,
    default: 'pending'
  },
  filingDate: {
    type: Date,
    default: Date.now
  },
  severity: {
    type: String,
    enum: ['high', 'medium', 'low']
  },
  // Numeric form of severity so lists can be sorted by it (set automatically)
  priority: {
    type: Number,
    default: 0
  },
  hearingType: {
    type: String,
    enum: ['online', 'offline']
  },
  caseNumber: {
    type: String,
    unique: true,
    sparse: true
  },
  assignedJudge: userRef,
  assignedLawyer: userRef,
  // The user who submitted the filing. Always set on create; older cases get it from
  // scripts/migrate_plan1.js. Not marked required so un-migrated cases can still be saved.
  filedBy: { ...userRef, index: true },
  // The litigant's own account, when they have one (they filed it, or were linked later).
  // `litigant` above only holds their details as text.
  litigantUser: { ...userRef, index: true },

  // Set on drafts created from a litigant's request (routes/caseRequests.js): what the litigant
  // asked for, and when they filled in their own details for the lawyer
  intake: {
    summary: String,
    message: String,
    requestedAt: Date,
    litigantDetailsAt: Date
  },

  // The next hearing the judge has fixed
  nextHearing: {
    date: Date,
    hearingType: { type: String, enum: ['online', 'offline'] },
    meeting: { type: mongoose.Schema.Types.ObjectId, ref: 'Meeting' }
  },
  // Hearings that have happened, oldest first
  hearings: [{
    date: Date,
    hearingType: { type: String, enum: ['online', 'offline'] },
    meeting: { type: mongoose.Schema.Types.ObjectId, ref: 'Meeting' },
    outcome: String,
    summary: String,
    recordedBy: userRef
  }],
  // Private to the assigned judge (removed from every other user's responses)
  judgeNotes: [{
    text: { type: String, maxlength: 2000 },
    createdBy: userRef,
    createdAt: { type: Date, default: Date.now }
  }],
  // Short labels for the judge's own filtering, e.g. "urgent". Judges only.
  tags: [{ type: String, maxlength: 30 }],
  judgment: {
    publicId: String,
    mimeType: String,
    size: Number,
    summary: String,
    deliveredAt: Date,
    uploadedBy: userRef
  },
  disposal: {
    date: Date,
    outcome: { type: String, enum: DISPOSAL_OUTCOMES },
    summary: String
  },

  documents: [{
    title: String,
    // Cloudinary id of the private file. Open it via GET /api/efiled-cases/:id/documents/:docId/url
    publicId: String,
    mimeType: String,
    size: Number,
    // Only set on documents added before real uploads existed (those links never worked)
    fileUrl: String,
    uploadedBy: userRef,
    uploadedAt: {
      type: Date,
      default: Date.now
    }
  }],
  timeline: [{
    action: String,
    description: String,
    performedBy: userRef,
    date: {
      type: Date,
      default: Date.now
    }
  }]
}, {
  timestamps: true
});

eFiledCaseSchema.index({ assignedJudge: 1 });
eFiledCaseSchema.index({ assignedLawyer: 1 });
eFiledCaseSchema.index({ priority: -1, filingDate: -1 });
eFiledCaseSchema.index({ 'nextHearing.date': 1 });

// Add text index for search functionality
eFiledCaseSchema.index({
  'litigant.name': 'text',
  'case.subject': 'text',
  'case.caseType': 'text',
  'case.causeOfAction': 'text'
});

eFiledCaseSchema.pre('save', async function(next) {
  this.priority = SEVERITY_PRIORITY[this.severity] || 0;

  // Drafts get a case number only when they are actually filed.
  // Numbers come from an atomic per-year counter (utils/caseNumber.js), so two filings
  // at the same moment can't get the same number.
  if (!this.caseNumber && this.status !== 'draft') {
    try {
      this.caseNumber = await nextCaseNumber(this.constructor);
    } catch (error) {
      return next(error);
    }
  }
  next();
});

const EFiledCase = mongoose.model('EFiledCase', eFiledCaseSchema);

module.exports = EFiledCase;
module.exports.CASE_STATUSES = CASE_STATUSES;
module.exports.DISPOSAL_OUTCOMES = DISPOSAL_OUTCOMES;
module.exports.SEVERITY_PRIORITY = SEVERITY_PRIORITY;
