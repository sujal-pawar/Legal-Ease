const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const EFiledCase = require('../models/EFiledCase');
const User = require('../models/User');
const { caseFilterFor, canViewCase, canEditCaseDetails, isAssignedJudge } = require('../utils/caseAccess');
const multer = require('multer');
const storage = require('../services/storage');

// Case documents: kept in memory just long enough to send to Cloudinary
const ALLOWED_TYPES = {
  'application/pdf': 'PDF',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word',
  'image/jpeg': 'JPG',
  'image/png': 'PNG'
};
const MAX_FILE_MB = 10;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_TYPES[file.mimetype]) return cb(null, true);
    const err = new Error('Only PDF, Word (.docx), JPG and PNG files can be uploaded');
    err.status = 400;
    cb(err);
  }
});
// Turn multer errors (too big, wrong type) into a clear 400 instead of a 500
const uploadSingleFile = (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: `Files must be smaller than ${MAX_FILE_MB} MB` });
    }
    return res.status(err.status || 400).json({ message: err.message });
  });
};

const CASE_STATUSES = ['pending', 'approved', 'rejected', 'processing'];
// Fields a filer may change with PUT /:id. Everything else (status, judge, lawyer...) has its own route.
const EDITABLE_FIELDS = ['litigant', 'case'];

const populateCase = (query) => query
  .populate('assignedJudge', 'fullName email')
  .populate('assignedLawyer', 'fullName email')
  .populate('filedBy', 'fullName role')
  .populate('litigantUser', 'fullName email')
  .populate('timeline.performedBy', 'fullName');
const { body, validationResult } = require('express-validator');

// Validation middleware
const validateEFiledCase = [
  // Litigant validation
  body('litigant.name').notEmpty().withMessage('Litigant name is required'),
  body('litigant.mobileNumber').notEmpty().withMessage('Mobile number is required'),
  body('litigant.aadharNumber').notEmpty().withMessage('Aadhar number is required'),
  body('litigant.address').notEmpty().withMessage('Address is required'),
  body('litigant.state').notEmpty().withMessage('State is required'),
  body('litigant.district').notEmpty().withMessage('District is required'),
  
  // Case validation
  body('case.courtType').notEmpty().withMessage('Court type is required'),
  body('case.caseType').notEmpty().withMessage('Case type is required'),
  body('case.causeOfAction').notEmpty().withMessage('Cause of action is required'),
  body('case.dateOfAction').isISO8601().withMessage('Valid date of action is required'),
  body('case.subject').notEmpty().withMessage('Subject is required'),
  body('case.valuation').notEmpty().withMessage('Valuation is required'),
  body('case.causeAgainstWhom').notEmpty().withMessage('Cause against whom is required'),
  body('case.actDetails').notEmpty().withMessage('Act details are required'),
  body('case.sectionDetails').notEmpty().withMessage('Section details are required'),
  body('case.relief').notEmpty().withMessage('Relief sought is required')
];

