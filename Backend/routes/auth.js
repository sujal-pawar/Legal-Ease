const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const { protect } = require('../middleware/auth');
const { normalizeLawyerProfile } = require('../utils/lawyerProfile');

// Admin accounts are never created through public signup (use the seed script or an existing admin).
const SIGNUP_ROLES = ['judge', 'lawyer', 'litigant'];
// Judges and lawyers must be approved by an admin before they can log in.
const NEEDS_APPROVAL = ['judge', 'lawyer'];

const signToken = (user) => jwt.sign({ userId: user._id }, process.env.JWT_SECRET, { expiresIn: '24h' });

const publicUser = (user) => ({
  id: user._id,
  email: user.email,
  fullName: user.fullName,
  role: user.role,
  status: user.status,
  profile: user.profile
});

// Message shown when a non-active account tries to log in
const STATUS_MESSAGES = {
  pending: 'Your account is awaiting admin approval.',
  inactive: 'Your account was not approved. Contact the court administrator.',
  suspended: 'Your account has been suspended. Contact the court administrator.'
};

// @route   POST /api/auth/register
// @desc    Register a new user
router.post('/register', [
  body('email').isEmail().withMessage('Please enter a valid email'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters long'),
  body('fullName').notEmpty().withMessage('Full name is required'),
  body('role').isIn(SIGNUP_ROLES).withMessage('Invalid role'),
  body('profile.barNumber')
    .if(body('role').equals('lawyer'))
    .trim().notEmpty().withMessage('Bar Council enrolment number is required for lawyers'),
  body('profile.courtId')
    .if(body('role').equals('judge'))
    .trim().notEmpty().withMessage('Court ID is required for judges')
], async (req, res) => {
  try {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ message: errors.array()[0].msg, errors: errors.array() });
    }

    const { email, password, fullName, role, profile } = req.body;

    // Check if user already exists
    let user = await User.findOne({ email });
    if (user) {
      return res.status(400).json({ message: 'User already exists' });
    }

    // Lawyers' categories and locations decide who finds them, so they must be valid
    let lawyerFields = {};
    if (role === 'lawyer') {
      lawyerFields = normalizeLawyerProfile({
        specialization: profile?.specialization || [],
        practiceLocations: profile?.practiceLocations || [],
        bio: profile?.bio || ''
      });
      if (lawyerFields.error) {
        return res.status(400).json({ message: lawyerFields.error });
      }
    }

    // Create new user with profile data
    user = new User({
      email,
      password,
      fullName,
      role,
      status: NEEDS_APPROVAL.includes(role) ? 'pending' : 'active',
      profile: {
        phoneNumber: profile?.phoneNumber,
        address: profile?.address,
        ...(role === 'judge' && {
          courtId: profile?.courtId,
          jurisdiction: profile?.jurisdiction || []
        }),
        ...(role === 'lawyer' && {
          barNumber: profile?.barNumber,
          ...lawyerFields,
          yearsOfExperience: profile?.yearsOfExperience || 0,
          cases: { active: 0, completed: 0 },
          ratings: { average: 0, total: 0 }
        })
      }
    });

    await user.save();

    // Judges and lawyers wait for an admin; no token until they're approved
    if (user.status !== 'active') {
      return res.status(201).json({
        pendingApproval: true,
        message: 'Account created. An administrator will review it before you can log in.',
        user: publicUser(user)
      });
    }

    res.status(201).json({ token: signToken(user), user: publicUser(user) });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ message: error.message || 'Server error' });
  }
});

// @route   POST /api/auth/login
// @desc    Authenticate user & get token
// @access  Public
router.post('/login', [
  body('email').isEmail().withMessage('Please enter a valid email'),
  body('password').exists().withMessage('Password is required')
], async (req, res) => {
  try {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { email, password } = req.body;

    // Check if user exists
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(400).json({ message: 'Invalid credentials' });
    }

    // Check password
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(400).json({ message: 'Invalid credentials' });
    }

    // Only approved accounts can log in (checked after the password, so this doesn't reveal which emails exist)
    if (user.status !== 'active') {
      return res.status(403).json({
        code: 'ACCOUNT_NOT_ACTIVE',
        status: user.status,
        message: STATUS_MESSAGES[user.status] || 'Your account is not active.'
      });
    }

    res.json({ token: signToken(user), user: publicUser(user) });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   GET /api/auth/me
// @desc    Get current user
// @access  Private
router.get('/me', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('-password');
    // Same shape as login, so the frontend always gets `id`
    res.json({ ...user.toObject(), id: user._id });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   GET /api/auth/lawyers
// @desc    Get all lawyers (for scheduling)
// @access  Private
router.get('/lawyers', protect, async (req, res) => {
  try {
    const lawyers = await User.find({ role: 'lawyer', status: 'active' }).select('fullName email');
    res.json(lawyers);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

module.exports = router;