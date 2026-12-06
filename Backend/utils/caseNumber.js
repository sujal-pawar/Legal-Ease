// Case numbers look like EF-2026-000042: one sequence per year, never reused.
const Counter = require('../models/Counter');

const PREFIX = 'EF';
const DIGITS = 6;

const format = (year, seq) => `${PREFIX}-${year}-${String(seq).padStart(DIGITS, '0')}`;
const counterId = (year) => `caseNumber-${year}`;

// Years whose counter is known to exist, so the start-up check runs once per year per server
const initialised = new Set();

/**
 * Make sure the year's counter exists and starts after the highest number already in use
 * (cases numbered before this counter existed, by the old count-based method).
 * Safe to run on several servers at once: only one insert can win.
 */
const ensureCounter = async (EFiledCase, year) => {
  if (initialised.has(year)) return;
  const id = counterId(year);
  if (!(await Counter.exists({ _id: id }))) {
    const pattern = new RegExp(`^${PREFIX}-${year}-\\d{${DIGITS}}$`);
    // Zero-padded, so the highest number also sorts last as text
    const latest = await EFiledCase.findOne({ caseNumber: pattern }).sort({ caseNumber: -1 }).select('caseNumber').lean();
    const start = latest ? parseInt(latest.caseNumber.split('-')[2], 10) : 0;
    try {
      await Counter.updateOne({ _id: id }, { $setOnInsert: { seq: start } }, { upsert: true });
    } catch (error) {
      // Another server created it at the same moment; that's fine
      if (error.code !== 11000) throw error;
    }
  }
  initialised.add(year);
};

/** Reserve the next case number for the year. Atomic: concurrent callers always get different numbers. */
const nextCaseNumber = async (EFiledCase, year = new Date().getFullYear()) => {
  await ensureCounter(EFiledCase, year);
  const counter = await Counter.findOneAndUpdate(
    { _id: counterId(year) },
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return format(year, counter.seq);
};

module.exports = { nextCaseNumber, format, counterId, _initialised: initialised };
