const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  host: process.env.EMAIL_HOST,
  port: process.env.EMAIL_PORT,
  secure: process.env.EMAIL_SECURE === 'true',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

// Values typed by users (titles, names) must not be able to inject HTML into the email
const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ROLE_LABELS = { judge: 'Judge', lawyer: 'Lawyer', litigant: 'Litigant', admin: 'Administrator' };

const emailService = {
  /**
   * Email every participant a link to the hearing.
   * `meeting.participants` must be populated with { email, fullName, role }.
   * Resolves to { sent, failed }; it never throws, so a mail problem can't undo the scheduling.
   */
  sendMeetingInvitations: async (meeting) => {
    if (!process.env.EMAIL_HOST) {
      console.warn('Email is not configured (EMAIL_HOST missing); skipping hearing invitations');
      return { sent: 0, failed: meeting.participants.length };
    }

    const joinUrl = `${process.env.FRONTEND_URL}/meeting/${meeting._id}`;
    const when = new Date(meeting.scheduledAt);
    const results = await Promise.allSettled(
      meeting.participants
        .filter((p) => p && p.email)
        .map((p) =>
          transporter.sendMail({
            from: `"${process.env.EMAIL_FROM_NAME || 'Legal-Ease'}" <${process.env.EMAIL_FROM}>`,
            to: p.email,
            subject: `Hearing scheduled: ${meeting.title}`,
            html: `
              <h2>Online hearing</h2>
              <p>Dear ${escapeHtml(p.fullName)}, you are invited to attend an online hearing as the ${ROLE_LABELS[p.role] || 'participant'}.</p>
              <ul>
                <li><strong>Case:</strong> ${escapeHtml(meeting.caseNumber)}</li>
                <li><strong>Hearing:</strong> ${escapeHtml(meeting.title)}</li>
                <li><strong>Date:</strong> ${escapeHtml(when.toDateString())}</li>
                <li><strong>Time:</strong> ${escapeHtml(meeting.startTime || when.toTimeString().slice(0, 5))}</li>
                <li><strong>Duration:</strong> ${escapeHtml(meeting.durationMinutes)} minutes</li>
              </ul>
              <p><a href="${escapeHtml(joinUrl)}">Open the hearing</a> (log in to Legal-Ease to join).</p>
              <p><small>Please join 5 minutes before the scheduled time.</small></p>
            `
          })
        )
    );

    const failed = results.filter((r) => r.status === 'rejected');
    failed.forEach((r) => console.error('Hearing invitation failed:', r.reason?.message));
    return { sent: results.length - failed.length, failed: failed.length };
  }
};

module.exports = emailService;
module.exports.escapeHtml = escapeHtml;
