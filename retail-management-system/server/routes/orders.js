import express from 'express';
import db from '../db/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  buildOrderMessage,
  buildWhatsAppUrl,
  isWhatsAppCloudConfigured,
  sendViaWhatsAppCloudAPI
} from '../utils/orderMessages.js';
import { getNowSQLiteUTC } from '../utils/timezone.js';

const router = express.Router();

// @route   GET /api/orders
// @desc    Get all merchant orders for the authenticated owner
// @access  Private (Owner only)
router.get('/', requireAuth, requireRole('owner'), (req, res) => {
  try {
    const orders = db.prepare(`
      SELECT o.*, s.branch_name, s.shop_name
      FROM merchant_orders o
      JOIN shop_details s ON o.shop_id = s.id
      WHERE o.owner_id = ?
      ORDER BY o.created_at DESC
    `).all(req.user.id);

    return res.json({
      whatsapp_api_configured: isWhatsAppCloudConfigured(),
      orders: orders.map((o) => ({
        ...o,
        whatsapp_url: o.merchant_phone ? buildWhatsAppUrl(o.merchant_phone, o.message_text) : null
      }))
    });
  } catch (error) {
    console.error('Error fetching merchant orders:', error);
    return res.status(500).json({ error: 'Internal server error fetching orders.' });
  }
});

// @route   POST /api/orders/preview
// @desc    Generate a localized order message preview (en / te / hi) before owner approval
// @access  Private (Owner only)
router.post('/preview', requireAuth, requireRole('owner'), (req, res) => {
  const { product_id, merchant_id, quantity, language } = req.body;
  const lang = ['en', 'te', 'hi'].includes(language) ? language : (req.user.voice_language || 'en');

  try {
    const product = db.prepare(`
      SELECT p.*, s.shop_name, s.branch_name, s.owner_id, s.contact as shop_contact
      FROM products p
      JOIN shop_details s ON p.shop_id = s.id
      WHERE p.id = ? AND s.owner_id = ?
    `).get(parseInt(product_id, 10), req.user.id);

    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    const targetMerchantId = merchant_id ? parseInt(merchant_id, 10) : product.merchant_id;
    const merchant = targetMerchantId
      ? db.prepare('SELECT * FROM merchants WHERE id = ? AND owner_id = ?').get(targetMerchantId, req.user.id)
      : null;

    const suggestedQty = Math.max(
      1,
      parseInt(quantity, 10) ||
      product.reorder_quantity ||
      Math.max(product.low_stock_threshold * 2 - product.quantity_in_stock, product.low_stock_threshold, 5)
    );

    const messageText = buildOrderMessage({
      language: lang,
      merchantName: merchant?.name || '',
      shopName: product.shop_name || '',
      branchName: product.branch_name || '',
      ownerName: req.user.name,
      ownerContact: req.user.contact || product.shop_contact || '',
      productName: product.name,
      currentStock: product.quantity_in_stock,
      quantity: suggestedQty,
      unit: product.unit || 'units'
    });

    return res.json({
      language: lang,
      quantity: suggestedQty,
      unit: product.unit || 'units',
      merchant,
      message_text: messageText,
      whatsapp_url: merchant?.phone ? buildWhatsAppUrl(merchant.phone, messageText) : null,
      whatsapp_api_configured: isWhatsAppCloudConfigured()
    });
  } catch (error) {
    console.error('Error building order preview:', error);
    return res.status(500).json({ error: 'Internal server error building message preview.' });
  }
});

// @route   POST /api/orders
// @desc    Create a draft order awaiting owner approval (NEVER auto-sends!)
// @access  Private (Owner only)
router.post('/', requireAuth, requireRole('owner'), (req, res) => {
  const { product_id, merchant_id, notification_id, quantity, language, message_text } = req.body;
  const qty = parseInt(quantity, 10);
  const lang = ['en', 'te', 'hi'].includes(language) ? language : 'en';

  if (!product_id || !Number.isFinite(qty) || qty <= 0) {
    return res.status(400).json({ error: 'Valid product and positive reorder quantity are required.' });
  }

  try {
    const product = db.prepare(`
      SELECT p.*, s.shop_name, s.branch_name, s.contact as shop_contact
      FROM products p
      JOIN shop_details s ON p.shop_id = s.id
      WHERE p.id = ? AND s.owner_id = ?
    `).get(parseInt(product_id, 10), req.user.id);

    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    const targetMerchantId = merchant_id ? parseInt(merchant_id, 10) : product.merchant_id;
    const merchant = targetMerchantId
      ? db.prepare('SELECT * FROM merchants WHERE id = ? AND owner_id = ?').get(targetMerchantId, req.user.id)
      : null;

    if (!merchant) {
      return res.status(400).json({ error: 'Please link or select a merchant before creating an order.' });
    }

    const finalMessage = String(message_text || '').trim() || buildOrderMessage({
      language: lang,
      merchantName: merchant.name,
      shopName: product.shop_name || '',
      branchName: product.branch_name || '',
      ownerName: req.user.name,
      ownerContact: req.user.contact || product.shop_contact || '',
      productName: product.name,
      currentStock: product.quantity_in_stock,
      quantity: qty,
      unit: product.unit || 'units'
    });

    const result = db.prepare(`
      INSERT INTO merchant_orders (
        owner_id, shop_id, merchant_id, product_id, notification_id,
        product_name, merchant_name, merchant_phone, quantity, unit,
        language, message_text, status, delivery_channel, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval', 'none', ?)
    `).run(
      req.user.id,
      product.shop_id,
      merchant.id,
      product.id,
      notification_id ? parseInt(notification_id, 10) : null,
      product.name,
      merchant.name,
      merchant.phone,
      qty,
      product.unit || 'units',
      lang,
      finalMessage,
      getNowSQLiteUTC()
    );

    const order = db.prepare('SELECT * FROM merchant_orders WHERE id = ?').get(result.lastInsertRowid);
    return res.status(201).json({
      message: 'Order created and saved as Pending Approval. Review and click Approve Order to send.',
      order: {
        ...order,
        whatsapp_url: buildWhatsAppUrl(merchant.phone, finalMessage)
      }
    });
  } catch (error) {
    console.error('Error creating order:', error);
    return res.status(500).json({ error: 'Internal server error creating order.' });
  }
});

