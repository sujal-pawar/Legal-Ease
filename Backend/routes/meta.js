// Reference data the frontend needs (no login required: the signup form uses it too)
const express = require('express');
const { CASE_CATEGORIES, REQUEST_EXPIRY_DAYS } = require('../constants/caseCategories');

const router = express.Router();

// @route   GET /api/meta/categories
// @desc    Case categories and their sub-types
// @access  Public
router.get('/categories', (req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.json({ categories: CASE_CATEGORIES, requestExpiryDays: REQUEST_EXPIRY_DAYS });
});

module.exports = router;
