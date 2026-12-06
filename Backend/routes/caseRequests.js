// Litigant -> lawyer requests. pending -> accepted | declined | withdrawn | expired
const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const CaseRequest = require('../models/CaseRequest');
const EFiledCase = require('../models/EFiledCase');
const User = require('../models/User');
const emailService = require('../services/email');
const { isValidCategory, isValidSubType, REQUEST_EXPIRY_DAYS, CASE_CATEGORIES } = require('../constants/caseCategories');
const { isValidState } = require('../constants/indiaStates');

const router = express.Router();
const frontend = (path) => `${process.env.FRONTEND_URL}${path}`;
const categoryLabel = (key) => CASE_CATEGORIES.find((c) => c.key === key)?.label || key;

// Requests nobody answered in time are marked expired whenever they're read (no scheduled job needed)
const expireStale = (filter) =>
  CaseRequest.updateMany(
    { ...filter, status: 'pending', expiresAt: { $lt: new Date() } },
    { $set: { status: 'expired' } }
  );

/** Explain why a request can't change state (after an atomic update matched nothing). */
const explainRequest = async (id, userField, userId) => {
  const request = await CaseRequest.findById(id).select(`status expiresAt ${userField}`);
  if (!request || String(request[userField]) !== String(userId)) return [404, 'Request not found'];
  if (request.status === 'pending' && request.expiresAt < new Date()) return [400, 'This request has expired'];
  return [400, `This request is already ${request.status}`];
};

