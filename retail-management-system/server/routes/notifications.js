import express from 'express';
import db from '../db/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = express.Router();

// @route   GET /api/notifications
// @desc    Retrieve enriched low-stock notifications with merchant details & suggested reorder qty
// @access  Private (Owner only)
router.get('/', requireAuth, requireRole('owner'), (req, res) => {
  const { all_branches, branch_id } = req.query;
  const ownerId = req.user.id;
  const activeShopId = req.user.shop_id;

  const baseSelect = `
    SELECT
      n.id,
      n.product_id,
      n.message,
      n.is_read,
      n.created_at,
      COALESCE(n.type, 'low_stock') AS type,
      p.name AS product_name,
      p.quantity_in_stock,
      p.low_stock_threshold,
      COALESCE(p.unit, 'units') AS unit,
      COALESCE(p.reorder_quantity, 0) AS reorder_quantity,
      CASE
        WHEN COALESCE(n.suggested_qty, 0) > 0 THEN n.suggested_qty
        WHEN COALESCE(p.reorder_quantity, 0) > 0 THEN p.reorder_quantity
        ELSE MAX(p.low_stock_threshold * 2 - p.quantity_in_stock, p.low_stock_threshold, 5)
      END AS suggested_qty,
      COALESCE(m.id, pm.id) AS merchant_id,
      COALESCE(m.name, pm.name) AS merchant_name,
      COALESCE(m.business_name, pm.business_name) AS merchant_business_name,
      COALESCE(m.phone, pm.phone) AS merchant_phone,
      s.id AS branch_id,
      s.shop_name,
      COALESCE(s.branch_name, 'Main Branch') AS branch_name,
      (SELECT o.id FROM merchant_orders o WHERE o.notification_id = n.id ORDER BY o.created_at DESC LIMIT 1) AS latest_order_id,
      (SELECT o.status FROM merchant_orders o WHERE o.notification_id = n.id ORDER BY o.created_at DESC LIMIT 1) AS latest_order_status
    FROM notifications n
    JOIN products p ON n.product_id = p.id
    JOIN shop_details s ON p.shop_id = s.id
    LEFT JOIN merchants m ON n.merchant_id = m.id
    LEFT JOIN merchants pm ON p.merchant_id = pm.id
  `;

  try {
    let notifications;
    if (all_branches === 'true') {
      notifications = db.prepare(`
        ${baseSelect}
        WHERE s.owner_id = ?
        ORDER BY n.is_read ASC, n.created_at DESC
      `).all(ownerId);
    } else {
      const targetShopId = branch_id ? parseInt(branch_id, 10) : activeShopId;
      if (branch_id) {
        const ownsBranch = db.prepare('SELECT id FROM shop_details WHERE id = ? AND owner_id = ?').get(targetShopId, ownerId);
        if (!ownsBranch) {
          return res.status(403).json({ error: 'Forbidden: Access to another owner\'s notifications is denied.' });
        }
      }
      notifications = db.prepare(`
        ${baseSelect}
        WHERE p.shop_id = ? AND s.owner_id = ?
        ORDER BY n.is_read ASC, n.created_at DESC
      `).all(targetShopId, ownerId);
    }

    return res.json(notifications);
  } catch (error) {
    console.error('Error fetching notifications:', error);
    return res.status(500).json({ error: 'Internal server error while fetching notifications.' });
  }
});

// @route   PATCH /api/notifications/read-all
// @desc    Mark all notifications across owner's branches as read
// @access  Private (Owner only)
router.patch('/read-all', requireAuth, requireRole('owner'), (req, res) => {
  try {
    db.prepare(`
      UPDATE notifications
      SET is_read = 1
      WHERE is_read = 0 AND product_id IN (
        SELECT p.id FROM products p
        JOIN shop_details s ON p.shop_id = s.id
        WHERE s.owner_id = ?
      )
    `).run(req.user.id);

    return res.json({ message: 'All notifications marked as read.' });
  } catch (error) {
    console.error('Error marking all notifications as read:', error);
    return res.status(500).json({ error: 'Internal server error updating notifications.' });
  }
});

// @route   PATCH /api/notifications/:id/read
// @desc    Mark a notification as read (Owner only). Ownership verified across owner's branches.
// @access  Private (Owner only)
router.patch('/:id/read', requireAuth, requireRole('owner'), (req, res) => {
  const { id } = req.params;
  const ownerId = req.user.id;
  const activeShopId = req.user.shop_id;

  try {
    const notif = db.prepare(`
      SELECT p.shop_id, s.owner_id
      FROM notifications n
      JOIN products p ON n.product_id = p.id
      JOIN shop_details s ON p.shop_id = s.id
      WHERE n.id = ?
    `).get(id);

    if (!notif) {
      return res.status(404).json({ error: 'Notification not found.' });
    }

    const isAuthorized = notif.owner_id === ownerId;
    if (!isAuthorized) {
      return res.status(403).json({ error: 'Forbidden: Access to another shop\'s notification alert is denied.' });
    }

    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(id);
    return res.json({ message: 'Notification marked as read successfully.' });
  } catch (error) {
    console.error('Error marking notification as read:', error);
    return res.status(500).json({ error: 'Internal server error while updating notification status.' });
  }
});

export default router;
