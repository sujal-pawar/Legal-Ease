// Online hearings. A judge schedules one from a case; the participants come from the case,
// and each participant gets their own Agora token to join the hearing's video channel.
const express = require('express');
const { RtcTokenBuilder, RtcRole } = require('agora-access-token');
const { protect, authorize } = require('../middleware/auth');
const Meeting = require('../models/Meeting');
const EFiledCase = require('../models/EFiledCase');
const { canViewCase, isAssignedJudge } = require('../utils/caseAccess');
const { checkHearingTime, createOnlineHearing, populateMeeting } = require('../services/hearings');

const router = express.Router();

const TOKEN_LIFETIME_SECONDS = 2 * 60 * 60;
// A hearing can be joined from 15 minutes before it starts until 2 hours after its planned end
const EARLY_JOIN_MINUTES = 15;
const LATE_JOIN_MINUTES = 120;

// @route   POST /api/meeting/schedule
// @desc    Schedule an online hearing for a case. Body: { caseId, scheduledAt (ISO date-time), durationMinutes?, title? }
// @access  Private (the case's assigned judge)
router.post('/schedule', protect, authorize('judge'), async (req, res) => {
  try {
    const { caseId, scheduledAt, durationMinutes = 60, title, startTime } = req.body;
    if (!caseId) {
      return res.status(400).json({ message: 'caseId is required' });
    }
    const timeError = checkHearingTime(scheduledAt, durationMinutes);
    if (timeError) {
      return res.status(400).json({ message: timeError });
    }

    const efiledCase = await EFiledCase.findById(caseId);
    if (!efiledCase) {
      return res.status(404).json({ message: 'Case not found' });
    }
    if (!isAssignedJudge(req.user, efiledCase)) {
      return res.status(403).json({ message: 'Only the judge assigned to this case can schedule its hearings' });
    }
    if (!['approved', 'processing'].includes(efiledCase.status)) {
      return res.status(400).json({ message: 'Approve the case before scheduling a hearing' });
    }
    if (efiledCase.hearingType !== 'online') {
      return res.status(400).json({ message: 'This case is set for an offline hearing. Change it to online first.' });
    }

    const result = await createOnlineHearing({
      efiledCase, judge: req.user, scheduledAt, durationMinutes, title, startTime
    });

    // The scheduled hearing becomes the case's next hearing
    const when = new Date(scheduledAt);
    efiledCase.nextHearing = { date: when, hearingType: 'online', meeting: result.meeting._id };
    if (efiledCase.status === 'approved') efiledCase.status = 'processing';
    efiledCase.timeline.push({
      action: 'Hearing Scheduled',
      description: `Online hearing on ${when.toDateString()}`,
      performedBy: req.user._id
    });
    await efiledCase.save();

    res.status(201).json(result);
  } catch (error) {
    console.error('Meeting scheduling error:', error);
    res.status(500).json({ message: 'Error scheduling the hearing' });
  }
});

// @route   GET /api/meeting?caseId=&includePast=true
// @desc    My hearings (admins: all). Upcoming only unless includePast=true.
// @access  Private
router.get('/', protect, async (req, res) => {
  try {
    const { caseId, includePast } = req.query;
    const filter = req.user.role === 'admin' ? {} : { participants: req.user._id };

    if (caseId) {
      const efiledCase = await EFiledCase.findById(caseId).select('assignedJudge assignedLawyer filedBy litigantUser');
      if (!efiledCase || !canViewCase(req.user, efiledCase)) {
        return res.status(403).json({ message: 'Not authorized to view this case' });
      }
      // Anyone who can see the case can see its hearings
      delete filter.participants;
      filter.case = efiledCase._id;
    }
    if (includePast !== 'true') {
      // Keep hearings that are still running (started up to 8 hours ago)
      filter.scheduledAt = { $gte: new Date(Date.now() - 8 * 60 * 60 * 1000) };
      filter.status = { $in: ['scheduled', 'ongoing'] };
    }

    const meetings = await populateMeeting(Meeting.find(filter))
      .sort({ scheduledAt: includePast === 'true' ? -1 : 1 })
      .limit(100);
    res.json(meetings);
  } catch (error) {
    console.error('Meeting list error:', error);
    res.status(500).json({ message: 'Error fetching hearings' });
  }
});

// @route   GET /api/meeting/:id
// @desc    One hearing
// @access  Private (participants and admins)
router.get('/:id', protect, async (req, res) => {
  try {
    const meeting = await populateMeeting(Meeting.findById(req.params.id));
    if (!meeting) {
      return res.status(404).json({ message: 'Hearing not found' });
    }
    if (req.user.role !== 'admin' && !meeting.isParticipant(req.user)) {
      return res.status(403).json({ message: 'You are not a participant in this hearing' });
    }
    res.json(meeting);
  } catch (error) {
    console.error('Meeting fetch error:', error);
    res.status(500).json({ message: 'Error fetching the hearing' });
  }
});

// @route   POST /api/meeting/:id/join
// @desc    Get an Agora token for this hearing's video channel
// @access  Private (participants only)
router.post('/:id/join', protect, async (req, res) => {
  try {
    const appId = process.env.AGORA_APP_ID;
    const appCertificate = process.env.AGORA_APP_CERTIFICATE;
    if (!appId || !appCertificate) {
      return res.status(503).json({ message: 'Video hearings are not configured on this server' });
    }

    const meeting = await Meeting.findById(req.params.id);
    if (!meeting) {
      return res.status(404).json({ message: 'Hearing not found' });
    }
    if (!meeting.isParticipant(req.user)) {
      return res.status(403).json({ message: 'You are not a participant in this hearing' });
    }
    if (['completed', 'cancelled'].includes(meeting.status)) {
      return res.status(400).json({ message: `This hearing is ${meeting.status}` });
    }
    const opensAt = meeting.scheduledAt.getTime() - EARLY_JOIN_MINUTES * 60 * 1000;
    const closesAt = meeting.scheduledAt.getTime() + (meeting.durationMinutes + LATE_JOIN_MINUTES) * 60 * 1000;
    if (Date.now() < opensAt) {
      return res.status(400).json({ message: `You can join from ${EARLY_JOIN_MINUTES} minutes before the hearing starts` });
    }
    if (Date.now() > closesAt) {
      return res.status(400).json({ message: 'This hearing has ended' });
    }

    // The channel is the meeting id, so every participant lands in the same call.
    // Agora numeric uids can't hold a MongoDB id, so the user id is used as a string "account".
    const channel = String(meeting._id);
    const account = String(req.user._id);
    const expiresAt = Math.floor(Date.now() / 1000) + TOKEN_LIFETIME_SECONDS;
    const token = RtcTokenBuilder.buildTokenWithAccount(appId, appCertificate, channel, account, RtcRole.PUBLISHER, expiresAt);

    if (meeting.status === 'scheduled') {
      meeting.status = 'ongoing';
      await meeting.save();
    }

    res.json({ appId, channel, token, uid: account, displayName: req.user.fullName });
  } catch (error) {
    console.error('Meeting join error:', error);
    res.status(500).json({ message: 'Error joining the hearing' });
  }
});

module.exports = router;