// @route   POST /api/orders/:id/approve-and-send
// @desc    Explicit owner approval gate. Only after this call is an order approved/sent via WhatsApp API or link.
// @access  Private (Owner only)
router.post('/:id/approve-and-send', requireAuth, requireRole('owner'), async (req, res) => {
  const orderId = parseInt(req.params.id, 10);
  const { quantity, language, message_text, mode } = req.body;

  try {
    const order = db.prepare('SELECT * FROM merchant_orders WHERE id = ? AND owner_id = ?').get(orderId, req.user.id);
    if (!order) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    const finalQty = quantity !== undefined && parseInt(quantity, 10) > 0 ? parseInt(quantity, 10) : order.quantity;
    const finalLang = ['en', 'te', 'hi'].includes(language) ? language : order.language;
    const finalMessage = String(message_text || '').trim() || order.message_text;
    const now = getNowSQLiteUTC();
    const whatsappUrl = buildWhatsAppUrl(order.merchant_phone, finalMessage);

    // If owner explicitly chose WhatsApp link mode OR Cloud API is not configured:
    if (mode === 'whatsapp_link' || !isWhatsAppCloudConfigured()) {
      db.prepare(`
        UPDATE merchant_orders
        SET quantity = ?, language = ?, message_text = ?,
            status = 'whatsapp_opened', delivery_channel = 'whatsapp_link',
            delivery_error = '', approved_at = ?
        WHERE id = ? AND owner_id = ?
      `).run(finalQty, finalLang, finalMessage, now, orderId, req.user.id);

      const updated = db.prepare('SELECT * FROM merchant_orders WHERE id = ?').get(orderId);
      return res.json({
        sent: false,
        channel: 'whatsapp_link',
        whatsapp_api_configured: isWhatsAppCloudConfigured(),
        whatsapp_url: whatsappUrl,
        message: isWhatsAppCloudConfigured()
          ? 'Order approved! Opening prefilled WhatsApp message.'
          : 'Order approved! WhatsApp Cloud API is not configured, so the message was NOT sent automatically. Use the prefilled WhatsApp link to send it to the merchant.',
        order: { ...updated, whatsapp_url: whatsappUrl }
      });
    }

    // Attempt real WhatsApp Cloud API send
    const sendResult = await sendViaWhatsAppCloudAPI(order.merchant_phone, finalMessage);

    if (sendResult.sent) {
      db.prepare(`
        UPDATE merchant_orders
        SET quantity = ?, language = ?, message_text = ?,
            status = 'sent', delivery_channel = 'whatsapp_api',
            delivery_error = '', approved_at = ?, sent_at = ?
        WHERE id = ? AND owner_id = ?
      `).run(finalQty, finalLang, finalMessage, now, now, orderId, req.user.id);

      // Mark linked notification as read after confirmed send
      if (order.notification_id) {
        db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(order.notification_id);
      }

      const updated = db.prepare('SELECT * FROM merchant_orders WHERE id = ?').get(orderId);
      return res.json({
        sent: true,
        channel: 'whatsapp_api',
        whatsapp_url: whatsappUrl,
        message: 'Order approved and sent to the merchant via WhatsApp API.',
        order: { ...updated, whatsapp_url: whatsappUrl }
      });
    }

    // Failed — do NOT falsely mark as sent!
    db.prepare(`
      UPDATE merchant_orders
      SET quantity = ?, language = ?, message_text = ?,
          status = 'failed', delivery_channel = 'whatsapp_api',
          delivery_error = ?, approved_at = ?
      WHERE id = ? AND owner_id = ?
    `).run(finalQty, finalLang, finalMessage, sendResult.error || 'Delivery failed', now, orderId, req.user.id);

    const updated = db.prepare('SELECT * FROM merchant_orders WHERE id = ?').get(orderId);
    return res.status(502).json({
      sent: false,
      channel: 'whatsapp_api',
      error: sendResult.error || 'WhatsApp API failed to deliver the order message.',
      whatsapp_url: whatsappUrl,
      order: { ...updated, whatsapp_url: whatsappUrl }
    });
  } catch (error) {
    console.error('Error approving/sending order:', error);
    return res.status(500).json({ error: 'Internal server error approving order.' });
  }
});

// @route   DELETE /api/orders/:id
// @desc    Delete a pending order
// @access  Private (Owner only)
router.delete('/:id', requireAuth, requireRole('owner'), (req, res) => {
  const orderId = parseInt(req.params.id, 10);
  try {
    const order = db.prepare('SELECT * FROM merchant_orders WHERE id = ? AND owner_id = ?').get(orderId, req.user.id);
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    db.prepare('DELETE FROM merchant_orders WHERE id = ? AND owner_id = ?').run(orderId, req.user.id);
    return res.json({ message: 'Order deleted successfully.' });
  } catch (error) {
    console.error('Error deleting order:', error);
    return res.status(500).json({ error: 'Internal server error deleting order.' });
  }
});

export default router;
