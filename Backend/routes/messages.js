// Chat history and unread counts. Sending happens over Socket.IO (sockets/chat.js).
const express = require('express');
const mongoose = require('mongoose');
const { protect, authorize } = require('../middleware/auth');
const EFiledCase = require('../models/EFiledCase');
const Message = require('../models/Message');
const { canChatOnCase } = require('../utils/caseAccess');

const router = express.Router();
const PAGE_SIZE = 30;

/** Cases this user can chat on (they're the lawyer or the litigant, and both are linked). */
const chatCaseFilter = (user) => (user.role === 'lawyer'
  ? { assignedLawyer: user._id, litigantUser: { $ne: null } }
  : { litigantUser: user._id, assignedLawyer: { $ne: null } });

// @route   GET /api/messages/conversations
// @desc    My chats: one row per case with the other person, last message and unread count
// @access  Private (lawyers and litigants)
router.get('/conversations', protect, authorize('lawyer', 'litigant'), async (req, res) => {
  try {
    const cases = await EFiledCase.find(chatCaseFilter(req.user))
      .select('caseNumber status assignedLawyer litigantUser case.subject')
      .populate('assignedLawyer', 'fullName')
      .populate('litigantUser', 'fullName')
      .lean();
    if (cases.length === 0) return res.json([]);

    const me = new mongoose.Types.ObjectId(String(req.user._id));
    const stats = await Message.aggregate([
      { $match: { caseId: { $in: cases.map((c) => c._id) } } },
      { $sort: { createdAt: -1 } },
      {
        $group: {
          _id: '$caseId',
          last: { $first: { content: '$content', createdAt: '$createdAt', sender: '$sender' } },
          unread: {
            $sum: { $cond: [{ $and: [{ $ne: ['$sender', me] }, { $not: [{ $in: [me, '$readBy'] }] }] }, 1, 0] }
          }
        }
      }
    ]);
    const byCase = new Map(stats.map((s) => [String(s._id), s]));

    const conversations = cases
      .map((c) => {
        const s = byCase.get(String(c._id));
        return {
          caseId: c._id,
          caseNumber: c.caseNumber || 'Draft',
          subject: c.case?.subject,
          otherParty: req.user.role === 'lawyer' ? c.litigantUser : c.assignedLawyer,
          lastMessage: s?.last || null,
          unread: s?.unread || 0
        };
      })
      // Most recent conversation first; cases with no messages yet go last
      .sort((a, b) => new Date(b.lastMessage?.createdAt || 0) - new Date(a.lastMessage?.createdAt || 0));
    res.json(conversations);
  } catch (error) {
    console.error('Conversations error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   GET /api/messages/:caseId?before=<ISO date>
// @desc    30 messages before `before` (default: newest), returned oldest first
// @access  Private (the case's lawyer and litigant)
router.get('/:caseId', protect, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.caseId)) {
      return res.status(400).json({ message: 'Invalid case' });
    }
    const efiledCase = await EFiledCase.findById(req.params.caseId).select('assignedLawyer litigantUser');
    if (!efiledCase) return res.status(404).json({ message: 'Case not found' });
    if (!canChatOnCase(req.user, efiledCase)) {
      return res.status(403).json({ message: 'You can only read chats on cases where you are the lawyer or the litigant' });
    }

    const filter = { caseId: efiledCase._id };
    if (req.query.before) {
      const before = new Date(req.query.before);
      if (Number.isNaN(before.getTime())) return res.status(400).json({ message: 'Invalid before date' });
      filter.createdAt = { $lt: before };
    }
    const page = await Message.find(filter)
      .sort({ createdAt: -1 })
      .limit(PAGE_SIZE + 1)
      .populate('sender', 'fullName role')
      .lean();

    res.json({
      messages: page.slice(0, PAGE_SIZE).reverse(),
      hasMore: page.length > PAGE_SIZE
    });
  } catch (error) {
    console.error('Message history error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
