const router = require('express').Router();
const { google } = require('googleapis');
const db = require('../db');
const { verifyJWT, requireEditor } = require('../middleware/auth');

const GOOGLE_CLIENT_ID     = process.env.GOOGLE_CLIENT_ID;
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const GOOGLE_REDIRECT_URI  = process.env.GOOGLE_REDIRECT_URI;
// No default CC — Slack notifications are sufficient
const ALWAYS_CC = null;

function getOAuth2Client() {
  return new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI);
}

async function getGmailClient() {
  const { rows } = await db.query("SELECT google_tokens FROM settings WHERE brand_id = 'particle'");
  if (!rows[0]?.google_tokens) throw new Error('Google not connected');
  const tokens = typeof rows[0].google_tokens === 'string'
    ? JSON.parse(rows[0].google_tokens) : rows[0].google_tokens;
  const oauth2 = getOAuth2Client();
  oauth2.setCredentials(tokens);
  oauth2.on('tokens', async (newTokens) => {
    const merged = { ...tokens, ...newTokens };
    await db.query("UPDATE settings SET google_tokens = $1 WHERE brand_id = 'particle'", [JSON.stringify(merged)]);
  });
  return google.gmail({ version: 'v1', auth: oauth2 });
}

// Strip non-ASCII from email subjects to prevent encoding issues
function sanitizeSubject(subject) {
  if (!subject) return '';
  // Remove emojis, non-ASCII chars, em-dashes → plain ASCII
  return subject
    .replace(/[\u{1F600}-\u{1F9FF}]/gu, '')  // emojis
    .replace(/[\u{2600}-\u{27BF}]/gu, '')     // misc symbols
    .replace(/[\u{FE00}-\u{FE0F}]/gu, '')     // variation selectors
    .replace(/[\u{200D}]/gu, '')               // zero-width joiner
    .replace(/\u2014/g, '-')                    // em-dash → hyphen
    .replace(/\u2013/g, '-')                    // en-dash → hyphen
    .replace(/[^\x00-\x7F]/g, '')              // any remaining non-ASCII
    .trim();
}

// Build RFC 2822 email
function buildEmail({ to, cc, subject, htmlBody, from, skipDefaultCc, replyTo }) {
  const ccList = skipDefaultCc
    ? (cc || []).filter(Boolean).join(', ')
    : [ALWAYS_CC, ...(cc || [])].filter(Boolean).join(', ');
  const cleanSubject = sanitizeSubject(subject);
  const raw = [
    `From: ${from || 'tomer@particleformen.com'}`,
    `To: ${to}`,
    ccList ? `Cc: ${ccList}` : '',
    replyTo ? `Reply-To: ${replyTo}` : '',
    `Subject: ${cleanSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    '',
    htmlBody,
  ].filter(Boolean).join('\r\n');

  return Buffer.from(raw).toString('base64url');
}

router.use(verifyJWT);

// POST /api/gmail/send — send email from connected Google account: Editors and Admins only (30 Dec 2026)
router.post('/send', requireEditor, async (req, res) => {
  const { to, cc, subject, htmlBody, textBody, skipDefaultCc } = req.body;
  if (!to || !subject) return res.status(400).json({ error: 'to and subject required' });

  try {
    const gmail = await getGmailClient();
    const raw = buildEmail({
      to,
      cc: Array.isArray(cc) ? cc : (cc ? [cc] : []),
      subject,
      htmlBody: htmlBody || `<pre>${textBody || ''}</pre>`,
      from: 'tomer@particleformen.com',
      skipDefaultCc: !!skipDefaultCc,
    });

    const result = await gmail.users.messages.send({
      userId: 'me',
      requestBody: { raw },
    });

    res.json({ messageId: result.data.id, success: true });
  } catch (err) {
    console.error('Gmail send error:', err.message);
    if (err.message?.includes('insufficient')) {
      return res.status(403).json({ error: 'Gmail send permission not granted. Re-authorize in Settings.' });
    }
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
module.exports.getGmailClient = getGmailClient;
module.exports.sendEmail = async function sendEmail({ to, cc, subject, htmlBody, skipDefaultCc }) {
  try {
    const gmail = await getGmailClient();
    // an outside signer can't open our Drive: their mail gets their own download link instead (lib/signedPdf.js)
    htmlBody = await require('../lib/signedPdf').forSigner(htmlBody, to);
    const raw = buildEmail({ to, cc, subject, htmlBody, from: 'tomer@particleformen.com', skipDefaultCc });
    await gmail.users.messages.send({ userId: 'me', requestBody: { raw } });
    return true;
  } catch (err) {
    console.error('sendEmail error:', err.message);
    return false;
  }
};
