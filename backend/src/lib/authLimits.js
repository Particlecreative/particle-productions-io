/**
 * How often one place may try to sign in (30 Dec 2026).
 * The whole office shares one address, so the old "30 requests per 5 minutes" could lock everyone out on a busy morning
 * (a two-step login is two requests). Now only wrong tries count: 10 per e-mail, 60 per address. Wrong codes are also
 * counted per person (lib/twofa.js: 5, then 15 minutes).
 */
const rateLimit = require('express-rate-limit');

const FIVE_MIN = 5 * 60 * 1000;
const authMessage = { error: 'Too many tries. Please wait five minutes and try again' };
const authLimiter = [
  rateLimit({ windowMs: FIVE_MIN, max: 600, standardHeaders: true, legacyHeaders: false, message: authMessage }),
  rateLimit({ windowMs: FIVE_MIN, max: 60, standardHeaders: false, legacyHeaders: false, skipSuccessfulRequests: true, skip: (req) => req.method === 'GET', message: authMessage }),
];
const loginLimiter = rateLimit({
  windowMs: FIVE_MIN, max: 10, standardHeaders: false, legacyHeaders: false, skipSuccessfulRequests: true, message: authMessage,
  keyGenerator: (req) => `${req.ip}|${String(req.body?.email || '').trim().toLowerCase().slice(0, 120)}`,
});

module.exports = { authLimiter, loginLimiter };
