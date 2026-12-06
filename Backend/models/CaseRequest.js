const mongoose = require('mongoose');
const { CATEGORY_KEYS } = require('../constants/caseCategories');

// A litigant asking a lawyer to take their case. When the lawyer accepts, a draft EFiledCase is created.
const caseRequestSchema = new mongoose.Schema({
  litigant: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  lawyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  category: { type: String, enum: CATEGORY_KEYS, required: true },
  subType: String,
  state: { type: String, required: true },
  district: { type: String, required: true, trim: true },
  // Short description of the facts. The lawyer sees this before deciding.
  summary: { type: String, required: true, maxlength: 2000 },
  // Note to the lawyer
  message: { type: String, maxlength: 1000 },
  status: {
    type: String,
    enum: ['pending', 'accepted', 'declined', 'withdrawn', 'expired'],
    default: 'pending'
  },
  declineReason: { type: String, maxlength: 500 },
  expiresAt: { type: Date, required: true },
  respondedAt: Date,
  efiledCase: { type: mongoose.Schema.Types.ObjectId, ref: 'EFiledCase' }
}, {
  timestamps: true
});

caseRequestSchema.index({ litigant: 1, status: 1 });
caseRequestSchema.index({ lawyer: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('CaseRequest', caseRequestSchema);
