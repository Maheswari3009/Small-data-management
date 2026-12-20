import express from 'express';
import multer from 'multer';
import crypto from 'crypto';
import path from 'path';
import db from '../db/index.js';
import { requireAuth, requireRole, verifyOwnerBranch } from '../middleware/auth.js';
import { extractTextFromImage, extractTextFromPDF, parseInvoiceText } from '../utils/billExtractor.js';
import { getNowSQLiteUTC, getTodayIST } from '../utils/timezone.js';
import { calculateMarginPricing, normalizeMargin, round2 } from '../utils/pricing.js';

const router = express.Router();

const ALLOWED_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'application/pdf'
]);
const ALLOWED_EXTS = new Set(['.jpg', '.jpeg', '.png', '.pdf']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_MIMES.has(file.mimetype) && !ALLOWED_EXTS.has(ext)) {
      return cb(new Error('Unsupported file type. Please upload a JPG, JPEG, PNG image or a PDF invoice.'));
    }
    cb(null, true);
  }
});

// @route   POST /api/bills/upload
// @desc    Upload a purchase bill (JPG/JPEG/PNG/PDF), extract text & structured items for owner preview
// @access  Private (Owner only)
router.post('/upload', requireAuth, requireRole('owner'), upload.single('bill'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Please select a bill image (JPG, JPEG, PNG) or PDF file to upload.' });
  }

  const branchId = req.body.branch_id ? parseInt(req.body.branch_id, 10) : req.user.shop_id;
  const branch = verifyOwnerBranch(branchId, req.user);
  if (!branch) {
    return res.status(403).json({ error: 'Forbidden: You do not own the selected branch.' });
  }

  const fileHash = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
  const ext = path.extname(req.file.originalname || '').toLowerCase();
  const isPdf = req.file.mimetype === 'application/pdf' || ext === '.pdf';

  try {
    // Duplicate invoice file check (against already confirmed bills)
    const duplicate = db.prepare(`
      SELECT id, invoice_number, file_name, confirmed_at, status
      FROM purchase_bills
      WHERE owner_id = ? AND file_hash = ? AND status = 'confirmed'
      LIMIT 1
    `).get(req.user.id, fileHash);

    if (duplicate) {
      return res.status(409).json({
        error: `This exact bill file ("${duplicate.file_name}") has already been processed and added to inventory${duplicate.invoice_number ? ` (Invoice #${duplicate.invoice_number})` : ''}. Duplicate processing is blocked.`,
        duplicate_bill_id: duplicate.id
      });
    }

    // Extract text from PDF or image
    let rawText = '';
    try {
      rawText = isPdf
        ? await extractTextFromPDF(req.file.buffer)
        : await extractTextFromImage(req.file.buffer);
    } catch (extractErr) {
      console.error('Bill text extraction failed:', extractErr);
      return res.status(422).json({
        error: isPdf
          ? 'Could not read this PDF file. Please ensure it is a valid, unlocked PDF invoice.'
          : 'OCR could not read this image. Please upload a clearer, well-lit photograph of the bill.'
      });
    }

    if (!rawText || rawText.replace(/\s+/g, '').length < 5) {
      return res.status(422).json({
        error: isPdf
          ? 'No readable text was found inside this PDF (it may be a scanned image PDF). Try uploading a clear JPG/PNG photo of each page instead.'
          : 'The uploaded image appears blurry or blank. No readable text could be extracted. Please upload a clearer photo.'
      });
    }

    // Load owner's products (for this branch) & merchants for automatic matching
    const existingProducts = db.prepare(`
      SELECT id, name, category, cost_price, selling_price, quantity_in_stock, unit
      FROM products
      WHERE shop_id = ?
    `).all(branch.id);

    const existingMerchants = db.prepare(`
      SELECT id, name, business_name, phone
      FROM merchants
      WHERE owner_id = ?
    `).all(req.user.id);

    const ownerMargin = normalizeMargin(req.user.target_profit_margin ?? 40);
    const parsed = parseInvoiceText(rawText, existingProducts, existingMerchants);
    const prodById = new Map(existingProducts.map(p => [p.id, p]));

    // Backend calculation of target profit margin (default 45%) for every extracted item
    const calculatedItems = parsed.items.map((item) => {
      const pricing = calculateMarginPricing(item.unit_price, ownerMargin, item.quantity);
      const matched = item.product_id ? prodById.get(item.product_id) : null;
      // For NEW products: default approved selling price = suggested selling price (45% margin)
      // For EXISTING products: keep existing selling price by default (do NOT overwrite without owner confirmation!)
      const defaultApprovedSell = matched
        ? round2(matched.selling_price)
        : pricing.suggested_selling_price;
      const expectedProfitPerUnit = round2(defaultApprovedSell - item.unit_price);
      return {
        ...item,
        profit_margin: pricing.profit_margin,
        suggested_selling_price: pricing.suggested_selling_price,
        selling_price: defaultApprovedSell,
        expected_profit_per_unit: expectedProfitPerUnit,
        total_expected_profit: round2(expectedProfitPerUnit * item.quantity),
        overwrite_selling_price: matched ? 0 : 1,
        current_selling_price: matched ? round2(matched.selling_price) : null
      };
    });

    // Warn if extracted invoice number matches an already confirmed bill
    const duplicateInvoiceNo = parsed.invoice_number
      ? db.prepare(`
          SELECT id, invoice_number, file_name FROM purchase_bills
          WHERE owner_id = ? AND LOWER(invoice_number) = LOWER(?) AND status = 'confirmed'
          LIMIT 1
        `).get(req.user.id, parsed.invoice_number)
      : null;

    // Save draft bill in DB with status='preview' (does NOT modify inventory yet!)
    db.exec('BEGIN TRANSACTION;');
    let billId;
    try {
      const insertBill = db.prepare(`
        INSERT INTO purchase_bills (
          owner_id, shop_id, merchant_id, merchant_name, merchant_contact,
          invoice_number, invoice_date, file_name, file_type, file_hash,
          raw_text, total_amount, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'preview', ?)
      `).run(
        req.user.id,
        branch.id,
        parsed.merchant_id,
        parsed.merchant_name || '',
        parsed.merchant_contact || '',
        parsed.invoice_number || '',
        parsed.invoice_date || getTodayIST(),
        req.file.originalname || (isPdf ? 'invoice.pdf' : 'invoice.jpg'),
        isPdf ? 'pdf' : 'image',
        fileHash,
        rawText.slice(0, 15000),
        parsed.total_amount || 0,
        getNowSQLiteUTC()
      );
      billId = Number(insertBill.lastInsertRowid);

      const insertItem = db.prepare(`
        INSERT INTO purchase_bill_items (
          bill_id, product_id, product_name, category, quantity, unit_price, total_price, action,
          profit_margin, suggested_selling_price, selling_price, expected_profit_per_unit,
          total_expected_profit, overwrite_selling_price
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const item of calculatedItems) {
        insertItem.run(
          billId,
          item.product_id,
          item.product_name,
          item.category || 'General',
          item.quantity,
          item.unit_price,
          item.total_price,
          item.action,
          item.profit_margin,
          item.suggested_selling_price,
          item.selling_price,
          item.expected_profit_per_unit,
          item.total_expected_profit,
          item.overwrite_selling_price
        );
      }

      db.exec('COMMIT;');
    } catch (dbErr) {
      db.exec('ROLLBACK;');
      throw dbErr;
    }

    const bill = db.prepare('SELECT * FROM purchase_bills WHERE id = ?').get(billId);
    const items = db.prepare('SELECT * FROM purchase_bill_items WHERE bill_id = ?').all(billId);

    return res.status(201).json({
      message: calculatedItems.length > 0
        ? `Extracted ${calculatedItems.length} product item(s) with ${ownerMargin}% target profit markup. Please review and confirm before updating inventory.`
        : 'Bill text was read, but line items could not be auto-detected cleanly. You can add/edit rows manually before confirming.',
      warning: duplicateInvoiceNo
        ? `Warning: Invoice #${duplicateInvoiceNo.invoice_number} was already processed earlier ("${duplicateInvoiceNo.file_name}"). Please verify this is not a duplicate bill.`
        : null,
      target_profit_margin: ownerMargin,
      bill: {
        ...bill,
        items: items.map((it, idx) => ({
          ...it,
          current_stock: calculatedItems[idx]?.current_stock ?? null,
          current_selling_price: calculatedItems[idx]?.current_selling_price ?? null,
          matched_product_name: calculatedItems[idx]?.matched_product_name ?? null
        }))
      }
    });
  } catch (error) {
    console.error('Error processing bill upload:', error);
    return res.status(500).json({ error: 'Internal server error while processing purchase bill.' });
  }
});

