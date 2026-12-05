// Real-time lawyer <-> litigant chat over Socket.IO.
//
// Client -> server (each takes an ack callback that receives { ok: true, ... } or { error }):
//   case:join     { caseId }            join the case's room (only its lawyer and litigant may)
//   case:leave    { caseId }
//   message:send  { caseId, content }   save and broadcast a message
//   message:read  { caseId }            mark the other party's messages as read
//   typing        { caseId }
// Server -> client:
//   message:new   { message }           to the case room
//   message:read  { caseId, userId }    to the case room
//   typing        { caseId, userId, fullName }
//   message:notify { caseId }           to the other party's personal room (for unread badges)
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const EFiledCase = require('../models/EFiledCase');
const Message = require('../models/Message');
const { canChatOnCase } = require('../utils/caseAccess');

const MAX_LENGTH = 2000;
// At most 10 messages per 10 seconds per connection
const RATE_WINDOW_MS = 10 * 1000;
const RATE_MAX = 10;

const roomFor = (caseId) => `case:${caseId}`;
const userRoom = (userId) => `user:${userId}`;
const isObjectId = (id) => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id);

/** Same checks as the REST `protect` middleware: valid token and an active account. */
const authenticate = async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('unauthorized'));
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.userId).select('fullName role status');
    if (!user || user.status !== 'active') return next(new Error('unauthorized'));
    socket.data.user = user;
    next();
  } catch {
    next(new Error('unauthorized'));
  }
};

const safeAck = (ack) => (typeof ack === 'function' ? ack : () => {});

const registerChat = (io) => {
  io.use(authenticate);

  io.on('connection', (socket) => {
    const user = socket.data.user;
    const userId = String(user._id);
    // caseId -> id of the other person on the case, for joined rooms only
    const joined = new Map();
    let sentTimes = [];

    socket.join(userRoom(userId));

    socket.on('case:join', async (payload, ack) => {
      const reply = safeAck(ack);
      try {
        const caseId = payload?.caseId;
        if (!isObjectId(caseId)) return reply({ error: 'Invalid case' });
        const efiledCase = await EFiledCase.findById(caseId).select('assignedLawyer litigantUser');
        if (!efiledCase || !canChatOnCase(user, efiledCase)) {
          return reply({ error: 'You can only chat on cases where you are the lawyer or the litigant' });
        }
        const other = String(user.role === 'lawyer' ? efiledCase.litigantUser : efiledCase.assignedLawyer);
        joined.set(caseId, other);
        socket.join(roomFor(caseId));
        reply({ ok: true });
      } catch (error) {
        console.error('chat join error:', error.message);
        reply({ error: 'Could not open the chat' });
      }
    });

    socket.on('case:leave', (payload, ack) => {
      const caseId = payload?.caseId;
      joined.delete(caseId);
      socket.leave(roomFor(caseId));
      safeAck(ack)({ ok: true });
    });

    socket.on('message:send', async (payload, ack) => {
      const reply = safeAck(ack);
      try {
        const caseId = payload?.caseId;
        if (!joined.has(caseId)) return reply({ error: 'Open the chat first' });

        const content = typeof payload?.content === 'string' ? payload.content.trim() : '';
        if (!content) return reply({ error: 'Message is empty' });
        if (content.length > MAX_LENGTH) return reply({ error: `Messages must be under ${MAX_LENGTH} characters` });

        const now = Date.now();
        sentTimes = sentTimes.filter((t) => now - t < RATE_WINDOW_MS);
        if (sentTimes.length >= RATE_MAX) return reply({ error: 'You are sending messages too fast' });
        sentTimes.push(now);

        const saved = await Message.create({ caseId, sender: user._id, content, readBy: [user._id] });
        const message = {
          _id: String(saved._id),
          caseId,
          content: saved.content,
          createdAt: saved.createdAt,
          sender: { _id: userId, fullName: user.fullName, role: user.role },
          readBy: [userId]
        };
        io.to(roomFor(caseId)).emit('message:new', { message });
        io.to(userRoom(joined.get(caseId))).emit('message:notify', { caseId });
        reply({ ok: true, message });
      } catch (error) {
        console.error('chat send error:', error.message);
        reply({ error: 'Message not sent' });
      }
    });

    socket.on('message:read', async (payload, ack) => {
      const reply = safeAck(ack);
      try {
        const caseId = payload?.caseId;
        if (!joined.has(caseId)) return reply({ error: 'Open the chat first' });
        await Message.updateMany(
          { caseId, sender: { $ne: user._id }, readBy: { $ne: user._id } },
          { $addToSet: { readBy: user._id } }
        );
        socket.to(roomFor(caseId)).emit('message:read', { caseId, userId });
        reply({ ok: true });
      } catch (error) {
        console.error('chat read error:', error.message);
        reply({ error: 'Could not mark as read' });
      }
    });

    socket.on('typing', (payload) => {
      const caseId = payload?.caseId;
      if (joined.has(caseId)) {
        socket.to(roomFor(caseId)).emit('typing', { caseId, userId, fullName: user.fullName });
      }
    });
  });
};

module.exports = { registerChat, authenticate, roomFor, userRoom };
