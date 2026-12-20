import jwt from 'jsonwebtoken';
import db from '../db/index.js';

export const getJwtSecret = () => {
  return process.env.JWT_SECRET || 'super-secret-retail-key-2026';
};

export const verifyOwnerBranch = (branchId, user) => {
  if (!user || user.role !== 'owner' || !branchId) return null;
  const parsedId = parseInt(branchId, 10);
  if (!Number.isFinite(parsedId)) return null;
  return db.prepare(`
    SELECT * FROM shop_details
    WHERE id = ? AND owner_id = ?
  `).get(parsedId, user.id);
};

export const isOwnedByUser = (record, user) => {
  if (!record || !user || user.role !== 'owner') return false;
  return record.owner_id === user.id;
};

export const requireAuth = (req, res, next) => {
  const token = req.cookies.token;

  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());

    // Verify user exists and load profile, branch details, and voice preferences
    const user = db.prepare(`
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
    `).get(decoded.userId);

    if (!user) {
      // Clear cookie immediately if user no longer exists (deleted worker session invalidation)
      res.clearCookie('token', {
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/'
      });
      return res.status(401).json({ error: 'User account has been deleted or deactivated.' });
    }

    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      username: user.username,
      role: user.role,
      shop_id: user.shop_id,
      contact: user.contact || '',
      email_verified: Boolean(user.email_verified),
      voice_enabled: Boolean(user.voice_enabled),
      voice_language: ['en', 'te', 'hi'].includes(user.voice_language) ? user.voice_language : 'en',
      target_profit_margin: user.target_profit_margin !== undefined && user.target_profit_margin !== null ? Number(user.target_profit_margin) : 40,
      branch_name: user.branch_name || 'Main Branch',
      shop_name: user.shop_name || ''
    };

    next();
  } catch (error) {
    console.error('JWT verification failed:', error.message);
    return res.status(401).json({ error: 'Invalid or expired session. Please log in again.' });
  }
};

export const requireRole = (role) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    if (req.user.role !== role) {
      return res.status(403).json({ error: `Forbidden: Access restricted to ${role} role only.` });
    }

    next();
  };
};