// @route   GET /api/bills
// @desc    List purchase bills for owner (optional branch_id filter)
// @access  Private (Owner only)
router.get('/', requireAuth, requireRole('owner'), (req, res) => {
  const { branch_id } = req.query;
  try {
    let bills;
    if (branch_id) {
      const branch = verifyOwnerBranch(branch_id, req.user);
      if (!branch) {
        return res.status(403).json({ error: 'Forbidden: Branch access denied.' });
      }
      bills = db.prepare(`
        SELECT b.id, b.shop_id, b.merchant_id, b.merchant_name, b.merchant_contact,
               b.invoice_number, b.invoice_date, b.file_name, b.file_type,
               b.total_amount, b.status, b.confirmed_at, b.created_at,
               s.branch_name,
               (SELECT COUNT(*) FROM purchase_bill_items i WHERE i.bill_id = b.id) as item_count
        FROM purchase_bills b
        JOIN shop_details s ON b.shop_id = s.id
        WHERE b.owner_id = ? AND b.shop_id = ?
        ORDER BY b.created_at DESC
      `).all(req.user.id, branch.id);
    } else {
      bills = db.prepare(`
        SELECT b.id, b.shop_id, b.merchant_id, b.merchant_name, b.merchant_contact,
               b.invoice_number, b.invoice_date, b.file_name, b.file_type,
               b.total_amount, b.status, b.confirmed_at, b.created_at,
               s.branch_name,
               (SELECT COUNT(*) FROM purchase_bill_items i WHERE i.bill_id = b.id) as item_count
        FROM purchase_bills b
        JOIN shop_details s ON b.shop_id = s.id
        WHERE b.owner_id = ?
        ORDER BY b.created_at DESC
      `).all(req.user.id);
    }
    return res.json(bills);
  } catch (error) {
    console.error('Error fetching purchase bills:', error);
    return res.status(500).json({ error: 'Internal server error fetching purchase bills.' });
  }
});