// @route   POST /api/case-requests
// @desc    Ask a lawyer to take a case. Body: { lawyerId, category, subType?, state, district, summary, message? }
// @access  Private (litigants)
router.post('/', protect, authorize('litigant'), async (req, res) => {
  try {
    const { lawyerId, category, subType, state, district, summary, message } = req.body;
    if (!isValidCategory(category)) return res.status(400).json({ message: 'Choose a valid case category' });
    if (subType && !isValidSubType(category, subType)) return res.status(400).json({ message: 'Choose a valid sub-type' });
    if (!isValidState(state)) return res.status(400).json({ message: 'Choose a valid state' });
    if (typeof district !== 'string' || !district.trim()) return res.status(400).json({ message: 'District is required' });
    if (typeof summary !== 'string' || summary.trim().length < 20) {
      return res.status(400).json({ message: 'Describe your problem in at least 20 characters' });
    }

    // One open request at a time, so lawyers aren't flooded with copies of the same case
    await expireStale({ litigant: req.user._id });
    const open = await CaseRequest.findOne({ litigant: req.user._id, status: 'pending' }).populate('lawyer', 'fullName');
    if (open) {
      return res.status(409).json({
        message: `You already have an open request with ${open.lawyer?.fullName || 'a lawyer'}. Withdraw it or wait for an answer first.`
      });
    }

    const lawyer = await User.findById(lawyerId).select('fullName email role status profile.specialization');
    if (!lawyer || lawyer.role !== 'lawyer' || lawyer.status !== 'active') {
      return res.status(400).json({ message: 'This lawyer is not available' });
    }
    if (!lawyer.profile?.specialization?.includes(category)) {
      return res.status(400).json({ message: "This lawyer doesn't handle this kind of case" });
    }

    const request = await new CaseRequest({
      litigant: req.user._id,
      lawyer: lawyer._id,
      category,
      subType: subType || undefined,
      state,
      district: district.trim().slice(0, 60),
      summary: summary.trim().slice(0, 2000),
      message: typeof message === 'string' ? message.trim().slice(0, 1000) : undefined,
      expiresAt: new Date(Date.now() + REQUEST_EXPIRY_DAYS * 24 * 60 * 60 * 1000)
    }).save();

    await emailService.sendNotification({
      to: lawyer.email,
      subject: 'New case request on Legal-Ease',
      heading: 'A litigant has asked you to take their case',
      lines: [
        `Dear ${lawyer.fullName},`,
        `Category: ${categoryLabel(category)}${subType ? ` (${subType})` : ''}, ${request.district}, ${state}.`,
        `Please accept or decline within ${REQUEST_EXPIRY_DAYS} days. After that the request expires.`
      ],
      link: { url: frontend('/dashboard'), text: 'Review the request' }
    });

    res.status(201).json(await request.populate('lawyer', 'fullName profile.specialization'));
  } catch (error) {
    console.error('Case request error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   GET /api/case-requests?status=
// @desc    Requests I sent (litigant) or received (lawyer), newest first
// @access  Private (litigants and lawyers)
router.get('/', protect, authorize('litigant', 'lawyer'), async (req, res) => {
  try {
    const isLawyer = req.user.role === 'lawyer';
    const mine = isLawyer ? { lawyer: req.user._id } : { litigant: req.user._id };
    await expireStale(mine);

    const filter = { ...mine };
    if (req.query.status) filter.status = req.query.status;

    let query = CaseRequest.find(filter).sort({ createdAt: -1 }).limit(50);
    query = isLawyer
      ? query.populate('litigant', 'fullName email profile.phoneNumber')
      : query.populate('lawyer', 'fullName email profile.phoneNumber profile.specialization');
    const requests = (await query.lean()).map((r) => {
      // Contact details are shared only once the lawyer has accepted
      const other = isLawyer ? r.litigant : r.lawyer;
      if (other && r.status !== 'accepted') {
        delete other.email;
        if (other.profile) delete other.profile.phoneNumber;
      }
      return r;
    });
    res.json(requests);
  } catch (error) {
    console.error('Case request list error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   PUT /api/case-requests/:id/accept
// @desc    Take the case: creates a draft case for the lawyer to complete and file
// @access  Private (the requested lawyer)
router.put('/:id/accept', protect, authorize('lawyer'), async (req, res) => {
  try {
    // Atomic: two quick clicks can't create two drafts
    const request = await CaseRequest.findOneAndUpdate(
      { _id: req.params.id, lawyer: req.user._id, status: 'pending', expiresAt: { $gt: new Date() } },
      { $set: { status: 'accepted', respondedAt: new Date() } },
      { new: true }
    ).populate('litigant', 'fullName email profile.phoneNumber profile.address');
    if (!request) {
      const [code, message] = await explainRequest(req.params.id, 'lawyer', req.user._id);
      return res.status(code).json({ message });
    }

    let draft;
    try {
      draft = await new EFiledCase({
        status: 'draft',
        category: request.category,
        subType: request.subType,
        // Whatever we already know; the litigant completes the rest on the case page
        litigant: {
          name: request.litigant.fullName,
          mobileNumber: request.litigant.profile?.phoneNumber,
          address: request.litigant.profile?.address,
          state: request.state,
          district: request.district
        },
        case: {
          caseType: categoryLabel(request.category),
          causeOfAction: request.summary
        },
        intake: {
          summary: request.summary,
          message: request.message,
          requestedAt: request.createdAt
        },
        assignedLawyer: req.user._id,
        litigantUser: request.litigant._id,
        filedBy: req.user._id,
        timeline: [{
          action: 'Lawyer Accepted Request',
          description: `${req.user.fullName} agreed to represent the litigant`,
          performedBy: req.user._id
        }]
      }).save();
    } catch (error) {
      // Put the request back so the lawyer can try again
      await CaseRequest.updateOne({ _id: request._id }, { $set: { status: 'pending' }, $unset: { respondedAt: 1 } });
      throw error;
    }

    request.efiledCase = draft._id;
    await request.save();

    await emailService.sendNotification({
      to: request.litigant.email,
      subject: `${req.user.fullName} accepted your case request`,
      heading: 'Your lawyer request was accepted',
      lines: [
        `Dear ${request.litigant.fullName},`,
        `${req.user.fullName} has agreed to take your case.`,
        'Next: open your case to add your details (address, mobile, Aadhaar) and upload any documents, such as an FIR, notices or agreements.',
        'You can also message your lawyer from the case page. Your lawyer files the case once they have what they need.'
      ],
      link: { url: frontend(`/cases/${draft._id}`), text: 'Open your case' }
    });

    res.json({ request, caseId: draft._id });
  } catch (error) {
    console.error('Accept request error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   PUT /api/case-requests/:id/decline
// @desc    Body: { reason? }
// @access  Private (the requested lawyer)
router.put('/:id/decline', protect, authorize('lawyer'), async (req, res) => {
  try {
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 500) : undefined;
    const request = await CaseRequest.findOneAndUpdate(
      { _id: req.params.id, lawyer: req.user._id, status: 'pending', expiresAt: { $gt: new Date() } },
      { $set: { status: 'declined', respondedAt: new Date(), ...(reason && { declineReason: reason }) } },
      { new: true }
    ).populate('litigant', 'fullName email');
    if (!request) {
      const [code, message] = await explainRequest(req.params.id, 'lawyer', req.user._id);
      return res.status(code).json({ message });
    }

    await emailService.sendNotification({
      to: request.litigant.email,
      subject: 'Your lawyer request was declined',
      heading: 'Your lawyer request was declined',
      lines: [
        `Dear ${request.litigant.fullName},`,
        `${req.user.fullName} can't take your case.${reason ? ` Reason: ${reason}` : ''}`,
        'You can send a request to another lawyer.'
      ],
      link: { url: frontend('/find-lawyer'), text: 'Find another lawyer' }
    });

    res.json(request);
  } catch (error) {
    console.error('Decline request error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   PUT /api/case-requests/:id/withdraw
// @access  Private (the litigant who sent it)
router.put('/:id/withdraw', protect, authorize('litigant'), async (req, res) => {
  try {
    const request = await CaseRequest.findOneAndUpdate(
      { _id: req.params.id, litigant: req.user._id, status: 'pending' },
      { $set: { status: 'withdrawn', respondedAt: new Date() } },
      { new: true }
    );
    if (!request) {
      const [code, message] = await explainRequest(req.params.id, 'litigant', req.user._id);
      return res.status(code).json({ message });
    }
    res.json(request);
  } catch (error) {
    console.error('Withdraw request error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
