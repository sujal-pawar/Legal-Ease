const mongoose = require('mongoose');

// An online hearing for one case. The Agora video channel is the meeting's own _id.
const meetingSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true
  },
  case: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'EFiledCase',
    required: true,
    index: true
  },
  // Copied from the case for display (emails, lists)
  caseNumber: {
    type: String
  },
  // Full date and time of the hearing
  scheduledAt: {
    type: Date,
    required: true
  },
  // Time as the judge entered it (e.g. "14:30"), for display
  startTime: {
    type: String
  },
  durationMinutes: {
    type: Number,
    min: 15,
    max: 480,
    default: 60
  },
  // Everyone who may join: the judge, the lawyer and the litigant on the case
  participants: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  // Kept because the collection has a unique index on it; always set to the meeting id
  meetingLink: {
    type: String,
    unique: true,
    sparse: true
  },
  status: {
    type: String,
    enum: ['scheduled', 'ongoing', 'completed', 'cancelled'],
    default: 'scheduled'
  },
  recordings: [{
    url: String,
    createdAt: Date
  }],
  notes: [{
    content: String,
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    createdAt: {
      type: Date,
      default: Date.now
    }
  }]
}, {
  timestamps: true
});

meetingSchema.index({ participants: 1, scheduledAt: 1 });

meetingSchema.pre('validate', function setMeetingLink(next) {
  if (!this.meetingLink) this.meetingLink = String(this._id);
  next();
});

meetingSchema.methods.isParticipant = function isParticipant(user) {
  return this.participants.some((p) => String(p._id ?? p) === String(user._id));
};

const Meeting = mongoose.model('Meeting', meetingSchema);

module.exports = Meeting;
