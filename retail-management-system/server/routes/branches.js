import express from 'express';
import db from '../db/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = express.Router();

// Helper to verify branch ownership (strict multi-tenant isolation)
export const verifyBranchOwnership = (branchId, userId) => {
  return db.prepare(`
    SELECT * FROM shop_details
    WHERE id = ? AND owner_id = ?
  `).get(branchId, userId);
};

// @route   GET /api/branches
// @desc    Get all branches belonging to the authenticated owner with stats
// @access  Private (Owner only)
router.get('/', requireAuth, requireRole('owner'), (req, res) => {
  try {
    const ownerId = req.user.id;
    const activeShopId = req.user.shop_id;

    const branches = db.prepare(`
      SELECT
        s.id,
        s.shop_name,
        COALESCE(s.branch_name, 'Main Branch') as branch_name,
        s.address,
        s.contact,
        s.tax_id,
        s.hours,
        s.owner_id,
        (SELECT COUNT(*) FROM products p WHERE p.shop_id = s.id) as product_count,
        (SELECT COUNT(*) FROM users u WHERE u.shop_id = s.id AND u.role = 'worker') as worker_count,
        (SELECT COUNT(*) FROM products p WHERE p.shop_id = s.id AND p.quantity_in_stock <= p.low_stock_threshold) as low_stock_count
      FROM shop_details s
      WHERE s.owner_id = ?
      ORDER BY s.id ASC
    `).all(ownerId);

    const formatted = branches.map(b => ({
      ...b,
      is_active: b.id === activeShopId
    }));

    return res.json({
      branches: formatted,
      active_branch_id: activeShopId
    });
  } catch (error) {
    console.error('Error fetching branches:', error);
    return res.status(500).json({ error: 'Internal server error fetching branches.' });
  }
});

