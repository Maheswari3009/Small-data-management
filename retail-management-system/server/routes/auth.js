import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import db from '../db/index.js';
import { requireAuth, getJwtSecret } from '../middleware/auth.js';
import { sendOtpEmail, isEmailConfigured } from '../utils/mailer.js';

const router = express.Router();

const OTP_EXPIRY_MINUTES = 10;
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_OTP_ATTEMPTS = 5;
const VERIFICATION_TOKEN_MINUTES = 15;
const OTP_IP_WINDOW_MS = 15 * 60 * 1000;
const OTP_IP_MAX_REQUESTS = 15;
const otpIpTracker = new Map();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const isValidEmail = (email) => EMAIL_RE.test(String(email || '').trim());

const checkOtpIpRateLimit = (ip) => {
  const now = Date.now();
  const key = ip || 'unknown';
  const entry = otpIpTracker.get(key) || { timestamps: [] };
  entry.timestamps = entry.timestamps.filter(ts => now - ts < OTP_IP_WINDOW_MS);
  if (entry.timestamps.length >= OTP_IP_MAX_REQUESTS) {
    return false;
  }
  entry.timestamps.push(now);
  otpIpTracker.set(key, entry);
  return true;
};

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const getCookieOptions = () => {
  const isSecure = process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isSecure,
    sameSite: process.env.COOKIE_SAMESITE || 'lax',
    path: '/'
  };
};

const setAuthCookie = (res, token) => {
  res.cookie('token', token, {
    ...getCookieOptions(),
    maxAge: 24 * 60 * 60 * 1000
  });
};

const formatUserResponse = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  username: user.username,
  role: user.role,
  shop_id: user.shop_id,
  contact: user.contact || '',
  email_verified: Boolean(user.email_verified),
  voice_enabled: user.voice_enabled === undefined ? true : Boolean(user.voice_enabled),
  voice_language: ['en', 'te', 'hi'].includes(user.voice_language) ? user.voice_language : 'en',
  target_profit_margin: user.target_profit_margin !== undefined && user.target_profit_margin !== null ? Number(user.target_profit_margin) : 40,
  branch_name: user.branch_name || 'Main Branch',
  shop_name: user.shop_name || ''
});

// @route   GET /api/auth/otp-status
// @desc    Let frontend know whether SMTP email OTP delivery is configured (no secrets exposed)
// @access  Public
router.get('/otp-status', (req, res) => {
  return res.json({
    smtp_configured: isEmailConfigured()
  });
});

