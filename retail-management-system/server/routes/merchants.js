import express from 'express';
import db from '../db/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { getNowSQLiteUTC } from '../utils/timezone.js';

const router = express.Router();

// @route   GET /api/merchants
// @desc    List all merchants belonging to the authenticated owner with supplied products
// @access  Private (Owner only)
router.get('/', requireAuth, requireRole('owner'), (req, res) => {
  const search = String(req.query.search || '').trim().toLowerCase();
  const ownerId = req.user.id;

  try {
    let merchants;
    if (search) {
      const pattern = `%${search}%`;
      merchants = db.prepare(`
        SELECT m.*
        FROM merchants m
        WHERE m.owner_id = ?
          AND (
            LOWER(m.name) LIKE ?
            OR LOWER(COALESCE(m.business_name, '')) LIKE ?
            OR LOWER(m.phone) LIKE ?
            OR LOWER(COALESCE(m.address, '')) LIKE ?
          )
        ORDER BY m.name ASC
      `).all(ownerId, pattern, pattern, pattern, pattern);
    } else {
      merchants = db.prepare(`
        SELECT m.*
        FROM merchants m
        WHERE m.owner_id = ?
        ORDER BY m.name ASC
      `).all(ownerId);
    }

    // Fetch supplied products via either products.merchant_id or merchant_products join table
    const productStmt = db.prepare(`
      SELECT DISTINCT p.id, p.name, p.category, p.quantity_in_stock, p.low_stock_threshold, p.unit, p.shop_id, s.branch_name
      FROM products p
      JOIN shop_details s ON p.shop_id = s.id
      LEFT JOIN merchant_products mp ON mp.product_id = p.id
      WHERE s.owner_id = ?
        AND (p.merchant_id = ? OR mp.merchant_id = ?)
      ORDER BY p.name ASC
    `);

    const enriched = merchants.map((m) => {
      const products = productStmt.all(ownerId, m.id, m.id);
      return {
        ...m,
        products,
        product_ids: products.map(p => p.id),
        product_count: products.length
      };
    });

    return res.json(enriched);
  } catch (error) {
    console.error('Error fetching merchants:', error);
    return res.status(500).json({ error: 'Internal server error fetching merchants.' });
  }
});

// Helper to verify owner owns a set of product IDs and sync associations
const syncMerchantProducts = (merchantId, productIds, ownerId, activeShopId) => {
  if (!Array.isArray(productIds)) return;

  // Validate ownership of every product id
  const ownedIds = [];
  for (const pid of productIds) {
    const prod = db.prepare(`
      SELECT p.id, p.merchant_id
      FROM products p
      JOIN shop_details s ON p.shop_id = s.id
      WHERE p.id = ? AND s.owner_id = ?
    `).get(parseInt(pid, 10), ownerId);
    if (prod) ownedIds.push(prod.id);
  }

  // Replace join table entries for this merchant
  db.prepare('DELETE FROM merchant_products WHERE merchant_id = ?').run(merchantId);
  const insertMp = db.prepare('INSERT OR IGNORE INTO merchant_products (merchant_id, product_id) VALUES (?, ?)');
  const setPrimary = db.prepare('UPDATE products SET merchant_id = ? WHERE id = ?');

  for (const pid of ownedIds) {
    insertMp.run(merchantId, pid);
    // Keep primary merchant_id linked for easy low-stock lookup
    setPrimary.run(merchantId, pid);
  }

  // Clear primary merchant_id from products deselected from this merchant
  if (ownedIds.length > 0) {
    const placeholders = ownedIds.map(() => '?').join(',');
    db.prepare(`
      UPDATE products
      SET merchant_id = NULL
      WHERE merchant_id = ? AND id NOT IN (${placeholders})
    `).run(merchantId, ...ownedIds);
  } else {
    db.prepare('UPDATE products SET merchant_id = NULL WHERE merchant_id = ?').run(merchantId);
  }
};

