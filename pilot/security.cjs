'use strict';

const { createHash, randomBytes, scryptSync, timingSafeEqual } = require('node:crypto');

const SESSION_DURATION_MS = 8 * 60 * 60 * 1000;
const cookieName = 'loop_pilot_session';
const roleNames = Object.freeze({
  intake: 'Receiving',
  engineer: 'Engineering',
  ehs: 'EHS',
  reviewer: 'Disposition reviewer',
  dispatch: 'Custody coordinator',
  processing: 'Processing',
  finance: 'Finance',
  audit: 'Audit',
  admin: 'Site administration'
});

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function secret() {
  return randomBytes(32).toString('base64url');
}

function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return salt + '.' + scryptSync(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('hex');
}

const fallbackHash = hashPassword(secret());

function verifyPassword(password, stored) {
  if (typeof password !== 'string' || password.length === 0 || password.length > 128) return false;
  const [salt, digest] = (stored || fallbackHash).split('.');
  const actual = Buffer.from(hashPassword(password, salt).split('.')[1], 'hex');
  const expected = Buffer.from(digest, 'hex');
  return timingSafeEqual(actual, expected) && !!stored;
}

function sessionToken(request) {
  const expression = new RegExp('(^|;\\s*)' + cookieName + '=([A-Za-z0-9_-]{43})(?=;|$)');
  return request.headers.cookie?.match(expression)?.[2] || null;
}

function cookie(token, secure, duration = SESSION_DURATION_MS / 1000) {
  return cookieName + '=' + token + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + duration + (secure ? '; Secure' : '');
}

module.exports = { SESSION_DURATION_MS, roleNames, sha256, secret, hashPassword, verifyPassword, sessionToken, cookie };