// @route   POST /api/auth/send-otp
// @desc    Send a 6-digit OTP to any valid unregistered email address for owner registration
// @access  Public
router.post('/send-otp', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();

  if (!email || !isValidEmail(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address (e.g., Gmail, Outlook, Yahoo, or business email).' });
  }

  if (!checkOtpIpRateLimit(req.ip)) {
    return res.status(429).json({
      error: 'Too many OTP requests from this network. Please wait a few minutes and try again.'
    });
  }

  try {
    // Opportunistically clean up expired OTP rows
    db.prepare(`DELETE FROM email_otps WHERE expires_at < ?`).run(new Date().toISOString());

    // Prevent duplicate registration for already-registered owner emails
    const existingOwner = db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(email);
    if (existingOwner) {
      return res.status(409).json({ error: 'An account with this email address is already registered. Please sign in.' });
    }

    // Enforce resend cooldown
    const recentOtp = db.prepare(`
      SELECT id, created_at FROM email_otps
      WHERE email = ? AND purpose = 'owner_registration'
      ORDER BY id DESC LIMIT 1
    `).get(email);

    if (recentOtp && recentOtp.created_at) {
      const createdMs = new Date(String(recentOtp.created_at).replace(' ', 'T') + 'Z').getTime();
      const elapsedSec = (Date.now() - createdMs) / 1000;
      if (elapsedSec < RESEND_COOLDOWN_SECONDS) {
        const waitSec = Math.ceil(RESEND_COOLDOWN_SECONDS - elapsedSec);
        return res.status(429).json({
          error: `Please wait ${waitSec} seconds before requesting a new OTP.`,
          retry_after: waitSec
        });
      }
    }

    // Check SMTP configuration before storing OTP
    if (!isEmailConfigured()) {
      return res.status(503).json({
        error: 'Email OTP service is not configured on the server yet. Ask the administrator to set SMTP_USER and SMTP_PASS (Gmail App Password) in server/.env.',
        code: 'SMTP_NOT_CONFIGURED'
      });
    }

    // Generate cryptographically secure 6-digit OTP and hash it
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = bcrypt.hashSync(otp, 10);
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000).toISOString();

    // Send email first so we don't lock the user in cooldown if SMTP fails
    await sendOtpEmail({ to: email, otp, expiryMinutes: OTP_EXPIRY_MINUTES });

    // Invalidate previous unverified OTPs for this email
    db.prepare(`
      DELETE FROM email_otps
      WHERE email = ? AND purpose = 'owner_registration'
    `).run(email);

    db.prepare(`
      INSERT INTO email_otps (email, otp_hash, purpose, expires_at, attempts)
      VALUES (?, ?, 'owner_registration', ?, 0)
    `).run(email, otpHash, expiresAt);

    return res.json({
      message: `Verification OTP sent to ${email}. Please check your inbox and spam folder.`,
      expires_in_seconds: OTP_EXPIRY_MINUTES * 60,
      resend_cooldown_seconds: RESEND_COOLDOWN_SECONDS
    });
  } catch (error) {
    console.error('Error sending OTP:', error);
    if (error.code === 'SMTP_NOT_CONFIGURED') {
      return res.status(503).json({ error: error.message, code: 'SMTP_NOT_CONFIGURED' });
    }
    if (error.code === 'EAUTH') {
      return res.status(502).json({
        error: 'Gmail SMTP authentication failed. Please check SMTP_USER and ensure SMTP_PASS is a valid 16-character Google App Password (not your normal Gmail password).'
      });
    }
    return res.status(500).json({ error: 'Failed to send OTP email. Please verify SMTP settings and try again.' });
  }
});