// @route   GET /api/bills/:id
// @desc    Get single purchase bill with items
// @access  Private (Owner only)
router.get('/:id', requireAuth, requireRole('owner'), (req, res) => {
  const billId = parseInt(req.params.id, 10);
  try {
    const bill = db.prepare('SELECT * FROM purchase_bills WHERE id = ? AND owner_id = ?').get(billId, req.user.id);
    if (!bill) return res.status(404).json({ error: 'Purchase bill not found.' });
    const items = db.prepare(`
      SELECT i.*, p.selling_price AS current_selling_price, p.quantity_in_stock AS current_stock, p.name AS matched_product_name
      FROM purchase_bill_items i
      LEFT JOIN products p ON i.product_id = p.id
      WHERE i.bill_id = ?
    `).all(billId);
    return res.json({ ...bill, items });
  } catch (error) {
    console.error('Error fetching bill details:', error);
    return res.status(500).json({ error: 'Internal server error fetching bill details.' });
  }
});

// @route   POST /api/bills/:id/confirm
// @desc    Owner confirms extracted bill details and atomically updates inventory stock
// @access  Private (Owner only)
router.post('/:id/confirm', requireAuth, requireRole('owner'), (req, res) => {
  const billId = parseInt(req.params.id, 10);
  const {
    invoice_number,
    invoice_date,
    merchant_id,
    merchant_name,
    merchant_contact,
    total_amount,
    items
  } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'At least one product item is required before confirming the bill.' });
  }

  db.exec('BEGIN TRANSACTION;');
  try {
    const bill = db.prepare('SELECT * FROM purchase_bills WHERE id = ? AND owner_id = ?').get(billId, req.user.id);
    if (!bill) {
      db.exec('ROLLBACK;');
      return res.status(404).json({ error: 'Purchase bill not found.' });
    }

    if (bill.status === 'confirmed') {
      db.exec('ROLLBACK;');
      return res.status(409).json({ error: 'This purchase bill has already been confirmed and applied to inventory.' });
    }

    // Prevent duplicate invoice number for the same owner
    const cleanInvNo = String(invoice_number || '').trim();
    if (cleanInvNo) {
      const dupInv = db.prepare(`
        SELECT id FROM purchase_bills
        WHERE owner_id = ? AND id != ? AND LOWER(invoice_number) = LOWER(?) AND status = 'confirmed'
      `).get(req.user.id, billId, cleanInvNo);
      if (dupInv) {
        db.exec('ROLLBACK;');
        return res.status(409).json({
          error: `Invoice number "${cleanInvNo}" has already been confirmed previously. Duplicate invoice processing is prevented.`
        });
      }
    }

    // Validate merchant ownership if specified
    let validMerchantId = null;
    if (merchant_id) {
      const merch = db.prepare('SELECT id FROM merchants WHERE id = ? AND owner_id = ?').get(parseInt(merchant_id, 10), req.user.id);
      if (merch) validMerchantId = merch.id;
    }

    const now = getNowSQLiteUTC();
    db.prepare('DELETE FROM purchase_bill_items WHERE bill_id = ?').run(billId);

    const ownerMargin = normalizeMargin(req.user.target_profit_margin ?? 40);
    const updatedProducts = [];
    const addedProducts = [];
    let computedTotal = 0;
    let totalExpectedProfitAll = 0;

    for (const raw of items) {
      const pName = String(raw.product_name || '').trim();
      const qty = parseInt(raw.quantity, 10);
      const unitPrice = round2(parseFloat(raw.unit_price));
      const itemMargin = normalizeMargin(raw.profit_margin !== undefined && raw.profit_margin !== '' ? raw.profit_margin : ownerMargin);
      const pricing = calculateMarginPricing(unitPrice, itemMargin, qty);

      const category = String(raw.category || 'General').trim() || 'General';
      const unit = String(raw.unit || 'units').trim() || 'units';

      if (!pName || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0) {
        db.exec('ROLLBACK;');
        return res.status(400).json({ error: `Invalid item details for "${pName || 'unnamed item'}". Quantity must be > 0 and price >= 0.` });
      }

      const lineTotal = Number.isFinite(parseFloat(raw.total_price)) && parseFloat(raw.total_price) >= 0
        ? round2(parseFloat(raw.total_price))
        : round2(qty * unitPrice);
      computedTotal += lineTotal;

      // Try explicit product_id first, then case-insensitive exact match in same branch
      let existing = null;
      if (raw.action !== 'add' && raw.product_id) {
        existing = db.prepare('SELECT * FROM products WHERE id = ? AND shop_id = ?').get(parseInt(raw.product_id, 10), bill.shop_id);
      }
      if (!existing && raw.action === 'update') {
        existing = db.prepare('SELECT * FROM products WHERE LOWER(name) = LOWER(?) AND shop_id = ?').get(pName, bill.shop_id);
      }

      const explicitSell = raw.selling_price !== undefined && raw.selling_price !== '' && raw.selling_price !== null
        ? round2(parseFloat(raw.selling_price))
        : null;

      if (existing) {
        const newStock = existing.quantity_in_stock + qty;
        // CRITICAL RULE: Do NOT overwrite an existing manually edited selling price without explicit owner approval!
        const shouldOverwriteSell = Boolean(raw.overwrite_selling_price) && explicitSell !== null && Number.isFinite(explicitSell) && explicitSell >= 0;
        const finalSellPrice = shouldOverwriteSell ? explicitSell : round2(existing.selling_price);
        const profitPerUnit = round2(finalSellPrice - unitPrice);
        const lineExpectedProfit = round2(profitPerUnit * qty);
        totalExpectedProfitAll = round2(totalExpectedProfitAll + lineExpectedProfit);

        db.prepare(`
          UPDATE products
          SET quantity_in_stock = ?,
              cost_price = ?,
              selling_price = ?,
              merchant_id = COALESCE(?, merchant_id),
              updated_at = ?
          WHERE id = ? AND shop_id = ?
        `).run(newStock, unitPrice, finalSellPrice, validMerchantId, now, existing.id, bill.shop_id);

        if (validMerchantId) {
          db.prepare('INSERT OR IGNORE INTO merchant_products (merchant_id, product_id) VALUES (?, ?)').run(validMerchantId, existing.id);
        }

        // Auto-clear low stock unread notifications if restocked above minimum threshold
        if (newStock > existing.low_stock_threshold) {
          db.prepare('UPDATE notifications SET is_read = 1 WHERE product_id = ? AND is_read = 0').run(existing.id);
        }

        db.prepare(`
          INSERT INTO purchase_bill_items (
            bill_id, product_id, product_name, category, quantity, unit_price, total_price, action,
            profit_margin, suggested_selling_price, selling_price, expected_profit_per_unit,
            total_expected_profit, overwrite_selling_price
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'update', ?, ?, ?, ?, ?, ?)
        `).run(
          billId, existing.id, pName, existing.category, qty, unitPrice, lineTotal,
          itemMargin, pricing.suggested_selling_price, finalSellPrice, profitPerUnit,
          lineExpectedProfit, shouldOverwriteSell ? 1 : 0
        );

        updatedProducts.push({
          id: existing.id,
          name: existing.name,
          added_qty: qty,
          new_stock: newStock,
          cost_price: unitPrice,
          selling_price: finalSellPrice,
          selling_price_updated: shouldOverwriteSell
        });
      } else {
        // New product: default selling price to 45% (or owner-configured) margin suggested price
        const finalSellPrice = explicitSell !== null && Number.isFinite(explicitSell) && explicitSell >= 0
          ? explicitSell
          : pricing.suggested_selling_price;
        const profitPerUnit = round2(finalSellPrice - unitPrice);
        const lineExpectedProfit = round2(profitPerUnit * qty);
        totalExpectedProfitAll = round2(totalExpectedProfitAll + lineExpectedProfit);

        const threshold = raw.low_stock_threshold !== undefined && parseInt(raw.low_stock_threshold, 10) >= 0
          ? parseInt(raw.low_stock_threshold, 10)
          : 5;

        const inserted = db.prepare(`
          INSERT INTO products (name, category, cost_price, selling_price, quantity_in_stock, low_stock_threshold, shop_id, merchant_id, unit, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(pName, category, unitPrice, finalSellPrice, qty, threshold, bill.shop_id, validMerchantId, unit, now);

        const newProductId = Number(inserted.lastInsertRowid);
        if (validMerchantId) {
          db.prepare('INSERT OR IGNORE INTO merchant_products (merchant_id, product_id) VALUES (?, ?)').run(validMerchantId, newProductId);
        }

        db.prepare(`
          INSERT INTO purchase_bill_items (
            bill_id, product_id, product_name, category, quantity, unit_price, total_price, action,
            profit_margin, suggested_selling_price, selling_price, expected_profit_per_unit,
            total_expected_profit, overwrite_selling_price
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'add', ?, ?, ?, ?, ?, 1)
        `).run(
          billId, newProductId, pName, category, qty, unitPrice, lineTotal,
          itemMargin, pricing.suggested_selling_price, finalSellPrice, profitPerUnit,
          lineExpectedProfit
        );

        addedProducts.push({
          id: newProductId,
          name: pName,
          quantity: qty,
          cost_price: unitPrice,
          selling_price: finalSellPrice,
          expected_profit_per_unit: profitPerUnit
        });
      }
    }

    const finalTotal = Number.isFinite(parseFloat(total_amount)) && parseFloat(total_amount) > 0
      ? parseFloat(total_amount)
      : Number(computedTotal.toFixed(2));

    db.prepare(`
      UPDATE purchase_bills
      SET invoice_number = ?,
          invoice_date = ?,
          merchant_id = ?,
          merchant_name = ?,
          merchant_contact = ?,
          total_amount = ?,
          status = 'confirmed',
          confirmed_at = ?
      WHERE id = ? AND owner_id = ?
    `).run(
      cleanInvNo,
      String(invoice_date || bill.invoice_date || getTodayIST()).trim(),
      validMerchantId,
      String(merchant_name || bill.merchant_name || '').trim(),
      String(merchant_contact || bill.merchant_contact || '').trim(),
      finalTotal,
      now,
      billId,
      req.user.id
    );

    db.exec('COMMIT;');

    return res.json({
      message: `Bill confirmed! Updated ${updatedProducts.length} existing product(s) and added ${addedProducts.length} new product(s). Total expected profit: ₹${totalExpectedProfitAll.toFixed(2)}.`,
      updated_products: updatedProducts,
      added_products: addedProducts,
      total_amount: finalTotal,
      total_expected_profit: totalExpectedProfitAll
    });
  } catch (error) {
    db.exec('ROLLBACK;');
    console.error('Error confirming purchase bill:', error);
    return res.status(500).json({ error: 'Internal server error confirming purchase bill.' });
  }
});

// @route   DELETE /api/bills/:id
// @desc    Delete/discard a draft (preview) purchase bill
// @access  Private (Owner only)
router.delete('/:id', requireAuth, requireRole('owner'), (req, res) => {
  const billId = parseInt(req.params.id, 10);
  try {
    const bill = db.prepare('SELECT * FROM purchase_bills WHERE id = ? AND owner_id = ?').get(billId, req.user.id);
    if (!bill) return res.status(404).json({ error: 'Purchase bill not found.' });
    if (bill.status === 'confirmed') {
      return res.status(400).json({ error: 'Confirmed purchase bills cannot be deleted because they are linked to inventory history.' });
    }
    db.prepare('DELETE FROM purchase_bills WHERE id = ? AND owner_id = ?').run(billId, req.user.id);
    return res.json({ message: 'Draft purchase bill discarded.' });
  } catch (error) {
    console.error('Error deleting draft bill:', error);
    return res.status(500).json({ error: 'Internal server error deleting draft bill.' });
  }
});

export default router;