// @route   POST /api/efiled-cases
// @desc    Create a new e-filed case
// @access  Private
router.post('/', protect, validateEFiledCase, async (req, res) => {
  try {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ 
        message: 'Validation Error',
        errors: errors.array() 
      });
    }

    // Create new case with timeline entry
    const caseData = {
      litigant: req.body.litigant,
      case: req.body.case,
      filedBy: req.user._id,
      timeline: [{
        action: 'Case Filed',
        description: 'New e-filing case submitted',
        performedBy: req.user._id
      }]
    };

    // If the person filing is a lawyer, assign them to the case automatically
    if (req.user.role === 'lawyer') {
      caseData.assignedLawyer = req.user._id;
    }
    // A litigant filing for themselves is the litigant on the case
    if (req.user.role === 'litigant') {
      caseData.litigantUser = req.user._id;
    }

    const savedCase = await new EFiledCase(caseData).save();
    const populatedCase = await populateCase(EFiledCase.findById(savedCase._id));

    res.status(201).json({
      message: 'Case filed successfully',
      case: populatedCase
    });
  } catch (error) {
    console.error('Error creating e-filed case:', error);
    
    // Handle mongoose validation errors
    if (error.name === 'ValidationError') {
      const validationErrors = Object.values(error.errors).map(err => ({
        field: err.path,
        message: err.message
      }));
      return res.status(400).json({
        message: 'Validation Error',
        errors: validationErrors
      });
    }

    // Handle duplicate key errors
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern)[0];
      return res.status(400).json({
        message: 'Duplicate Error',
        errors: [{
          field: field,
          message: `A case with this ${field.split('.').pop()} already exists`
        }]
      });
    }

    // Handle other errors
    console.error('Unhandled error:', error);
    res.status(500).json({ 
      message: 'Failed to create e-filed case. Please try again.',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/efiled-cases
// @desc    Get all e-filed cases (with filtering)
// @access  Private
router.get('/', protect, async (req, res) => {
  try {
    const { status, search, assigned } = req.query;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));

    // Every role only ever sees its own cases (admins see all)
    const filter = { ...caseFilterFor(req.user) };

    if (status) filter.status = status;

    // Admin queue of cases still waiting for a judge: ?assigned=false
    if (req.user.role === 'admin' && assigned === 'false') {
      filter.assignedJudge = null;
    }

    // Text search
    if (search) {
      filter.$text = { $search: search };
    }

    const eFiledCases = await EFiledCase.find(filter)
      .populate('assignedJudge', 'fullName')
      .populate('assignedLawyer', 'fullName')
      .sort({ filingDate: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const total = await EFiledCase.countDocuments(filter);

    res.json({
      eFiledCases,
      pagination: {
        total,
        page,
        pages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    console.error('Error fetching e-filed cases:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   GET /api/efiled-cases/:id
// @desc    Get e-filed case by ID
// @access  Private
router.get('/:id', protect, async (req, res) => {
  try {
    const eFiledCase = await populateCase(EFiledCase.findById(req.params.id));

    if (!eFiledCase) {
      return res.status(404).json({ message: 'E-filed case not found' });
    }
    if (!canViewCase(req.user, eFiledCase)) {
      return res.status(403).json({ message: 'Not authorized to view this case' });
    }

    res.json(eFiledCase);
  } catch (error) {
    console.error('Error fetching e-filed case:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   PUT /api/efiled-cases/:id
// @desc    Update e-filed case
// @access  Private
router.put('/:id', protect, async (req, res) => {
  try {
    const eFiledCase = await EFiledCase.findById(req.params.id);
    if (!eFiledCase) {
      return res.status(404).json({ message: 'E-filed case not found' });
    }

    if (!canEditCaseDetails(req.user, eFiledCase)) {
      return res.status(403).json({ message: 'Not authorized to update this case' });
    }

    // Only the filing details can be changed here; status, judge and lawyer have their own routes
    const changed = EDITABLE_FIELDS.filter((field) => req.body[field] !== undefined);
    if (changed.length === 0) {
      return res.status(400).json({ message: `Nothing to update. Editable fields: ${EDITABLE_FIELDS.join(', ')}` });
    }
    // Set sub-fields one by one (e.g. case.relief) so fields not sent are kept,
    // and only paths that exist in the schema are accepted.
    for (const field of changed) {
      const values = req.body[field];
      if (typeof values !== 'object' || values === null || Array.isArray(values)) {
        return res.status(400).json({ message: `${field} must be an object` });
      }
      for (const [key, value] of Object.entries(values)) {
        const path = `${field}.${key}`;
        if (!EFiledCase.schema.path(path)) {
          return res.status(400).json({ message: `Unknown field: ${path}` });
        }
        eFiledCase.set(path, value);
      }
    }
    eFiledCase.timeline.push({
      action: 'Case Updated',
      description: `Case details were modified (${changed.join(', ')})`,
      performedBy: req.user._id
    });
    await eFiledCase.save();

    res.json(await populateCase(EFiledCase.findById(eFiledCase._id)));
  } catch (error) {
    console.error('Error updating e-filed case:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   POST /api/efiled-cases/:id/documents
// @desc    Upload a document to a case. multipart/form-data with `file` (PDF, DOCX, JPG, PNG, max 10 MB) and optional `title`
// @access  Private (anyone who can view the case)
router.post('/:id/documents', protect, uploadSingleFile, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Attach a file in the "file" field' });
    }
    const eFiledCase = await EFiledCase.findById(req.params.id);
    if (!eFiledCase) {
      return res.status(404).json({ message: 'E-filed case not found' });
    }
    if (!canViewCase(req.user, eFiledCase)) {
      return res.status(403).json({ message: 'Not authorized to add documents to this case' });
    }

    const { publicId, bytes } = await storage.uploadCaseFile(req.file.buffer, {
      caseId: eFiledCase._id,
      originalName: req.file.originalname
    });

    const title = (req.body.title || req.file.originalname).trim().slice(0, 200);
    eFiledCase.documents.push({
      title,
      publicId,
      mimeType: req.file.mimetype,
      size: bytes,
      uploadedBy: req.user._id
    });
    eFiledCase.timeline.push({
      action: 'Document Added',
      description: `New document "${title}" was added`,
      performedBy: req.user._id
    });
    await eFiledCase.save();

    res.status(201).json(await populateCase(EFiledCase.findById(eFiledCase._id)));
  } catch (error) {
    console.error('Error adding document:', error.message);
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Could not upload the document' });
  }
});

// @route   GET /api/efiled-cases/:id/documents/:docId/url
// @desc    Get a short-lived signed link to open one document
// @access  Private (anyone who can view the case)
router.get('/:id/documents/:docId/url', protect, async (req, res) => {
  try {
    const eFiledCase = await EFiledCase.findById(req.params.id).select('documents assignedJudge assignedLawyer filedBy litigantUser');
    if (!eFiledCase) {
      return res.status(404).json({ message: 'E-filed case not found' });
    }
    if (!canViewCase(req.user, eFiledCase)) {
      return res.status(403).json({ message: 'Not authorized to view this case' });
    }
    const doc = eFiledCase.documents.id(req.params.docId);
    if (!doc) {
      return res.status(404).json({ message: 'Document not found' });
    }
    if (!doc.publicId) {
      // Added before real uploads existed; it only ever had a placeholder link
      return res.status(410).json({ message: 'This document was added before uploads were enabled and has no file. Please upload it again.' });
    }

    res.json({ url: storage.getDownloadUrl(doc.publicId), expiresInSeconds: storage.LINK_LIFETIME_SECONDS });
  } catch (error) {
    console.error('Error creating document link:', error.message);
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Server error' });
  }
});

// @route   PUT /api/efiled-cases/:id/status
// @desc    Update e-filed case status
// @access  Private/Admin/Judge
router.put('/:id/status', protect, authorize('admin', 'judge'), async (req, res) => {
  try {
    const { status } = req.body;
    if (!CASE_STATUSES.includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    const eFiledCase = await EFiledCase.findById(req.params.id);
    if (!eFiledCase) {
      return res.status(404).json({ message: 'E-filed case not found' });
    }
    if (req.user.role !== 'admin' && !isAssignedJudge(req.user, eFiledCase)) {
      return res.status(403).json({ message: 'Only the assigned judge can change this case' });
    }

    eFiledCase.status = status;
    eFiledCase.timeline.push({
      action: 'Status Updated',
      description: `Case status changed to ${status}`,
      performedBy: req.user._id
    });

    await eFiledCase.save();

    res.json(eFiledCase);
  } catch (error) {
    console.error('Error updating case status:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   PUT /api/efiled-cases/:id/action
// @desc    Judge action (Approve/Reject/Severity/HearingType)
// @access  Private/Judge
router.put('/:id/action', protect, async (req, res) => {
  try {
    if (req.user.role !== 'judge') {
      return res.status(403).json({ message: 'Only judges can perform this action' });
    }

    const { status, severity, hearingType, description } = req.body;
    if (status && !CASE_STATUSES.includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    const efiledCase = await EFiledCase.findById(req.params.id);

    if (!efiledCase) {
      return res.status(404).json({ message: 'Case not found' });
    }
    // Judges are assigned by an admin (PUT /:id/assign-judge); they can't pick up cases themselves
    if (!isAssignedJudge(req.user, efiledCase)) {
      return res.status(403).json({ message: 'This case is not assigned to you' });
    }

    // Update fields
    if (status) efiledCase.status = status;
    if (severity) efiledCase.severity = severity;
    if (hearingType) efiledCase.hearingType = hearingType;

    // Add to timeline
    efiledCase.timeline.push({
      action: status === 'approved' ? 'Case Accepted' : 'Case Status Updated',
      description: description || `Case categorized as ${severity} severity for ${hearingType} hearing.`,
      performedBy: req.user._id
    });

    await efiledCase.save();
    
    // Return populated case
    const updatedCase = await EFiledCase.findById(efiledCase._id)
      .populate('assignedJudge', 'fullName email')
      .populate('assignedLawyer', 'fullName email')
      .populate('timeline.performedBy', 'fullName');

    res.json(updatedCase);
  } catch (error) {
    console.error('Error in judge action:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/efiled-cases/:id/assign-judge
// @desc    Assign (or reassign) the judge for a case
// @access  Private/Admin
router.put('/:id/assign-judge', protect, authorize('admin'), async (req, res) => {
  try {
    const { judgeId } = req.body;
    if (!judgeId) {
      return res.status(400).json({ message: 'judgeId is required' });
    }

    const judge = await User.findById(judgeId).select('fullName role status');
    if (!judge || judge.role !== 'judge') {
      return res.status(400).json({ message: 'Selected user is not a judge' });
    }
    if (judge.status !== 'active') {
      return res.status(400).json({ message: 'This judge account is not active yet' });
    }

    const efiledCase = await EFiledCase.findById(req.params.id);
    if (!efiledCase) {
      return res.status(404).json({ message: 'Case not found' });
    }

    const reassigned = Boolean(efiledCase.assignedJudge);
    efiledCase.assignedJudge = judge._id;
    efiledCase.timeline.push({
      action: reassigned ? 'Judge Reassigned' : 'Judge Assigned',
      description: `Case assigned to ${judge.fullName}`,
      performedBy: req.user._id
    });
    await efiledCase.save();

    res.json(await populateCase(EFiledCase.findById(efiledCase._id)));
  } catch (error) {
    console.error('Error assigning judge:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;