// @route   POST /api/auth/verify-otp
// @desc    Verify OTP sent to Gmail and issue a short-lived registration verification token
// @access  Public
router.post('/verify-otp', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const otp = String(req.body.otp || '').trim();

  if (!email || !isValidEmail(email) || !/^\d{6}$/.test(otp)) {
    return res.status(400).json({ error: 'Please enter a valid email address and 6-digit OTP code.' });
  }

  try {
    const record = db.prepare(`
      SELECT * FROM email_otps
      WHERE email = ? AND purpose = 'owner_registration'
      ORDER BY id DESC LIMIT 1
    `).get(email);

    if (!record) {
      return res.status(400).json({ error: 'No OTP request found for this email. Please request a new OTP.' });
    }

    if (record.verified_at) {
      return res.status(400).json({ error: 'This OTP has already been verified. Please complete registration or request a new OTP.' });
    }

    if (new Date(record.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ error: 'OTP has expired. Please click Resend OTP to get a new code.' });
    }

    if (record.attempts >= MAX_OTP_ATTEMPTS) {
      return res.status(429).json({ error: 'Maximum verification attempts exceeded. Please request a new OTP.' });
    }

    const isMatch = bcrypt.compareSync(otp, record.otp_hash);
    if (!isMatch) {
      const nextAttempts = record.attempts + 1;
      db.prepare('UPDATE email_otps SET attempts = ? WHERE id = ?').run(nextAttempts, record.id);
      const remaining = Math.max(0, MAX_OTP_ATTEMPTS - nextAttempts);
      return res.status(400).json({
        error: remaining > 0
          ? `Incorrect OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
          : 'Incorrect OTP. Maximum attempts reached. Please request a new OTP.'
      });
    }

    // Issue single-use verification token (hashed in DB)
    const verificationToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(verificationToken);
    const extendedExpiry = new Date(Date.now() + VERIFICATION_TOKEN_MINUTES * 60 * 1000).toISOString();

    db.prepare(`
      UPDATE email_otps
      SET verified_at = ?, verification_token_hash = ?, expires_at = ?
      WHERE id = ?
    `).run(new Date().toISOString(), tokenHash, extendedExpiry, record.id);

    return res.json({
      message: 'Email verified successfully! You can now complete your shop registration.',
      verification_token: verificationToken,
      email
    });
  } catch (error) {
    console.error('Error verifying OTP:', error);
    return res.status(500).json({ error: 'Internal server error verifying OTP.' });
  }
});

// @route   POST /api/auth/register-owner
// @desc    Complete owner registration after OTP verification
// @access  Public (requires valid verification_token from verify-otp)
router.post('/register-owner', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const verificationToken = String(req.body.verification_token || '').trim();
  const name = String(req.body.name || '').trim();
  const shopName = String(req.body.shop_name || '').trim();
  const branchName = String(req.body.branch_name || 'Main Branch').trim() || 'Main Branch';
  const contact = String(req.body.contact || '').trim();
  const address = String(req.body.address || '').trim();
  const password = String(req.body.password || '');

  if (!email || !isValidEmail(email) || !verificationToken) {
    return res.status(400).json({ error: 'Email verification is required before registering.' });
  }
  if (!name || name.length < 2) {
    return res.status(400).json({ error: 'Please enter the owner name (at least 2 characters).' });
  }
  if (!shopName || shopName.length < 2) {
    return res.status(400).json({ error: 'Please enter your shop name (at least 2 characters).' });
  }
  const phoneDigits = contact.replace(/\D/g, '');
  if (!phoneDigits || phoneDigits.length < 10) {
    return res.status(400).json({ error: 'Please enter a valid contact number (at least 10 digits).' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) {
    return res.status(400).json({ error: 'Password must contain at least one uppercase letter, one lowercase letter, and one number.' });
  }

  db.exec('BEGIN TRANSACTION;');
  try {
    // Check duplicate email
    const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(email);
    if (existing) {
      db.exec('ROLLBACK;');
      return res.status(409).json({ error: 'An account with this email address already exists.' });
    }

    // Validate verification token
    const tokenHash = hashToken(verificationToken);
    const otpRecord = db.prepare(`
      SELECT * FROM email_otps
      WHERE email = ? AND purpose = 'owner_registration' AND verification_token_hash = ? AND verified_at IS NOT NULL
      ORDER BY id DESC LIMIT 1
    `).get(email, tokenHash);

    if (!otpRecord || new Date(otpRecord.expires_at).getTime() < Date.now()) {
      db.exec('ROLLBACK;');
      return res.status(400).json({ error: 'Email verification session has expired. Please verify your Gmail again.' });
    }

    // 1. Create the shop/main branch
    const shopResult = db.prepare(`
      INSERT INTO shop_details (owner_id, shop_name, branch_name, address, contact, tax_id, hours)
      VALUES (NULL, ?, ?, ?, ?, '', '')
    `).run(shopName, branchName, address, contact);
    const shopId = Number(shopResult.lastInsertRowid);

    // 2. Hash password and create owner account
    const passwordHash = bcrypt.hashSync(password, 10);
    const userResult = db.prepare(`
      INSERT INTO users (name, email, username, password_hash, role, shop_id, contact, email_verified, voice_enabled, voice_language)
      VALUES (?, ?, NULL, ?, 'owner', ?, ?, 1, 1, 'en')
    `).run(name, email, passwordHash, shopId, contact);
    const userId = Number(userResult.lastInsertRowid);

    // 3. Link owner_id to shop
    db.prepare('UPDATE shop_details SET owner_id = ? WHERE id = ?').run(userId, shopId);

    // 4. Consume OTP records for this email
    db.prepare(`DELETE FROM email_otps WHERE email = ? AND purpose = 'owner_registration'`).run(email);

    db.exec('COMMIT;');

    // Auto login
    const token = jwt.sign({ userId, role: 'owner' }, getJwtSecret(), { expiresIn: '24h' });
    setAuthCookie(res, token);

    return res.status(201).json({
      message: 'Shop owner account registered successfully!',
      user: formatUserResponse({
        id: userId,
        name,
        email,
        username: null,
        role: 'owner',
        shop_id: shopId,
        contact,
        email_verified: 1,
        voice_enabled: 1,
        voice_language: 'en',
        branch_name: branchName,
        shop_name: shopName
      })
    });
  } catch (error) {
    db.exec('ROLLBACK;');
    console.error('Owner registration error:', error);
    return res.status(500).json({ error: 'Internal server error during registration.' });
  }
});

// @route   POST /api/auth/login
// @desc    Authenticate user (email for owners, username for workers)
// @access  Public
router.post('/login', (req, res) => {
  const identifier = String(req.body.identifier || '').trim();
  const password = String(req.body.password || '');

  if (!identifier || !password) {
    return res.status(400).json({ error: 'Please enter both login identifier and password.' });
  }

  try {
    let user;
    if (identifier.includes('@')) {
      user = db.prepare(`
        SELECT u.*, s.branch_name, s.shop_name
        FROM users u
        LEFT JOIN shop_details s ON u.shop_id = s.id
        WHERE LOWER(u.email) = LOWER(?)
      `).get(identifier);
    } else {
      user = db.prepare(`
        SELECT u.*, s.branch_name, s.shop_name
        FROM users u
        LEFT JOIN shop_details s ON u.shop_id = s.id
        WHERE u.username = ?
      `).get(identifier);
    }

    if (!user) {
      return res.status(401).json({ error: 'Invalid login credentials.' });
    }

    const isMatch = bcrypt.compareSync(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid login credentials.' });
    }

    const token = jwt.sign(
      { userId: user.id, role: user.role },
      getJwtSecret(),
      { expiresIn: '24h' }
    );

    setAuthCookie(res, token);

    return res.json({
      user: formatUserResponse(user)
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ error: 'Internal server error during authentication.' });
  }
});

// @route   PUT /api/auth/preferences
// @desc    Persist user profile contact and voice notification preferences (language & enabled state)
// @access  Private
router.put('/preferences', requireAuth, (req, res) => {
  const { voice_enabled, voice_language, name, contact, target_profit_margin } = req.body;

  if (voice_language !== undefined && !['en', 'te', 'hi'].includes(voice_language)) {
    return res.status(400).json({ error: 'Unsupported language. Choose en (English), te (Telugu), or hi (Hindi).' });
  }

  let nextMargin = req.user.target_profit_margin ?? 40;
  if (target_profit_margin !== undefined && target_profit_margin !== '') {
    const parsedMargin = Number(target_profit_margin);
    if (!Number.isFinite(parsedMargin) || parsedMargin < 0 || parsedMargin > 500) {
      return res.status(400).json({ error: 'Target profit markup must be between 0% and 500%.' });
    }
    nextMargin = Math.round((parsedMargin + Number.EPSILON) * 100) / 100;
  }

  try {
    const nextEnabled = voice_enabled !== undefined ? (voice_enabled ? 1 : 0) : (req.user.voice_enabled ? 1 : 0);
    const nextLang = voice_language !== undefined ? voice_language : req.user.voice_language;
    const nextName = name !== undefined && String(name).trim() ? String(name).trim() : req.user.name;
    const nextContact = contact !== undefined ? String(contact).trim() : req.user.contact;

    db.prepare(`
      UPDATE users
      SET voice_enabled = ?, voice_language = ?, name = ?, contact = ?, target_profit_margin = ?
      WHERE id = ?
    `).run(nextEnabled, nextLang, nextName, nextContact, nextMargin, req.user.id);

    const updated = db.prepare(`
      SELECT
        u.id, u.name, u.email, u.username, u.role, u.shop_id,
        COALESCE(u.contact, '') as contact,
        COALESCE(u.email_verified, 0) as email_verified,
        COALESCE(u.voice_enabled, 1) as voice_enabled,
        COALESCE(u.voice_language, 'en') as voice_language,
        COALESCE(u.target_profit_margin, 40) as target_profit_margin,
        s.branch_name, s.shop_name
      FROM users u
      LEFT JOIN shop_details s ON u.shop_id = s.id
      WHERE u.id = ?
    `).get(req.user.id);

    return res.json({
      message: 'Preferences saved successfully.',
      user: formatUserResponse(updated)
    });
  } catch (error) {
    console.error('Error saving preferences:', error);
    return res.status(500).json({ error: 'Internal server error saving preferences.' });
  }
});

// @route   POST /api/auth/logout
// @desc    Clear auth cookies
// @access  Public
router.post('/logout', (req, res) => {
  res.clearCookie('token', getCookieOptions());
  return res.json({ message: 'Logged out successfully.' });
});

// @route   GET /api/auth/me
// @desc    Get current session status
// @access  Private
router.get('/me', requireAuth, (req, res) => {
  return res.json({ user: req.user });
});

export default router;