// @route   POST /api/branches
// @desc    Create a new branch for the current owner
// @access  Private (Owner only)
router.post('/', requireAuth, requireRole('owner'), (req, res) => {
  const { shop_name, branch_name, address, contact, tax_id, hours } = req.body;

  if (!String(branch_name || '').trim() || !String(contact || '').trim()) {
    return res.status(400).json({ error: 'Branch name and contact number are required.' });
  }

  try {
    let finalShopName = String(shop_name || '').trim();
    if (!finalShopName) {
      const currentShop = db.prepare('SELECT shop_name FROM shop_details WHERE id = ?').get(req.user.shop_id);
      finalShopName = currentShop?.shop_name || '';
    }
    if (!finalShopName) {
      return res.status(400).json({ error: 'Shop name is required.' });
    }

    const result = db.prepare(`
      INSERT INTO shop_details (owner_id, shop_name, branch_name, address, contact, tax_id, hours)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      req.user.id,
      finalShopName,
      String(branch_name).trim(),
      String(address || '').trim(),
      String(contact).trim(),
      String(tax_id || '').trim(),
      String(hours || '').trim()
    );

    const newBranch = db.prepare('SELECT * FROM shop_details WHERE id = ?').get(result.lastInsertRowid);

    return res.status(201).json({
      message: `Branch "${branch_name}" created successfully.`,
      branch: {
        ...newBranch,
        product_count: 0,
        worker_count: 0,
        low_stock_count: 0,
        is_active: false
      }
    });
  } catch (error) {
    console.error('Error creating branch:', error);
    return res.status(500).json({ error: 'Internal server error creating branch.' });
  }
});

// @route   PUT /api/branches/:id
// @desc    Update branch details
// @access  Private (Owner only)
router.put('/:id', requireAuth, requireRole('owner'), (req, res) => {
  const branchId = parseInt(req.params.id, 10);
  const { shop_name, branch_name, address, contact, tax_id, hours } = req.body;

  if (!String(branch_name || '').trim() || !String(contact || '').trim()) {
    return res.status(400).json({ error: 'Branch name and contact number are required.' });
  }

  try {
    const branch = verifyBranchOwnership(branchId, req.user.id, req.user.shop_id);
    if (!branch) {
      return res.status(403).json({ error: 'Forbidden: You do not have permission to manage this branch.' });
    }

    db.prepare(`
      UPDATE shop_details
      SET shop_name = COALESCE(?, shop_name),
          branch_name = ?,
          address = ?,
          contact = ?,
          tax_id = ?,
          hours = ?
      WHERE id = ?
    `).run(
      String(shop_name || '').trim() || branch.shop_name,
      String(branch_name).trim(),
      String(address || '').trim(),
      String(contact).trim(),
      String(tax_id || '').trim(),
      String(hours || '').trim(),
      branchId
    );

    const updated = db.prepare('SELECT * FROM shop_details WHERE id = ?').get(branchId);
    return res.json({
      message: 'Branch details updated successfully.',
      branch: updated
    });
  } catch (error) {
    console.error('Error updating branch:', error);
    return res.status(500).json({ error: 'Internal server error updating branch.' });
  }
});

// @route   POST /api/branches/switch/:id
// @desc    Switch the owner's active working branch
// @access  Private (Owner only)
router.post('/switch/:id', requireAuth, requireRole('owner'), (req, res) => {
  const branchId = parseInt(req.params.id, 10);

  try {
    const branch = verifyBranchOwnership(branchId, req.user.id, req.user.shop_id);
    if (!branch) {
      return res.status(403).json({ error: 'Forbidden: You do not have access to switch to this branch.' });
    }

    db.prepare(`UPDATE users SET shop_id = ? WHERE id = ? AND role = 'owner'`).run(branchId, req.user.id);

    return res.json({
      message: `Switched active branch to "${branch.branch_name}".`,
      active_branch_id: branchId,
      branch
    });
  } catch (error) {
    console.error('Error switching branch:', error);
    return res.status(500).json({ error: 'Internal server error switching branch.' });
  }
});

// @route   GET /api/branches/all-stock-alerts
// @desc    Get low stock products and alerts (with merchant info) across all branches owned by owner
// @access  Private (Owner only)
router.get('/all-stock-alerts', requireAuth, requireRole('owner'), (req, res) => {
  try {
    const ownerId = req.user.id;
    const activeShopId = req.user.shop_id;

    const alerts = db.prepare(`
      SELECT
        p.id as product_id,
        p.name as product_name,
        p.category,
        p.quantity_in_stock,
        p.low_stock_threshold,
        COALESCE(p.unit, 'units') as unit,
        CASE
          WHEN COALESCE(p.reorder_quantity, 0) > 0 THEN p.reorder_quantity
          ELSE MAX(p.low_stock_threshold * 2 - p.quantity_in_stock, p.low_stock_threshold, 5)
        END as suggested_qty,
        m.id as merchant_id,
        m.name as merchant_name,
        m.phone as merchant_phone,
        s.id as branch_id,
        s.shop_name,
        COALESCE(s.branch_name, 'Main Branch') as branch_name,
        (SELECT n.id FROM notifications n WHERE n.product_id = p.id AND n.is_read = 0 ORDER BY n.created_at DESC LIMIT 1) as notification_id,
        (SELECT n.message FROM notifications n WHERE n.product_id = p.id AND n.is_read = 0 ORDER BY n.created_at DESC LIMIT 1) as notification_message
      FROM products p
      JOIN shop_details s ON p.shop_id = s.id
      LEFT JOIN merchants m ON p.merchant_id = m.id
      WHERE s.owner_id = ?
        AND p.quantity_in_stock <= p.low_stock_threshold
      ORDER BY s.id ASC, p.quantity_in_stock ASC
    `).all(ownerId);

    const branchMap = {};
    alerts.forEach(item => {
      if (!branchMap[item.branch_id]) {
        branchMap[item.branch_id] = {
          branch_id: item.branch_id,
          branch_name: item.branch_name,
          shop_name: item.shop_name,
          items: []
        };
      }
      branchMap[item.branch_id].items.push({
        product_id: item.product_id,
        product_name: item.product_name,
        category: item.category,
        quantity_in_stock: item.quantity_in_stock,
        low_stock_threshold: item.low_stock_threshold,
        unit: item.unit,
        suggested_qty: item.suggested_qty,
        merchant_id: item.merchant_id,
        merchant_name: item.merchant_name,
        merchant_phone: item.merchant_phone,
        message: item.notification_message || `Low stock alert: "${item.product_name}" has only ${item.quantity_in_stock} ${item.unit} remaining (minimum: ${item.low_stock_threshold}).`,
        notification_id: item.notification_id
      });
    });

    return res.json({
      total_alerts: alerts.length,
      alerts,
      by_branch: Object.values(branchMap)
    });
  } catch (error) {
    console.error('Error fetching all stock alerts:', error);
    return res.status(500).json({ error: 'Internal server error fetching stock alerts across branches.' });
  }
});

export default router;
