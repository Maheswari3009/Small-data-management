import express from 'express';
import bcrypt from 'bcryptjs';
import db from '../db/index.js';
import { requireAuth, requireRole, verifyOwnerBranch } from '../middleware/auth.js';
import { NOW_IST_DATE_SQL, toISTDateSQL } from '../utils/timezone.js';

const router = express.Router();

// --- Shop Details Endpoints ---

// @route   GET /api/shop
// @desc    Get shop details for the authenticated user's shop/branch
// @access  Private (Owner & Worker)
router.get('/', requireAuth, (req, res) => {
  const { branch_id } = req.query;
  let targetShopId = req.user.shop_id;

  if (branch_id && req.user.role === 'owner') {
    const branch = verifyOwnerBranch(branch_id, req.user);
    if (!branch) {
      return res.status(403).json({ error: 'Forbidden: Access to another owner\'s shop is denied.' });
    }
    targetShopId = branch.id;
  }

  try {
    const shop = db.prepare('SELECT * FROM shop_details WHERE id = ?').get(targetShopId);
    if (!shop) {
      return res.status(404).json({ error: 'Shop details not found.' });
    }
    return res.json(shop);
  } catch (error) {
    console.error('Error fetching shop details:', error);
    return res.status(500).json({ error: 'Internal server error fetching shop details.' });
  }
});

// @route   PUT /api/shop
// @desc    Update shop details (Owner only). Isolated by owner's branches.
// @access  Private (Owner only)
router.put('/', requireAuth, requireRole('owner'), (req, res) => {
  const { branch_id, shop_name, branch_name, address, contact, tax_id, hours } = req.body;
  const targetShopId = branch_id ? parseInt(branch_id, 10) : req.user.shop_id;

  if (!String(shop_name || '').trim() || !String(contact || '').trim()) {
    return res.status(400).json({ error: 'Shop name and contact number are required.' });
  }

  try {
    const branch = verifyOwnerBranch(targetShopId, req.user);
    if (!branch) {
      return res.status(403).json({ error: 'Forbidden: You do not have permission to update this shop.' });
    }

    db.prepare(`
      UPDATE shop_details
      SET shop_name = ?,
          branch_name = COALESCE(?, branch_name),
          address = ?,
          contact = ?,
          tax_id = ?,
          hours = ?
      WHERE id = ?
    `).run(
      String(shop_name).trim(),
      String(branch_name || '').trim() || null,
      String(address || '').trim(),
      String(contact).trim(),
      String(tax_id || '').trim(),
      String(hours || '').trim(),
      targetShopId
    );

    const updated = db.prepare('SELECT * FROM shop_details WHERE id = ?').get(targetShopId);
    return res.json({ message: 'Shop details updated successfully.', shop: updated });
  } catch (error) {
    console.error('Error updating shop details:', error);
    return res.status(500).json({ error: 'Internal server error updating shop details.' });
  }
});


// --- Worker Management Endpoints (Owner Only) ---

// @route   GET /api/shop/workers
// @desc    Get worker accounts for owner's shops with today's IST sales stats
// @access  Private (Owner only)
router.get('/workers', requireAuth, requireRole('owner'), (req, res) => {
  const { branch_id } = req.query;
  const ownerId = req.user.id;
  const activeShopId = req.user.shop_id;

  try {
    let workers;
    const baseQuery = `
      SELECT
        u.id, u.name, u.username, u.role, u.shop_id,
        COALESCE(u.contact, '') AS contact,
        s.branch_name, s.shop_name,
        (
          SELECT COALESCE(SUM(sa.quantity_sold * sa.sale_price), 0)
          FROM sales sa
          WHERE sa.sold_by_user_id = u.id
            AND ${toISTDateSQL('sa.sale_date')} = ${NOW_IST_DATE_SQL}
        ) AS today_sales_amount,
        (
          SELECT COUNT(*)
          FROM sales sa
          WHERE sa.sold_by_user_id = u.id
            AND ${toISTDateSQL('sa.sale_date')} = ${NOW_IST_DATE_SQL}
        ) AS today_transactions
      FROM users u
      JOIN shop_details s ON u.shop_id = s.id
    `;

    if (branch_id) {
      const branch = verifyOwnerBranch(branch_id, req.user);
      if (!branch) {
        return res.status(403).json({ error: 'Forbidden: Access to another owner\'s workers is denied.' });
      }
      workers = db.prepare(`
        ${baseQuery}
        WHERE u.role = 'worker' AND u.shop_id = ? AND s.owner_id = ?
        ORDER BY u.name ASC
      `).all(branch.id, ownerId);
    } else {
      workers = db.prepare(`
        ${baseQuery}
        WHERE u.role = 'worker' AND s.owner_id = ?
        ORDER BY s.branch_name ASC, u.name ASC
      `).all(ownerId);
    }

    return res.json(workers);
  } catch (error) {
    console.error('Error fetching workers:', error);
    return res.status(500).json({ error: 'Internal server error fetching worker list.' });
  }
});

