/**
 * One-time migration for the Plan 2 features. Run after migrate_plan1.js.
 *
 *   node scripts/migrate_plan2.js --dry-run
 *   node scripts/migrate_plan2.js
 *
 * 1. Cases: sets `category` from the old free-text case type ("Criminal" -> "criminal")
 *    and `priority` from severity, so filtering and sorting include old cases.
 * 2. Lawyers: converts free-text specialisations ("Criminal Law", "family") to category keys.
 *    Lawyers with no usable specialisation or no practice location are listed: they won't
 *    appear in "Find a lawyer" until they update their profile.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const EFiledCase = require('../models/EFiledCase');
const { CASE_CATEGORIES, categoryFromLabel } = require('../constants/caseCategories');

const DRY_RUN = process.argv.includes('--dry-run');

// "Criminal Law", "criminal", "Family matters" -> category key, or undefined
const guessCategory = (text) => {
  const t = String(text || '').toLowerCase();
  return CASE_CATEGORIES.find((c) => t.includes(c.key) || t.includes(c.label.toLowerCase()))?.key;
};

async function migrateCases() {
  const cases = await EFiledCase.find({}).select('category severity priority case.caseType').lean();
  let updated = 0;
  const uncategorised = [];
  for (const c of cases) {
    const update = {};
    if (!c.category) {
      const category = categoryFromLabel(c.case?.caseType) || guessCategory(c.case?.caseType);
      if (category) update.category = category;
      else uncategorised.push(String(c._id));
    }
    const priority = EFiledCase.SEVERITY_PRIORITY[c.severity] || 0;
    if (c.priority !== priority) update.priority = priority;
    if (Object.keys(update).length) {
      updated++;
      if (!DRY_RUN) await EFiledCase.updateOne({ _id: c._id }, { $set: update });
    }
  }
  console.log(`Cases ${DRY_RUN ? 'that would be ' : ''}updated: ${updated} of ${cases.length}`);
  if (uncategorised.length) console.log(`Cases whose type matched no category (set it by hand): ${uncategorised.join(', ')}`);
}

async function migrateLawyers() {
  const lawyers = await User.find({ role: 'lawyer' }).select('fullName email profile.specialization profile.practiceLocations').lean();
  let updated = 0;
  const notFindable = [];
  for (const l of lawyers) {
    const current = l.profile?.specialization || [];
    const keys = [...new Set(current.map(guessCategory).filter(Boolean))];
    const changed = keys.length !== current.length || keys.some((k, i) => k !== current[i]);
    if (changed) {
      updated++;
      if (!DRY_RUN) await User.updateOne({ _id: l._id }, { $set: { 'profile.specialization': keys } });
    }
    if (keys.length === 0 || !(l.profile?.practiceLocations || []).length) {
      notFindable.push(`${l.fullName} <${l.email}>`);
    }
  }
  console.log(`Lawyers ${DRY_RUN ? 'that would be ' : ''}updated: ${updated} of ${lawyers.length}`);
  if (notFindable.length) {
    console.log('Lawyers who must add case categories and practice locations to their profile before litigants can find them:');
    notFindable.forEach((l) => console.log(`  - ${l}`));
  }
}

(async () => {
  if (!process.env.MONGODB_URI) {
    console.error('MONGODB_URI is not set (Backend/.env)');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI);
  console.log(DRY_RUN ? '--- DRY RUN: nothing will be written ---' : '--- Applying migration ---');
  try {
    await migrateCases();
    await migrateLawyers();
    console.log('Done.');
  } catch (err) {
    console.error('Migration failed:', err);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
})();
