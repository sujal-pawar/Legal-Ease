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

/**
 * Send one simple notification email. Never throws: returns true if sent.
 * `lines` are plain strings (escaped here); `link` is { url, text } for a button-style link.
 */
const sendNotification = async ({ to, subject, heading, lines = [], link }) => {
  if (!process.env.EMAIL_HOST || !to) return false;
  try {
    await transporter.sendMail({
      from: `"${process.env.EMAIL_FROM_NAME || 'Legal-Ease'}" <${process.env.EMAIL_FROM}>`,
      to,
      subject,
      html: `
        <h2>${escapeHtml(heading || subject)}</h2>
        ${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('')}
        ${link ? `<p><a href="${escapeHtml(link.url)}">${escapeHtml(link.text)}</a></p>` : ''}
        <p><small>Legal-Ease</small></p>
      `
    });
    return true;
  } catch (error) {
    console.error('Notification email failed:', error.message);
    return false;
  }
};

/** Tell everyone on a case (populated users with email) about a change. Resolves to the number sent. */
const sendCaseUpdate = async ({ recipients, efiledCase, subject, lines }) => {
  const url = `${process.env.FRONTEND_URL}/cases/${efiledCase._id}`;
  const results = await Promise.all(
    recipients
      .filter((r) => r && r.email)
      .map((r) => sendNotification({
        to: r.email,
        subject: `${efiledCase.caseNumber || 'Your case'}: ${subject}`,
        heading: subject,
        lines: [`Dear ${r.fullName},`, ...lines],
        link: { url, text: 'Open the case' }
      }))
  );
  return results.filter(Boolean).length;
};

emailService.sendNotification = sendNotification;
emailService.sendCaseUpdate = sendCaseUpdate;

module.exports = emailService;
module.exports.escapeHtml = escapeHtml;
