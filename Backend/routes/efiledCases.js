const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const EFiledCase = require('../models/EFiledCase');
const User = require('../models/User');
const { caseFilterFor, canViewCase, canEditCaseDetails, isAssignedJudge, caseForUser, sameId } = require('../utils/caseAccess');
const multer = require('multer');
const storage = require('../services/storage');
const emailService = require('../services/email');
const { checkHearingTime, createOnlineHearing, cancelUpcomingHearings } = require('../services/hearings');
const { isValidCategory, isValidSubType, categoryFromLabel } = require('../constants/caseCategories');
const { isValidState } = require('../constants/indiaStates');
const Meeting = require('../models/Meeting');
const { DISPOSAL_OUTCOMES } = EFiledCase;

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

// Statuses a judge or admin can set directly. `draft` and `disposed` have their own routes.
const CASE_STATUSES = ['pending', 'approved', 'rejected', 'processing'];
// A judge can only run hearings on a case that has been accepted and isn't closed
const ACTIVE_STATUSES = ['approved', 'processing'];
// Fields a filer may change with PUT /:id. Everything else (status, judge, lawyer...) has its own route.
const EDITABLE_FIELDS = ['litigant', 'case'];

const populateCase = (query) => query
  .populate('assignedJudge', 'fullName email')
  .populate('assignedLawyer', 'fullName email')
  .populate('filedBy', 'fullName role')
  .populate('litigantUser', 'fullName email')
  .populate('timeline.performedBy', 'fullName');

// Every case sent to a client goes through this, so judge-only fields never leak
const sendCase = (res, user, efiledCase, status = 200) => res.status(status).json(caseForUser(user, efiledCase));

/** Category from the request body, or derived from the old free-text case type. Returns { category, subType } or { error }. */
const readCategory = (reqBody, fallbackCaseType) => {
  const category = reqBody.category || categoryFromLabel(fallbackCaseType);
  if (category == null) return {};
  if (!isValidCategory(category)) return { error: 'Unknown case category' };
  const subType = reqBody.subType || undefined;
  if (subType && !isValidSubType(category, subType)) return { error: 'Unknown sub-type for this category' };
  return { category, subType };
};

/** Load a case for a route only its assigned judge may use. Sends the error response and returns null on failure. */
const loadCaseForJudge = async (req, res, { activeOnly = true } = {}) => {
  const efiledCase = await populateCase(EFiledCase.findById(req.params.id));
  if (!efiledCase) {
    res.status(404).json({ message: 'Case not found' });
    return null;
  }
  if (!isAssignedJudge(req.user, efiledCase)) {
    res.status(403).json({ message: 'Only the judge assigned to this case can do this' });
    return null;
  }
  if (activeOnly && !ACTIVE_STATUSES.includes(efiledCase.status)) {
    res.status(400).json({ message: `Not possible while the case is ${efiledCase.status}` });
    return null;
  }
  return efiledCase;
};

