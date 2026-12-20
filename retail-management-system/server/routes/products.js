import express from 'express';
import db from '../db/index.js';
import { requireAuth, requireRole, verifyOwnerBranch } from '../middleware/auth.js';
import { getNowSQLiteUTC } from '../utils/timezone.js';
import { calculateMarginPricing, calculateAchievedMargin, round2 } from '../utils/pricing.js';

const router = express.Router();

const computeSuggestedQty = (qty, threshold, configuredReorder) => {
  if (configuredReorder && configuredReorder > 0) return configuredReorder;
  return Math.max(threshold * 2 - qty, threshold, 5);
};

// @route   GET /api/products
// @desc    Retrieve products. Owners get full details including merchant info; Workers get name, unit & stock only.
// @access  Private
router.get('/', requireAuth, (req, res) => {
  const requestedBranchId = req.query.branch_id ? parseInt(req.query.branch_id, 10) : req.user.shop_id;
  const search = String(req.query.search || '').trim().toLowerCase();
  const category = String(req.query.category || '').trim();
  const lowStockOnly = req.query.low_stock === 'true';

  try {
    if (req.user.role === 'owner') {
      let targetShopId = req.user.shop_id;
      if (req.query.branch_id) {
        const branch = verifyOwnerBranch(requestedBranchId, req.user);
        if (!branch) {
          return res.status(403).json({ error: 'Forbidden: Access to another owner\'s branch is denied.' });
        }
        targetShopId = branch.id;
      }

      let sql = `
        SELECT
          p.id, p.name, p.category, p.cost_price, p.selling_price,
          p.quantity_in_stock, p.low_stock_threshold, p.shop_id,
          p.merchant_id, COALESCE(p.unit, 'units') as unit,
          COALESCE(p.reorder_quantity, 0) as reorder_quantity,
          COALESCE(p.sku, '') as sku,
          p.updated_at,
          m.name as merchant_name,
          m.business_name as merchant_business_name,
          m.phone as merchant_phone
        FROM products p
        LEFT JOIN merchants m ON p.merchant_id = m.id
        WHERE p.shop_id = ?
      `;
      const params = [targetShopId];

      if (search) {
        sql += ` AND (LOWER(p.name) LIKE ? OR LOWER(p.category) LIKE ? OR LOWER(COALESCE(p.sku, '')) LIKE ?)`;
        const pat = `%${search}%`;
        params.push(pat, pat, pat);
      }
      if (category) {
        sql += ` AND p.category = ?`;
        params.push(category);
      }
      if (lowStockOnly) {
        sql += ` AND p.quantity_in_stock <= p.low_stock_threshold`;
      }

      sql += ` ORDER BY p.name ASC`;

      const products = db.prepare(sql).all(...params);
      const ownerMargin = req.user.target_profit_margin ?? 40;
      return res.json(products.map((p) => {
        const suggested = calculateMarginPricing(p.cost_price, ownerMargin, p.quantity_in_stock);
        return {
          ...p,
          target_profit_margin: ownerMargin,
          suggested_selling_price: suggested.suggested_selling_price,
          expected_profit_per_unit: round2(p.selling_price - p.cost_price),
          total_expected_profit: round2((p.selling_price - p.cost_price) * p.quantity_in_stock),
          margin_percent: calculateAchievedMargin(p.cost_price, p.selling_price)
        };
      }));
    } else {
      // Worker role: strip ALL cost, selling price, profit, and merchant details server-side
      const products = db.prepare(`
        SELECT id, name, quantity_in_stock, COALESCE(unit, 'units') as unit, shop_id
        FROM products
        WHERE shop_id = ?
        ORDER BY name ASC
      `).all(req.user.shop_id);
      return res.json(products);
    }
  } catch (error) {
    console.error('Error fetching products:', error);
    return res.status(500).json({ error: 'Internal server error while fetching products.' });
  }
});