// @route   POST /api/merchants
// @desc    Create a new merchant/supplier
// @access  Private (Owner only)
router.post('/', requireAuth, requireRole('owner'), (req, res) => {
  const { name, business_name, phone, email, address, notes, product_ids } = req.body;

  if (!String(name || '').trim()) {
    return res.status(400).json({ error: 'Merchant name is required.' });
  }
  const cleanPhone = String(phone || '').trim();
  if (!cleanPhone || cleanPhone.replace(/\D/g, '').length < 7) {
    return res.status(400).json({ error: 'A valid merchant contact number is required.' });
  }

  db.exec('BEGIN TRANSACTION;');
  try {
    const now = getNowSQLiteUTC();
    const result = db.prepare(`
      INSERT INTO merchants (owner_id, shop_id, name, business_name, phone, email, address, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      req.user.id,
      req.user.shop_id,
      String(name).trim(),
      String(business_name || '').trim(),
      cleanPhone,
      String(email || '').trim(),
      String(address || '').trim(),
      String(notes || '').trim(),
      now,
      now
    );

    const merchantId = Number(result.lastInsertRowid);
    if (Array.isArray(product_ids) && product_ids.length > 0) {
      syncMerchantProducts(merchantId, product_ids, req.user.id, req.user.shop_id);
    }

    db.exec('COMMIT;');

    const created = db.prepare('SELECT * FROM merchants WHERE id = ?').get(merchantId);
    return res.status(201).json({
      message: 'Merchant added successfully.',
      merchant: created
    });
  } catch (error) {
    db.exec('ROLLBACK;');
    console.error('Error creating merchant:', error);
    return res.status(500).json({ error: 'Internal server error creating merchant.' });
  }
});

// @route   PUT /api/merchants/:id
// @desc    Update a merchant and their supplied products
// @access  Private (Owner only)
router.put('/:id', requireAuth, requireRole('owner'), (req, res) => {
  const merchantId = parseInt(req.params.id, 10);
  const { name, business_name, phone, email, address, notes, product_ids } = req.body;

  if (!String(name || '').trim()) {
    return res.status(400).json({ error: 'Merchant name is required.' });
  }
  const cleanPhone = String(phone || '').trim();
  if (!cleanPhone || cleanPhone.replace(/\D/g, '').length < 7) {
    return res.status(400).json({ error: 'A valid merchant contact number is required.' });
  }

  db.exec('BEGIN TRANSACTION;');
  try {
    const existing = db.prepare('SELECT * FROM merchants WHERE id = ? AND owner_id = ?').get(merchantId, req.user.id);
    if (!existing) {
      db.exec('ROLLBACK;');
      return res.status(404).json({ error: 'Merchant not found.' });
    }

    db.prepare(`
      UPDATE merchants
      SET name = ?, business_name = ?, phone = ?, email = ?, address = ?, notes = ?, updated_at = ?
      WHERE id = ? AND owner_id = ?
    `).run(
      String(name).trim(),
      String(business_name || '').trim(),
      cleanPhone,
      String(email || '').trim(),
      String(address || '').trim(),
      String(notes || '').trim(),
      getNowSQLiteUTC(),
      merchantId,
      req.user.id
    );

    if (Array.isArray(product_ids)) {
      syncMerchantProducts(merchantId, product_ids, req.user.id, req.user.shop_id);
    }

    db.exec('COMMIT;');

    const updated = db.prepare('SELECT * FROM merchants WHERE id = ?').get(merchantId);
    return res.json({
      message: 'Merchant updated successfully.',
      merchant: updated
    });
  } catch (error) {
    db.exec('ROLLBACK;');
    console.error('Error updating merchant:', error);
    return res.status(500).json({ error: 'Internal server error updating merchant.' });
  }
});

// @route   DELETE /api/merchants/:id
// @desc    Delete a merchant owned by the authenticated owner
// @access  Private (Owner only)
router.delete('/:id', requireAuth, requireRole('owner'), (req, res) => {
  const merchantId = parseInt(req.params.id, 10);

  try {
    const existing = db.prepare('SELECT * FROM merchants WHERE id = ? AND owner_id = ?').get(merchantId, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Merchant not found.' });
    }

    db.prepare('DELETE FROM merchants WHERE id = ? AND owner_id = ?').run(merchantId, req.user.id);
    return res.json({ message: `Merchant "${existing.name}" deleted successfully.` });
  } catch (error) {
    console.error('Error deleting merchant:', error);
    return res.status(500).json({ error: 'Internal server error deleting merchant.' });
  }
});

export default router;
