// "Find a lawyer": verified lawyers who handle a category of case in a state/district.
const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const User = require('../models/User');
const { isValidCategory } = require('../constants/caseCategories');
const { isValidState } = require('../constants/indiaStates');

const router = express.Router();
const PAGE_SIZE = 20;

// Public profile fields only: no email, phone, address or bar number
const PUBLIC_FIELDS = 'fullName profile.specialization profile.practiceLocations profile.yearsOfExperience profile.bio';

/**
 * Order: lawyers who list the exact district first, then those covering the whole state,
 * then other districts in the state; alphabetical within each group. No paid or featured
 * ranking: Bar Council of India rules restrict advertising by advocates.
 */
const rankLawyers = (lawyers, state, district) => {
  const d = (district || '').trim().toLowerCase();
  const rank = (lawyer) => {
    const locations = (lawyer.profile?.practiceLocations || []).filter((l) => l.state === state);
    if (d && locations.some((l) => (l.district || '').toLowerCase() === d)) return 0;
    if (locations.some((l) => !l.district)) return 1;
    return 2;
  };
  return lawyers
    .map((lawyer) => ({ lawyer, rank: rank(lawyer) }))
    .sort((a, b) => a.rank - b.rank || a.lawyer.fullName.localeCompare(b.lawyer.fullName))
    .map(({ lawyer, rank }) => ({ ...lawyer, matchesDistrict: rank === 0 }));
};

// @route   GET /api/lawyers?category=&state=&district=&page=
// @desc    Verified lawyers for a category in a state, best location match first
// @access  Private (litigants and admins)
router.get('/', protect, authorize('litigant', 'admin'), async (req, res) => {
  try {
    const { category, state, district } = req.query;
    if (!isValidCategory(category)) {
      return res.status(400).json({ message: 'Choose a valid case category' });
    }
    if (!isValidState(state)) {
      return res.status(400).json({ message: 'Choose a valid state' });
    }
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);

    const lawyers = await User.find({
      role: 'lawyer',
      status: 'active', // approved by an admin, so the bar number has been checked
      'profile.specialization': category,
      'profile.practiceLocations.state': state
    })
      .select(PUBLIC_FIELDS)
      .lean()
      .limit(500);

    const ranked = rankLawyers(lawyers, state, district);
    res.json({
      lawyers: ranked.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
      pagination: { total: ranked.length, page, pages: Math.ceil(ranked.length / PAGE_SIZE) }
    });
  } catch (error) {
    console.error('Lawyer search error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
module.exports.rankLawyers = rankLawyers;