// @route   POST /api/products
// @desc    Create a new product (Owner only)
// @access  Private (Owner)
router.post('/', requireAuth, requireRole('owner'), (req, res) => {
  const {
    name, category, cost_price, selling_price, quantity_in_stock,
    low_stock_threshold, branch_id, merchant_id, unit, reorder_quantity, sku
  } = req.body;
  const targetShopId = branch_id ? parseInt(branch_id, 10) : req.user.shop_id;

  const cleanName = String(name || '').trim();
  const cleanCategory = String(category || '').trim();
  const cost = parseFloat(cost_price);
  const ownerMargin = req.user.target_profit_margin ?? 40;
  const pricing = calculateMarginPricing(cost, ownerMargin, 1);
  // If selling_price is blank/omitted, auto-calculate using owner's target profit markup (default 40%)
  const sell = (selling_price !== undefined && selling_price !== '' && selling_price !== null)
    ? round2(parseFloat(selling_price))
    : pricing.suggested_selling_price;
  const qty = parseInt(quantity_in_stock, 10);
  const threshold = low_stock_threshold !== undefined && low_stock_threshold !== '' ? parseInt(low_stock_threshold, 10) : 5;
  const reorderQty = reorder_quantity !== undefined && reorder_quantity !== '' ? parseInt(reorder_quantity, 10) : 0;
  const cleanUnit = String(unit || 'units').trim() || 'units';

  if (!cleanName || !cleanCategory || !Number.isFinite(cost) || !Number.isFinite(sell) || !Number.isFinite(qty)) {
    return res.status(400).json({ error: 'Name, category, cost price, and stock quantity are required.' });
  }
  if (cost < 0 || sell < 0 || qty < 0 || threshold < 0) {
    return res.status(400).json({ error: 'Prices, stock quantity, and threshold cannot be negative.' });
  }

  const branch = verifyOwnerBranch(targetShopId, req.user);
  if (!branch) {
    return res.status(403).json({ error: 'Forbidden: You do not own the specified branch.' });
  }

  let validMerchantId = null;
  if (merchant_id) {
    const merch = db.prepare('SELECT id FROM merchants WHERE id = ? AND owner_id = ?').get(parseInt(merchant_id, 10), req.user.id);
    if (!merch) {
      return res.status(400).json({ error: 'Selected merchant does not belong to your account.' });
    }
    validMerchantId = merch.id;
  }

  try {
    const now = getNowSQLiteUTC();
    const result = db.prepare(`
      INSERT INTO products (
        name, category, cost_price, selling_price, quantity_in_stock,
        low_stock_threshold, shop_id, merchant_id, unit, reorder_quantity, sku, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(cleanName, cleanCategory, cost, sell, qty, threshold, branch.id, validMerchantId, cleanUnit, Math.max(0, reorderQty), String(sku || '').trim(), now);

    const productId = Number(result.lastInsertRowid);

    if (validMerchantId) {
      db.prepare('INSERT OR IGNORE INTO merchant_products (merchant_id, product_id) VALUES (?, ?)').run(validMerchantId, productId);
    }

    // Trigger notification if initial stock is at or below threshold
    if (qty <= threshold) {
      const suggested = computeSuggestedQty(qty, threshold, reorderQty);
      const msg = `Low stock alert: "${cleanName}" has only ${qty} ${cleanUnit} remaining at ${branch.branch_name || branch.shop_name} (minimum: ${threshold} ${cleanUnit}).`;
      db.prepare(`
        INSERT INTO notifications (product_id, message, is_read, type, merchant_id, suggested_qty, shop_id, created_at)
        VALUES (?, ?, 0, 'low_stock', ?, ?, ?, ?)
      `).run(productId, msg, validMerchantId, suggested, branch.id, now);
    }

    return res.status(201).json({ id: productId, message: 'Product created successfully.' });
  } catch (error) {
    console.error('Error creating product:', error);
    return res.status(500).json({ error: 'Internal server error while creating product.' });
  }
});

// @route   PUT /api/products/:id
// @desc    Update/Restock product (Owner only)
// @access  Private (Owner)
router.put('/:id', requireAuth, requireRole('owner'), (req, res) => {
  const { id } = req.params;
  const {
    name, category, cost_price, selling_price, quantity_in_stock,
    low_stock_threshold, merchant_id, unit, reorder_quantity, sku
  } = req.body;

  const cleanName = String(name || '').trim();
  const cleanCategory = String(category || '').trim();
  const cost = parseFloat(cost_price);
  const sell = parseFloat(selling_price);
  const qty = parseInt(quantity_in_stock, 10);
  const threshold = low_stock_threshold !== undefined && low_stock_threshold !== '' ? parseInt(low_stock_threshold, 10) : 5;
  const reorderQty = reorder_quantity !== undefined && reorder_quantity !== '' ? parseInt(reorder_quantity, 10) : 0;
  const cleanUnit = String(unit || 'units').trim() || 'units';

  if (!cleanName || !cleanCategory || !Number.isFinite(cost) || !Number.isFinite(sell) || !Number.isFinite(qty)) {
    return res.status(400).json({ error: 'All required product fields must be valid.' });
  }
  if (cost < 0 || sell < 0 || qty < 0 || threshold < 0) {
    return res.status(400).json({ error: 'Prices, stock quantity, and threshold cannot be negative.' });
  }

  try {
    const product = db.prepare(`
      SELECT p.*, s.owner_id, s.branch_name, s.shop_name
      FROM products p
      JOIN shop_details s ON p.shop_id = s.id
      WHERE p.id = ?
    `).get(id);

    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    const isOwner = product.owner_id === req.user.id;
    if (!isOwner) {
      return res.status(403).json({ error: 'Forbidden: Access to another shop\'s product is denied.' });
    }

    let validMerchantId = product.merchant_id;
    if (merchant_id !== undefined) {
      if (merchant_id === '' || merchant_id === null) {
        validMerchantId = null;
      } else {
        const merch = db.prepare('SELECT id FROM merchants WHERE id = ? AND owner_id = ?').get(parseInt(merchant_id, 10), req.user.id);
        if (!merch) {
          return res.status(400).json({ error: 'Selected merchant does not belong to your account.' });
        }
        validMerchantId = merch.id;
      }
    }

    const now = getNowSQLiteUTC();
    db.prepare(`
      UPDATE products
      SET name = ?, category = ?, cost_price = ?, selling_price = ?, quantity_in_stock = ?,
          low_stock_threshold = ?, merchant_id = ?, unit = ?, reorder_quantity = ?, sku = ?, updated_at = ?
      WHERE id = ?
    `).run(cleanName, cleanCategory, cost, sell, qty, threshold, validMerchantId, cleanUnit, Math.max(0, reorderQty), sku !== undefined ? String(sku).trim() : (product.sku || ''), now, id);

    if (validMerchantId) {
      db.prepare('INSERT OR IGNORE INTO merchant_products (merchant_id, product_id) VALUES (?, ?)').run(validMerchantId, id);
    }

    // Auto-clear unread notifications when restocked strictly above minimum threshold
    if (qty > threshold) {
      db.prepare(`
        UPDATE notifications
        SET is_read = 1
        WHERE product_id = ? AND is_read = 0
      `).run(id);
    } else {
      const suggested = computeSuggestedQty(qty, threshold, reorderQty);
      const existingUnread = db.prepare(`
        SELECT id FROM notifications
        WHERE product_id = ? AND is_read = 0
      `).get(id);

      const msg = `Low stock alert: "${cleanName}" has only ${qty} ${cleanUnit} remaining at ${product.branch_name || product.shop_name} (minimum: ${threshold} ${cleanUnit}).`;
      if (!existingUnread) {
        db.prepare(`
          INSERT INTO notifications (product_id, message, is_read, type, merchant_id, suggested_qty, shop_id, created_at)
          VALUES (?, ?, 0, 'low_stock', ?, ?, ?, ?)
        `).run(id, msg, validMerchantId, suggested, product.shop_id, now);
      } else {
        db.prepare(`
          UPDATE notifications
          SET message = ?, merchant_id = ?, suggested_qty = ?
          WHERE id = ?
        `).run(msg, validMerchantId, suggested, existingUnread.id);
      }
    }

    return res.json({ message: 'Product updated successfully.' });
  } catch (error) {
    console.error('Error updating product:', error);
    return res.status(500).json({ error: 'Internal server error while updating product.' });
  }
});

// @route   POST /api/products/apply-markup
// @desc    Explicit owner-confirmed action to apply configured markup % (default 40%) to products
//          currently priced at or below cost (selling_price <= cost_price) in the owner's branch.
//          Does NOT touch historical sales records!
// @access  Private (Owner)
router.post('/apply-markup', requireAuth, requireRole('owner'), (req, res) => {
  const { branch_id, markup_percent, mode } = req.body;
  const targetShopId = branch_id ? parseInt(branch_id, 10) : req.user.shop_id;
  const branch = verifyOwnerBranch(targetShopId, req.user);
  if (!branch) {
    return res.status(403).json({ error: 'Forbidden: You do not own the specified branch.' });
  }

  const ownerMarkup = markup_percent !== undefined && markup_percent !== ''
    ? Number(markup_percent)
    : (req.user.target_profit_margin ?? 40);
  if (!Number.isFinite(ownerMarkup) || ownerMarkup < 0 || ownerMarkup > 500) {
    return res.status(400).json({ error: 'Markup percent must be between 0% and 500%.' });
  }

  db.exec('BEGIN TRANSACTION;');
  try {
    const candidates = mode === 'all'
      ? db.prepare('SELECT id, name, cost_price, selling_price FROM products WHERE shop_id = ? AND cost_price > 0').all(branch.id)
      : db.prepare('SELECT id, name, cost_price, selling_price FROM products WHERE shop_id = ? AND cost_price > 0 AND selling_price <= cost_price').all(branch.id);

    const updateStmt = db.prepare('UPDATE products SET selling_price = ?, updated_at = ? WHERE id = ? AND shop_id = ?');
    const now = getNowSQLiteUTC();
    const updated = [];

    for (const p of candidates) {
      const calc = calculateMarginPricing(p.cost_price, ownerMarkup, 1);
      updateStmt.run(calc.suggested_selling_price, now, p.id, branch.id);
      updated.push({
        id: p.id,
        name: p.name,
        cost_price: p.cost_price,
        old_selling_price: p.selling_price,
        new_selling_price: calc.suggested_selling_price
      });
    }

    db.exec('COMMIT;');
    return res.json({
      message: `Applied ${ownerMarkup}% markup to ${updated.length} product(s). Historical sales records were not modified.`,
      updated_count: updated.length,
      updated
    });
  } catch (error) {
    db.exec('ROLLBACK;');
    console.error('Error applying markup:', error);
    return res.status(500).json({ error: 'Internal server error applying markup.' });
  }
});

// @route   DELETE /api/products/:id
// @desc    Delete a product (Owner only)
// @access  Private (Owner)
router.delete('/:id', requireAuth, requireRole('owner'), (req, res) => {
  const { id } = req.params;
  try {
    const product = db.prepare(`
      SELECT p.id, p.name, p.shop_id, s.owner_id
      FROM products p
      JOIN shop_details s ON p.shop_id = s.id
      WHERE p.id = ?
    `).get(id);

    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    const isOwner = product.owner_id === req.user.id;
    if (!isOwner) {
      return res.status(403).json({ error: 'Forbidden: Access to another shop\'s product is denied.' });
    }

    db.prepare('DELETE FROM products WHERE id = ?').run(id);
    return res.json({ message: `Product "${product.name}" deleted successfully.` });
  } catch (error) {
    console.error('Error deleting product:', error);
    return res.status(500).json({ error: 'Internal server error while deleting product.' });
  }
});

export default router;
