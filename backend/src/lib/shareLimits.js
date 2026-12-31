/**
 * Limits on a script's share link (31 Dec 2026). Anyone holding the link can press Play, and every reading costs money at the
 * voice service — there was no limit at all. Counted per link, so one link that travels too far never blocks the others, and
 * wide enough that a client reading, listening and editing normally never meets one.
 */
const rateLimit = require('express-rate-limit');

const MIN = 60 * 1000;
const link = (req) => String(req.params.token || '').slice(0, 120);
const make = (windowMs, max, error, keyGenerator) => rateLimit({ windowMs, max, standardHeaders: true, legacyHeaders: false, message: { error, code: 'too_many' }, keyGenerator });
const perPerson = (req) => `${req.ip}|${link(req)}`;

const LIMITS = { scene: { quarter: 40, day: 200 }, full: { quarter: 6, day: 20 }, comments: 60, saves: 900 };
const VOICE_MSG = 'This link has played a lot of voice-over. Please try again later';
const voiceScene = [make(15 * MIN, LIMITS.scene.quarter, VOICE_MSG, perPerson), make(24 * 60 * MIN, LIMITS.scene.day, VOICE_MSG, link)];
const voiceFull = [make(15 * MIN, LIMITS.full.quarter, VOICE_MSG, perPerson), make(24 * 60 * MIN, LIMITS.full.day, VOICE_MSG, link)];
const comments = make(15 * MIN, LIMITS.comments, 'That’s a lot of comments at once. Please wait a few minutes', perPerson);
const saves = make(15 * MIN, LIMITS.saves, 'Too many saves at once. Please wait a few minutes', perPerson);

module.exports = { voiceScene, voiceFull, comments, saves, LIMITS };
