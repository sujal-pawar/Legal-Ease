const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');     

const userSchema = new mongoose.Schema({
  email: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true
  },
  password: {
    type: String,
    required: true
  },
  fullName: {
    type: String,
    required: true
  },
  role: {
    type: String,
    enum: ['judge', 'lawyer', 'litigant', 'admin'],
    required: true
  },
  status: {
    type: String,
    enum: ['active', 'inactive', 'pending', 'suspended'],
    default: 'pending'
  },
  profile: {
    phoneNumber: String,
    address: String,
    // Judge specific fields
    courtId: String,
    jurisdiction: [String],
    // Lawyer specific fields
    barNumber: String,
    // Case category keys from constants/caseCategories.js, e.g. ['criminal', 'family']
    specialization: [String],
    yearsOfExperience: Number,
    // Where the lawyer practises. An empty district means the whole state.
    practiceLocations: [{
      _id: false,
      state: { type: String, trim: true },
      district: { type: String, trim: true, default: '' }
    }],
    bio: { type: String, maxlength: 600 },
    education: [{
      degree: String,
      institution: String,
      year: Number
    }],
    cases: {
      active: { type: Number, default: 0 },
      completed: { type: Number, default: 0 }
    },
    ratings: {
      average: { type: Number, default: 0 },
      total: { type: Number, default: 0 }
    }
  }
}, {
  timestamps: true
});

// Hash password before saving
userSchema.pre('save', async function(next) {
  if (!this.isModified('password')) return next();
  
  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error) {
    next(error);
  }
});

// Method to compare password
userSchema.methods.comparePassword = async function(candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model('User', userSchema); 