// @route   POST /api/shop/workers
// @desc    Create a new worker account with username and assigned branch (Owner only)
// @access  Private (Owner only)
router.post('/workers', requireAuth, requireRole('owner'), (req, res) => {
  const { name, username, password, branch_id, contact } = req.body;
  const targetShopId = branch_id ? parseInt(branch_id, 10) : req.user.shop_id;
  const cleanName = String(name || '').trim();
  const cleanUsername = String(username || '').trim().toLowerCase();

  if (!cleanName || !cleanUsername || !password) {
    return res.status(400).json({ error: 'Name, username, and password are required.' });
  }
  if (cleanUsername.length < 3) {
    return res.status(400).json({ error: 'Username must be at least 3 characters.' });
  }
  if (String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  try {
    const branch = verifyOwnerBranch(targetShopId, req.user);
    if (!branch) {
      return res.status(403).json({ error: 'Forbidden: You do not own the selected branch.' });
    }

    const existingUser = db.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)').get(cleanUsername);
    if (existingUser) {
      return res.status(400).json({ error: 'A worker with this username already exists.' });
    }

    const hash = bcrypt.hashSync(password, 10);

    const result = db.prepare(`
      INSERT INTO users (name, email, username, password_hash, role, shop_id, contact, voice_enabled, voice_language)
      VALUES (?, NULL, ?, ?, 'worker', ?, ?, 1, 'en')
    `).run(cleanName, cleanUsername, hash, branch.id, String(contact || '').trim());

    return res.status(201).json({
      message: `Worker account created successfully for branch "${branch.branch_name || 'shop'}".`,
      worker: {
        id: result.lastInsertRowid,
        name: cleanName,
        username: cleanUsername,
        contact: String(contact || '').trim(),
        role: 'worker',
        shop_id: branch.id,
        branch_name: branch.branch_name
      }
    });
  } catch (error) {
    console.error('Error creating worker:', error);
    return res.status(500).json({ error: 'Internal server error creating worker.' });
  }
});

// @route   PUT /api/shop/workers/:id
// @desc    Update worker name, contact, assigned branch, or reset password
// @access  Private (Owner only)
router.put('/workers/:id', requireAuth, requireRole('owner'), (req, res) => {
  const { id } = req.params;
  const { name, contact, branch_id, password } = req.body;

  try {
    const worker = db.prepare(`
      SELECT u.*, s.owner_id
      FROM users u
      JOIN shop_details s ON u.shop_id = s.id
      WHERE u.id = ? AND u.role = 'worker'
    `).get(id);

    if (!worker) {
      return res.status(404).json({ error: 'Worker not found.' });
    }

    const isAuthorized = worker.owner_id === req.user.id;
    if (!isAuthorized) {
      return res.status(403).json({ error: 'Forbidden: Access to another shop\'s worker account is denied.' });
    }

    let nextShopId = worker.shop_id;
    if (branch_id) {
      const targetBranch = verifyOwnerBranch(branch_id, req.user);
      if (!targetBranch) {
        return res.status(403).json({ error: 'Forbidden: You do not own the selected branch.' });
      }
      nextShopId = targetBranch.id;
    }

    const nextName = String(name || '').trim() || worker.name;
    const nextContact = contact !== undefined ? String(contact).trim() : (worker.contact || '');

    if (password && String(password).length > 0) {
      if (String(password).length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters.' });
      }
      const hash = bcrypt.hashSync(password, 10);
      db.prepare(`
        UPDATE users SET name = ?, contact = ?, shop_id = ?, password_hash = ?
        WHERE id = ? AND role = 'worker'
      `).run(nextName, nextContact, nextShopId, hash, id);
    } else {
      db.prepare(`
        UPDATE users SET name = ?, contact = ?, shop_id = ?
        WHERE id = ? AND role = 'worker'
      `).run(nextName, nextContact, nextShopId, id);
    }

    return res.json({ message: 'Worker account updated successfully.' });
  } catch (error) {
    console.error('Error updating worker:', error);
    return res.status(500).json({ error: 'Internal server error updating worker.' });
  }
});

// @route   DELETE /api/shop/workers/:id
// @desc    Delete a worker account (Owner only)
// @access  Private (Owner only)
router.delete('/workers/:id', requireAuth, requireRole('owner'), (req, res) => {
  const { id } = req.params;
  const ownerId = req.user.id;
  const activeShopId = req.user.shop_id;

  try {
    const worker = db.prepare(`
      SELECT u.id, u.shop_id, s.owner_id
      FROM users u
      JOIN shop_details s ON u.shop_id = s.id
      WHERE u.id = ? AND u.role = 'worker'
    `).get(id);

    if (!worker) {
      return res.status(404).json({ error: 'Worker not found.' });
    }

    const isAuthorized = worker.owner_id === ownerId;
    if (!isAuthorized) {
      return res.status(403).json({ error: 'Forbidden: Access to another shop\'s worker account is denied.' });
    }

    db.prepare(`DELETE FROM users WHERE id = ? AND role = 'worker'`).run(id);
    return res.json({ message: 'Worker account deleted successfully.' });
  } catch (error) {
    console.error('Error deleting worker:', error);
    return res.status(500).json({ error: 'Internal server error deleting worker account.' });
  }
});

export default router;