/** The lawyer and the litigant account on a case (populated), for notification emails. */
const caseParties = (efiledCase) => [efiledCase.assignedLawyer, efiledCase.litigantUser].filter((u) => u && u.email);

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

    const categoryInfo = readCategory(req.body, req.body.case?.caseType);
    if (categoryInfo.error) {
      return res.status(400).json({ message: categoryInfo.error });
    }

    // Create new case with timeline entry
    const caseData = {
      litigant: req.body.litigant,
      case: req.body.case,
      category: categoryInfo.category,
      subType: categoryInfo.subType,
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
      case: caseForUser(req.user, populatedCase)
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

// ?sort= options for the case list
const SORTS = {
  filingDate: { filingDate: -1 },
  priority: { priority: -1, 'nextHearing.date': 1, filingDate: -1 },
  // Cases with no hearing date sort last
  nextHearing: { 'nextHearing.date': 1, priority: -1 }
};

// @route   GET /api/efiled-cases
// @desc    Get all e-filed cases (with filtering)
//          ?status= &category= &severity= &tag= (judges) &search= &sort=filingDate|priority|nextHearing
// @access  Private
router.get('/', protect, async (req, res) => {
  try {
    const { status, search, assigned, category, severity, tag, sort } = req.query;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));

    // Every role only ever sees its own cases (admins see all)
    const filter = { ...caseFilterFor(req.user) };

    if (status) filter.status = status;

    if (category) filter.category = category;
    if (severity) filter.severity = severity;
    // Tags are private to judges, so only judges can filter by them
    if (tag && req.user.role === 'judge') filter.tags = String(tag).toLowerCase();

    // Admin queue of filed cases still waiting for a judge: ?assigned=false (drafts aren't filed yet)
    if (req.user.role === 'admin' && assigned === 'false') {
      filter.assignedJudge = null;
      filter.status = { $ne: 'draft' };
    }

    // Text search
    if (search) {
      filter.$text = { $search: search };
    }

    const eFiledCases = await EFiledCase.find(filter)
      .populate('assignedJudge', 'fullName')
      .populate('assignedLawyer', 'fullName')
      .sort(SORTS[sort] || SORTS.filingDate)
      .skip((page - 1) * limit)
      .limit(limit);

    const total = await EFiledCase.countDocuments(filter);

    res.json({
      eFiledCases: eFiledCases.map((c) => caseForUser(req.user, c)),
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

    sendCase(res, req.user, eFiledCase);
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

    sendCase(res, req.user, await populateCase(EFiledCase.findById(eFiledCase._id)));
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

    sendCase(res, req.user, await populateCase(EFiledCase.findById(eFiledCase._id)), 201);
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

    sendCase(res, req.user, eFiledCase);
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

    sendCase(res, req.user, updatedCase);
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

    sendCase(res, req.user, await populateCase(EFiledCase.findById(efiledCase._id)));
  } catch (error) {
    console.error('Error assigning judge:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// Drafts: created when a lawyer accepts a litigant's request (routes/caseRequests.js)
// ---------------------------------------------------------------------------

// @route   PUT /api/efiled-cases/:id/litigant-details
// @desc    The litigant fills in their own details on a draft their lawyer is preparing.
//          Body: { name, mobileNumber, aadharNumber, address, state, district }
// @access  Private (the draft's litigant)
router.put('/:id/litigant-details', protect, authorize('litigant'), async (req, res) => {
  try {
    const efiledCase = await populateCase(EFiledCase.findById(req.params.id));
    if (!efiledCase) {
      return res.status(404).json({ message: 'Case not found' });
    }
    if (!sameId(efiledCase.litigantUser, req.user)) {
      return res.status(403).json({ message: 'Only the litigant on this case can add these details' });
    }
    if (efiledCase.status !== 'draft') {
      return res.status(400).json({ message: 'This case has been filed. Ask your lawyer to change the details.' });
    }

    const text = (v) => (typeof v === 'string' ? v.trim() : '');
    const details = {
      name: text(req.body.name),
      mobileNumber: text(req.body.mobileNumber).replace(/\s+/g, ''),
      aadharNumber: text(req.body.aadharNumber).replace(/\s+/g, ''),
      address: text(req.body.address),
      state: text(req.body.state),
      district: text(req.body.district)
    };
    const problems = [];
    if (details.name.length < 2) problems.push('Name must be at least 2 characters');
    if (!/^\d{10}$/.test(details.mobileNumber)) problems.push('Mobile number must be 10 digits');
    if (!/^\d{12}$/.test(details.aadharNumber)) problems.push('Aadhaar number must be 12 digits');
    if (details.address.length < 5) problems.push('Please enter your full address');
    if (!isValidState(details.state)) problems.push('Choose a valid state');
    if (!details.district || details.district.length > 60) problems.push('District is required');
    if (problems.length) {
      return res.status(400).json({ message: problems[0], errors: problems.map((msg) => ({ msg })) });
    }

    for (const [key, value] of Object.entries(details)) efiledCase.set(`litigant.${key}`, value);
    const firstTime = !efiledCase.intake?.litigantDetailsAt;
    efiledCase.set('intake.litigantDetailsAt', new Date());
    efiledCase.timeline.push({
      action: firstTime ? 'Litigant Details Added' : 'Litigant Details Updated',
      description: 'The litigant filled in their personal details for the filing',
      performedBy: req.user._id
    });
    await efiledCase.save();

    // Let the lawyer know the client has done their part
    if (firstTime && efiledCase.assignedLawyer?.email) {
      await emailService.sendNotification({
        to: efiledCase.assignedLawyer.email,
        subject: `${details.name} added their details`,
        heading: 'Your client has added their details',
        lines: [
          `Dear ${efiledCase.assignedLawyer.fullName},`,
          `${details.name} has filled in their personal details for the case you accepted.`,
          'Review them, check any documents they uploaded, then complete and file the case.'
        ],
        link: { url: `${process.env.FRONTEND_URL}/cases/${efiledCase._id}`, text: 'Open the case' }
      });
    }

    sendCase(res, req.user, await populateCase(EFiledCase.findById(efiledCase._id)));
  } catch (error) {
    console.error('Error saving litigant details:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   PUT /api/efiled-cases/:id/submit
// @desc    File a draft case: body { litigant, case, category?, subType? } with the full filing details
// @access  Private (the draft's lawyer)
router.put('/:id/submit', protect, authorize('lawyer'), validateEFiledCase, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ message: 'Validation Error', errors: errors.array() });
    }
    const efiledCase = await EFiledCase.findById(req.params.id);
    if (!efiledCase) {
      return res.status(404).json({ message: 'Case not found' });
    }
    if (!sameId(efiledCase.assignedLawyer, req.user)) {
      return res.status(403).json({ message: 'Only the lawyer on this case can file it' });
    }
    if (efiledCase.status !== 'draft') {
      return res.status(400).json({ message: 'This case has already been filed' });
    }

    const categoryInfo = readCategory({
      category: req.body.category || efiledCase.category,
      subType: req.body.subType || efiledCase.subType
    }, req.body.case?.caseType);
    if (categoryInfo.error) {
      return res.status(400).json({ message: categoryInfo.error });
    }

    // Copy only known filing fields
    for (const group of ['litigant', 'case']) {
      for (const [key, value] of Object.entries(req.body[group] || {})) {
        if (EFiledCase.schema.path(`${group}.${key}`)) efiledCase.set(`${group}.${key}`, value);
      }
    }
    efiledCase.category = categoryInfo.category;
    efiledCase.subType = categoryInfo.subType;
    efiledCase.status = 'pending';
    efiledCase.filingDate = new Date();
    efiledCase.timeline.push({
      action: 'Case Filed',
      description: 'Draft completed and filed by the lawyer',
      performedBy: req.user._id
    });
    await efiledCase.save();

    sendCase(res, req.user, await populateCase(EFiledCase.findById(efiledCase._id)));
  } catch (error) {
    if (error.name === 'ValidationError') {
      return res.status(400).json({
        message: 'Validation Error',
        errors: Object.values(error.errors).map((e) => ({ field: e.path, message: e.message }))
      });
    }
    console.error('Error filing draft case:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// Case lifecycle (assigned judge only): next hearing, disposal, judgment, notes, tags
// ---------------------------------------------------------------------------

// @route   PUT /api/efiled-cases/:id/next-hearing
// @desc    Fix the next hearing date. Body: { date (ISO), hearingType, durationMinutes?, note?,
//          lastOutcome?, lastSummary? } where lastOutcome/lastSummary describe the hearing just held
// @access  Private (assigned judge)
router.put('/:id/next-hearing', protect, authorize('judge'), async (req, res) => {
  try {
    const efiledCase = await loadCaseForJudge(req, res);
    if (!efiledCase) return;

    const { date, hearingType, durationMinutes = 60, note, lastOutcome, lastSummary } = req.body;
    if (!['online', 'offline'].includes(hearingType)) {
      return res.status(400).json({ message: 'hearingType must be online or offline' });
    }
    const timeError = checkHearingTime(date, durationMinutes);
    if (timeError) {
      return res.status(400).json({ message: timeError });
    }

    const previous = efiledCase.nextHearing?.date ? efiledCase.nextHearing : null;
    if (previous) {
      if (previous.date.getTime() <= Date.now()) {
        // The previous hearing has happened: keep it in the case history
        efiledCase.hearings.push({
          date: previous.date,
          hearingType: previous.hearingType,
          meeting: previous.meeting,
          outcome: (lastOutcome || 'Adjourned').toString().slice(0, 100),
          summary: lastSummary ? String(lastSummary).slice(0, 2000) : undefined,
          recordedBy: req.user._id
        });
        if (previous.meeting) {
          await Meeting.updateOne({ _id: previous.meeting, status: { $in: ['scheduled', 'ongoing'] } }, { $set: { status: 'completed' } });
        }
      } else if (previous.meeting) {
        // Moving a hearing that hasn't happened yet: its video room is no longer needed
        await Meeting.updateOne({ _id: previous.meeting }, { $set: { status: 'cancelled' } });
      }
    }

    let hearing = null;
    if (hearingType === 'online') {
      hearing = await createOnlineHearing({
        efiledCase,
        judge: req.user,
        scheduledAt: date,
        durationMinutes,
        title: `Hearing: ${efiledCase.caseNumber}`
      });
    }

    const when = new Date(date);
    efiledCase.nextHearing = { date: when, hearingType, meeting: hearing?.meeting._id };
    efiledCase.hearingType = hearingType;
    efiledCase.status = 'processing';
    efiledCase.timeline.push({
      action: previous && previous.date.getTime() > Date.now() ? 'Hearing Rescheduled' : 'Next Hearing Fixed',
      description: `${hearingType === 'online' ? 'Online' : 'In-court'} hearing on ${when.toDateString()}${note ? `: ${String(note).slice(0, 300)}` : ''}`,
      performedBy: req.user._id
    });
    await efiledCase.save();

    // Online hearings already emailed everyone an invitation with the link
    if (hearingType === 'offline') {
      await emailService.sendCaseUpdate({
        recipients: caseParties(efiledCase),
        efiledCase,
        subject: 'Next hearing date fixed',
        lines: [
          `The next hearing is in court on ${when.toDateString()} at ${when.toTimeString().slice(0, 5)}.`,
          ...(note ? [`Note from the court: ${note}`] : [])
        ]
      });
    }

    sendCase(res, req.user, await populateCase(EFiledCase.findById(efiledCase._id)));
  } catch (error) {
    console.error('Error fixing next hearing:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   PUT /api/efiled-cases/:id/dispose
// @desc    Close the case. Body: { outcome: allowed|dismissed|withdrawn|settled, summary? }
// @access  Private (assigned judge)
router.put('/:id/dispose', protect, authorize('judge'), async (req, res) => {
  try {
    const efiledCase = await loadCaseForJudge(req, res);
    if (!efiledCase) return;

    const { outcome, summary } = req.body;
    if (!DISPOSAL_OUTCOMES.includes(outcome)) {
      return res.status(400).json({ message: `outcome must be one of: ${DISPOSAL_OUTCOMES.join(', ')}` });
    }

    // A hearing that already happened goes into the history; future ones are cancelled
    const previous = efiledCase.nextHearing?.date ? efiledCase.nextHearing : null;
    if (previous && previous.date.getTime() <= Date.now()) {
      efiledCase.hearings.push({
        date: previous.date,
        hearingType: previous.hearingType,
        meeting: previous.meeting,
        outcome: 'Final hearing',
        recordedBy: req.user._id
      });
    }
    await cancelUpcomingHearings(efiledCase._id);
    efiledCase.nextHearing = undefined;

    efiledCase.status = 'disposed';
    efiledCase.disposal = { date: new Date(), outcome, summary: summary ? String(summary).slice(0, 2000) : undefined };
    efiledCase.timeline.push({
      action: 'Case Disposed',
      description: `Disposed: ${outcome}`,
      performedBy: req.user._id
    });
    await efiledCase.save();

    await emailService.sendCaseUpdate({
      recipients: caseParties(efiledCase),
      efiledCase,
      subject: 'Case disposed',
      lines: [
        `The court has disposed of this case. Outcome: ${outcome}.`,
        ...(summary ? [String(summary)] : []),
        'If a judgment is uploaded you can download it from the case page.'
      ]
    });

    sendCase(res, req.user, await populateCase(EFiledCase.findById(efiledCase._id)));
  } catch (error) {
    console.error('Error disposing case:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   POST /api/efiled-cases/:id/judgment
// @desc    Upload the judgment or order. multipart: `file` (PDF/DOCX/JPG/PNG, 10 MB), optional `summary`
// @access  Private (assigned judge)
router.post('/:id/judgment', protect, authorize('judge'), uploadSingleFile, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Attach the judgment in the "file" field' });
    }
    const efiledCase = await populateCase(EFiledCase.findById(req.params.id));
    if (!efiledCase) {
      return res.status(404).json({ message: 'Case not found' });
    }
    if (!isAssignedJudge(req.user, efiledCase)) {
      return res.status(403).json({ message: 'Only the judge assigned to this case can upload its judgment' });
    }
    if (![...ACTIVE_STATUSES, 'disposed'].includes(efiledCase.status)) {
      return res.status(400).json({ message: `Not possible while the case is ${efiledCase.status}` });
    }

    const { publicId, bytes } = await storage.uploadCaseFile(req.file.buffer, {
      caseId: `${efiledCase._id}/judgment`,
      originalName: req.file.originalname
    });
    const replacing = Boolean(efiledCase.judgment?.publicId);
    efiledCase.judgment = {
      publicId,
      mimeType: req.file.mimetype,
      size: bytes,
      summary: req.body.summary ? String(req.body.summary).slice(0, 2000) : undefined,
      deliveredAt: new Date(),
      uploadedBy: req.user._id
    };
    efiledCase.timeline.push({
      action: replacing ? 'Judgment Replaced' : 'Judgment Uploaded',
      description: 'The judgment is available on the case page',
      performedBy: req.user._id
    });
    await efiledCase.save();

    await emailService.sendCaseUpdate({
      recipients: caseParties(efiledCase),
      efiledCase,
      subject: 'Judgment available',
      lines: ['The judgment for this case has been uploaded. Log in to download it.']
    });

    sendCase(res, req.user, await populateCase(EFiledCase.findById(efiledCase._id)), 201);
  } catch (error) {
    console.error('Error uploading judgment:', error.message);
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Could not upload the judgment' });
  }
});

// @route   GET /api/efiled-cases/:id/judgment/url
// @desc    Short-lived signed link to the judgment
// @access  Private (anyone who can view the case)
router.get('/:id/judgment/url', protect, async (req, res) => {
  try {
    const efiledCase = await EFiledCase.findById(req.params.id).select('judgment assignedJudge assignedLawyer filedBy litigantUser');
    if (!efiledCase) {
      return res.status(404).json({ message: 'Case not found' });
    }
    if (!canViewCase(req.user, efiledCase)) {
      return res.status(403).json({ message: 'Not authorized to view this case' });
    }
    if (!efiledCase.judgment?.publicId) {
      return res.status(404).json({ message: 'No judgment has been uploaded yet' });
    }
    res.json({ url: storage.getDownloadUrl(efiledCase.judgment.publicId), expiresInSeconds: storage.LINK_LIFETIME_SECONDS });
  } catch (error) {
    console.error('Error creating judgment link:', error.message);
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Server error' });
  }
});

// @route   POST /api/efiled-cases/:id/notes
// @desc    Add a private judge note. Body: { text }
// @access  Private (assigned judge)
router.post('/:id/notes', protect, authorize('judge'), async (req, res) => {
  try {
    const efiledCase = await loadCaseForJudge(req, res, { activeOnly: false });
    if (!efiledCase) return;
    const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 2000) {
      return res.status(400).json({ message: 'A note must be between 1 and 2000 characters' });
    }
    efiledCase.judgeNotes.push({ text, createdBy: req.user._id });
    await efiledCase.save();
    res.status(201).json({ judgeNotes: efiledCase.judgeNotes });
  } catch (error) {
    console.error('Error adding note:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   DELETE /api/efiled-cases/:id/notes/:noteId
// @access  Private (assigned judge)
router.delete('/:id/notes/:noteId', protect, authorize('judge'), async (req, res) => {
  try {
    const efiledCase = await loadCaseForJudge(req, res, { activeOnly: false });
    if (!efiledCase) return;
    const note = efiledCase.judgeNotes.id(req.params.noteId);
    if (!note) {
      return res.status(404).json({ message: 'Note not found' });
    }
    note.deleteOne();
    await efiledCase.save();
    res.json({ judgeNotes: efiledCase.judgeNotes });
  } catch (error) {
    console.error('Error deleting note:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

const MAX_TAGS = 10;

// @route   PUT /api/efiled-cases/:id/tags
// @desc    Replace the judge's tags. Body: { tags: string[] } (lower-cased, max 10, 30 chars each)
// @access  Private (assigned judge)
router.put('/:id/tags', protect, authorize('judge'), async (req, res) => {
  try {
    const efiledCase = await loadCaseForJudge(req, res, { activeOnly: false });
    if (!efiledCase) return;
    if (!Array.isArray(req.body.tags)) {
      return res.status(400).json({ message: 'tags must be an array of strings' });
    }
    const tags = [...new Set(
      req.body.tags
        .filter((t) => typeof t === 'string')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean)
    )];
    if (tags.length > MAX_TAGS || tags.some((t) => t.length > 30)) {
      return res.status(400).json({ message: `Use at most ${MAX_TAGS} tags of up to 30 characters` });
    }
    efiledCase.tags = tags;
    await efiledCase.save();
    res.json({ tags: efiledCase.tags });
  } catch (error) {
    console.error('Error updating tags:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;