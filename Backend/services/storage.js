// File storage for case documents, on Cloudinary.
// Files are uploaded as "authenticated" (private): they can only be opened through
// a short-lived signed link from getDownloadUrl(), never a permanent public URL.
const cloudinary = require('cloudinary').v2;

const LINK_LIFETIME_SECONDS = 10 * 60;

let configured = false;
const ensureConfigured = () => {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
    const err = new Error('File storage is not configured on this server');
    err.status = 503;
    throw err;
  }
  if (!configured) {
    cloudinary.config({
      cloud_name: CLOUDINARY_CLOUD_NAME,
      api_key: CLOUDINARY_API_KEY,
      api_secret: CLOUDINARY_API_SECRET,
      secure: true
    });
    configured = true;
  }
};

const isConfigured = () =>
  Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);

/**
 * Upload a file buffer into the case's folder.
 * Stored as resource_type "raw" so PDFs, Word files and images are all kept byte-for-byte.
 * Resolves to { publicId, bytes }.
 */
const uploadCaseFile = (buffer, { caseId, originalName }) => {
  ensureConfigured();
  // Keep the extension in the id (raw files need it) and make the name safe and unique
  const safeName = originalName.replace(/[^\w.-]+/g, '_').slice(-80);
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: `legal-ease/cases/${caseId}`,
        public_id: `${Date.now()}-${safeName}`,
        resource_type: 'raw',
        type: 'authenticated',
        overwrite: false
      },
      (error, result) => {
        if (error) return reject(error);
        resolve({ publicId: result.public_id, bytes: result.bytes });
      }
    );
    stream.end(buffer);
  });
};

/** A signed link to download one private file. It stops working after 10 minutes. */
const getDownloadUrl = (publicId) => {
  ensureConfigured();
  return cloudinary.utils.private_download_url(publicId, '', {
    resource_type: 'raw',
    type: 'authenticated',
    expires_at: Math.floor(Date.now() / 1000) + LINK_LIFETIME_SECONDS
  });
};

module.exports = { uploadCaseFile, getDownloadUrl, isConfigured, LINK_LIFETIME_SECONDS };
