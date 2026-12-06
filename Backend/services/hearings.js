// Creating online hearings, shared by POST /api/meeting/schedule and PUT /api/efiled-cases/:id/next-hearing
const Meeting = require('../models/Meeting');
const emailService = require('./email');

const MIN_DURATION = 15;
const MAX_DURATION = 480;

/** Returns an error message, or null if the date and duration are acceptable. */
const checkHearingTime = (scheduledAt, durationMinutes = 60) => {
  const when = new Date(scheduledAt);
  if (!scheduledAt || Number.isNaN(when.getTime())) return 'A valid hearing date and time is required';
  if (when.getTime() < Date.now() - 60 * 1000) return 'The hearing must be in the future';
  const duration = Number(durationMinutes);
  if (!Number.isInteger(duration) || duration < MIN_DURATION || duration > MAX_DURATION) {
    return `Duration must be between ${MIN_DURATION} and ${MAX_DURATION} minutes`;
  }
  return null;
};

/** Everyone linked to the case who can attend: judge, lawyer and litigant (no duplicates). */
const caseParticipantIds = (efiledCase) => [...new Set(
  [efiledCase.assignedJudge, efiledCase.assignedLawyer, efiledCase.litigantUser]
    .filter(Boolean)
    .map((p) => String(p._id ?? p))
)];

const populateMeeting = (query) => query
  .populate('participants', 'fullName email role')
  .populate('case', 'caseNumber status');

/**
 * Create an online hearing for a case and email the participants.
 * Call checkHearingTime first. The caller adds the timeline entry and saves the case.
 */
const createOnlineHearing = async ({ efiledCase, judge, scheduledAt, durationMinutes = 60, title, startTime }) => {
  const when = new Date(scheduledAt);
  const meeting = await new Meeting({
    title: (title || `Hearing: ${efiledCase.caseNumber}`).trim().slice(0, 200),
    case: efiledCase._id,
    caseNumber: efiledCase.caseNumber,
    scheduledAt: when,
    startTime: typeof startTime === 'string' ? startTime.slice(0, 10) : undefined,
    durationMinutes: Number(durationMinutes),
    participants: caseParticipantIds(efiledCase),
    createdBy: judge._id
  }).save();

  const populated = await populateMeeting(Meeting.findById(meeting._id));
  const invitations = await emailService.sendMeetingInvitations(populated);
  return {
    meeting: populated,
    invitations,
    // Roles on the case with no account, who therefore couldn't be invited
    missingParticipants: [
      !efiledCase.assignedLawyer && 'lawyer',
      !efiledCase.litigantUser && 'litigant'
    ].filter(Boolean)
  };
};

/** Cancel a case's hearings that haven't happened yet (used when a case is disposed or adjourned). */
const cancelUpcomingHearings = (caseId) =>
  Meeting.updateMany(
    { case: caseId, status: 'scheduled', scheduledAt: { $gt: new Date() } },
    { $set: { status: 'cancelled' } }
  );

module.exports = {
  checkHearingTime,
  caseParticipantIds,
  populateMeeting,
  createOnlineHearing,
  cancelUpcomingHearings
};
