const mongoose = require('mongoose');

// A chat message between a case's lawyer and its litigant (see sockets/chat.js)
const messageSchema = new mongoose.Schema({
  caseId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'EFiledCase',
    required: true
  },
  sender: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  content: {
    type: String,
    required: true,
    trim: true,
    maxlength: 2000
  },
  // Users who have read it (the sender counts as having read their own message)
  readBy: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }]
}, {
  timestamps: true
});

messageSchema.index({ caseId: 1, createdAt: -1 });

module.exports = mongoose.model('Message', messageSchema);
