const mongoose = require('mongoose');

// Named sequences that are incremented atomically, e.g. { _id: 'caseNumber-2026', seq: 42 }.
// Used instead of counting documents, which gives two simultaneous filings the same number.
const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 }
}, {
  versionKey: false
});

module.exports = mongoose.model('Counter', counterSchema);
