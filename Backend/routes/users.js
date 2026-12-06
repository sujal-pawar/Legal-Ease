const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const User = require('../models/User');
const { normalizeLawyerProfile } = require('../utils/lawyerProfile');

// @route   GET /api/users
// @desc    Get all users (with optional filtering)
// @access  Private/Admin
router.get('/', protect, authorize('admin'), async (req, res) => {
  try {
    const { role, status } = req.query;
    const filter = {};
    
    if (role) filter.role = role;
    if (status) filter.status = status;

    const users = await User.find(filter).select('-password');
    res.json(users);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   GET /api/users/:id
// @desc    Get user by ID
// @access  Private
router.get('/:id', protect, async (req, res) => {
  try {
    const isSelfOrAdmin = req.user.role === 'admin' || req.user._id.toString() === req.params.id;
    // Other users only get public fields, not phone numbers or addresses
    const fields = isSelfOrAdmin
      ? '-password'
      : 'fullName role profile.specialization profile.yearsOfExperience profile.courtId';
    const user = await User.findById(req.params.id).select(fields);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.json(user);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   PUT /api/users/:id
// @desc    Update user profile
// @access  Private
router.put('/:id', protect, async (req, res) => {
  try {
    // Check if user is updating their own profile or is an admin
    if (req.user._id.toString() !== req.params.id && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to update this profile' });
    }

    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const { fullName, email, profile } = req.body;
    if (fullName) user.fullName = fullName;
    if (email) user.email = email;

    if (profile && typeof profile === 'object') {
      // Lawyer matching fields are validated as a group
      const matching = normalizeLawyerProfile({
        specialization: profile.specialization,
        practiceLocations: profile.practiceLocations,
        bio: profile.bio
      });
      if (matching.error) {
        return res.status(400).json({ message: matching.error });
      }
      Object.assign(profile, matching);

      // The credentials an admin checked when approving the account can only be changed by an admin
      const VERIFIED_FIELDS = ['barNumber', 'courtId'];
      for (const [key, value] of Object.entries(profile)) {
        if (VERIFIED_FIELDS.includes(key) && req.user.role !== 'admin') {
          return res.status(403).json({ message: `Only an administrator can change ${key}` });
        }
        if (!User.schema.path(`profile.${key}`)) {
          return res.status(400).json({ message: `Unknown profile field: ${key}` });
        }
        user.set(`profile.${key}`, value);
      }
    }

    await user.save();
    const { password, ...safeUser } = user.toObject();
    res.json(safeUser);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   PUT /api/users/:id/status
// @desc    Update user status
// @access  Private/Admin
router.put('/:id/status', protect, authorize('admin'), async (req, res) => {
  try {
    const { status } = req.body;
    if (!['active', 'inactive', 'pending', 'suspended'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }
    if (req.user._id.toString() === req.params.id) {
      return res.status(400).json({ message: "You can't change your own account status" });
    }

    const user = await User.findByIdAndUpdate(
      req.params.id,
      { $set: { status } },
      { new: true }
    ).select('-password');

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json(user);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   DELETE /api/users/:id
// @desc    Delete user
// @access  Private/Admin
router.delete('/:id', protect, authorize('admin'), async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    await user.deleteOne(); // user.remove() no longer exists in Mongoose 7
    res.json({ message: 'User removed' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router; 