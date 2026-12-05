/**
 * One-time migration for the Plan 1 fixes. Run it once on any existing database
 * BEFORE deploying the new login/approval code, or every existing user is locked out.
 *
 *   node scripts/migrate_plan1.js --dry-run   # show what would change
 *   node scripts/migrate_plan1.js             # apply
 *
 * What it does:
 * 1. Users: accounts created before this migration are marked `active`.
 *    (The schema default was `pending`, which the new login check rejects.)
 *    Pass --keep-pending-roles=judge,lawyer to leave existing judges/lawyers pending for review.
 * 2. Cases: sets `filedBy` from the "Case Filed" timeline entry, and `litigantUser`
 *    when the person who filed is a litigant. Cases filed by no known user are listed.
 * 3. Meetings (Plan 1 task 5): links meetings to their case by case number and
 *    converts participant emails into user IDs. Meetings that can't be matched are listed.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const EFiledCase = require('../models/EFiledCase');

const DRY_RUN = process.argv.includes('--dry-run');
const keepArg = process.argv.find((a) => a.startsWith('--keep-pending-roles='));
const KEEP_PENDING_ROLES = keepArg ? keepArg.split('=')[1].split(',').filter(Boolean) : [];

async function migrateUsers() {
  const filter = {
    status: { $in: ['pending', null] },
    ...(KEEP_PENDING_ROLES.length && { role: { $nin: KEEP_PENDING_ROLES } })
  };
  const count = await User.countDocuments(filter);
  console.log(`Users to activate: ${count}${KEEP_PENDING_ROLES.length ? ` (keeping ${KEEP_PENDING_ROLES.join(', ')} pending)` : ''}`);
  if (!DRY_RUN && count) {
    await User.updateMany(filter, { $set: { status: 'active' } });
  }
}

async function migrateCases() {
  const cases = await EFiledCase.find({ filedBy: { $exists: false } }).select('caseNumber timeline litigantUser');
  console.log(`Cases without filedBy: ${cases.length}`);
  const unmatched = [];
  let updated = 0;

  for (const c of cases) {
    const entry = c.timeline.find((t) => t.action === 'Case Filed') || c.timeline[0];
    if (!entry?.performedBy) {
      unmatched.push(c.caseNumber || String(c._id));
      continue;
    }
    const filer = await User.findById(entry.performedBy).select('role');
    if (!filer) {
      unmatched.push(c.caseNumber || String(c._id));
      continue;
    }
    const update = { filedBy: filer._id };
    if (filer.role === 'litigant' && !c.litigantUser) update.litigantUser = filer._id;
    if (!DRY_RUN) await EFiledCase.updateOne({ _id: c._id }, { $set: update });
    updated++;
  }

  console.log(`Cases ${DRY_RUN ? 'that would be ' : ''}updated: ${updated}`);
  if (unmatched.length) {
    console.log(`Cases with no known filer (only admins will see them until fixed): ${unmatched.join(', ')}`);
  }
}

async function migrateMeetings() {
  // Read raw documents: the old shape (string participants) no longer matches the Meeting schema
  const meetings = mongoose.connection.collection('meetings');
  const old = await meetings.find({ case: { $exists: false } }).toArray();
  console.log(`Meetings in the old format: ${old.length}`);
  const unmatched = [];
  let updated = 0;

  for (const m of old) {
    const efiledCase = m.caseNumber ? await EFiledCase.findOne({ caseNumber: m.caseNumber }).select('_id') : null;
    const p = m.participants || {};
    const emails = [p.judge, ...(p.lawyers || []), ...(p.litigants || [])]
      .filter((e) => typeof e === 'string')
      .map((e) => e.toLowerCase().trim());
    const people = await User.find({ email: { $in: emails } }).select('_id');

    if (!efiledCase) {
      unmatched.push(m.title || String(m._id));
      continue;
    }
    if (!DRY_RUN) {
      await meetings.updateOne(
        { _id: m._id },
        { $set: { case: efiledCase._id, participants: people.map((u) => u._id) } }
      );
    }
    updated++;
  }

  console.log(`Meetings ${DRY_RUN ? 'that would be ' : ''}linked to their case: ${updated}`);
  if (unmatched.length) {
    console.log(`Meetings whose case number matched no case (left as they are): ${unmatched.join(', ')}`);
  }
}

(async () => {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI is not set (Backend/.env)');
    process.exit(1);
  }
  await mongoose.connect(uri);
  console.log(DRY_RUN ? '--- DRY RUN: nothing will be written ---' : '--- Applying migration ---');
  try {
    await migrateUsers();
    await migrateCases();
    await migrateMeetings();
    console.log('Done.');
  } catch (err) {
    console.error('Migration failed:', err);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
})();
