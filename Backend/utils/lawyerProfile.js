// Cleans the lawyer-only profile fields used for "find a lawyer" matching.
const { isValidCategory } = require('../constants/caseCategories');
const { isValidState } = require('../constants/indiaStates');

const MAX_LOCATIONS = 10;

/**
 * Returns { specialization, practiceLocations, bio } with only valid values, or { error }.
 * Fields not present in `profile` are left out, so this works for partial updates too.
 */
const normalizeLawyerProfile = (profile = {}) => {
  const result = {};

  if (profile.specialization !== undefined) {
    if (!Array.isArray(profile.specialization)) return { error: 'specialization must be a list of case categories' };
    const unknown = profile.specialization.filter((k) => !isValidCategory(k));
    if (unknown.length) return { error: `Unknown case categories: ${unknown.join(', ')}` };
    result.specialization = [...new Set(profile.specialization)];
  }

  if (profile.practiceLocations !== undefined) {
    if (!Array.isArray(profile.practiceLocations)) return { error: 'practiceLocations must be a list' };
    if (profile.practiceLocations.length > MAX_LOCATIONS) return { error: `Add at most ${MAX_LOCATIONS} practice locations` };
    const seen = new Set();
    result.practiceLocations = [];
    for (const loc of profile.practiceLocations) {
      const state = typeof loc?.state === 'string' ? loc.state.trim() : '';
      const district = typeof loc?.district === 'string' ? loc.district.trim().slice(0, 60) : '';
      if (!isValidState(state)) return { error: `Unknown state: ${state || '(empty)'}` };
      const key = `${state}|${district.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        result.practiceLocations.push({ state, district });
      }
    }
  }

  if (profile.bio !== undefined) {
    if (typeof profile.bio !== 'string') return { error: 'bio must be text' };
    result.bio = profile.bio.trim().slice(0, 600);
  }

  return result;
};

module.exports = { normalizeLawyerProfile, MAX_LOCATIONS };
