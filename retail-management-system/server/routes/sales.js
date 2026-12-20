import express from 'express';
import db from '../db/index.js';
import { requireAuth, requireRole, verifyOwnerBranch } from '../middleware/auth.js';
import {
  APP_TIMEZONE,
  NOW_IST_DATE_SQL,
  NOW_IST_MONTH_SQL,
  getNowSQLiteUTC,
  getTodayIST,
  getCurrentMonthIST,
  toISTDateSQL,
  toISTMonthSQL
} from '../utils/timezone.js';

const router = express.Router();

// @route   POST /api/sales
// @desc    Record a new sale, decrement inventory, trigger low-stock notification (IST timestamp)
// @access  Private (Worker or Owner)
router.post('/', requireAuth, (req, res) => {
  const productId = parseInt(req.body.product_id, 10);
  const qtySold = parseInt(req.body.quantity_sold, 10);
  const shopId = req.user.shop_id;

  if (!Number.isFinite(productId) || !Number.isFinite(qtySold) || qtySold <= 0) {
    return res.status(400).json({ error: 'Valid product ID and positive quantity are required.' });
  }

  db.exec('BEGIN TRANSACTION;');

  try {
    const product = db.prepare(`
      SELECT p.id, p.name, p.cost_price, p.selling_price, p.quantity_in_stock, p.low_stock_threshold,
             p.shop_id, p.merchant_id, COALESCE(p.unit, 'units') as unit,
             COALESCE(p.reorder_quantity, 0) as reorder_quantity,
             m.name as merchant_name, m.phone as merchant_phone
      FROM products p
      LEFT JOIN merchants m ON p.merchant_id = m.id
      WHERE p.id = ?
    `).get(productId);

    if (!product) {
      db.exec('ROLLBACK;');
      return res.status(404).json({ error: 'Product not found.' });
    }

    if (product.shop_id !== shopId) {
      db.exec('ROLLBACK;');
      return res.status(403).json({ error: 'Forbidden: Access to another shop\'s inventory is denied.' });
    }

    if (product.quantity_in_stock < qtySold) {
      db.exec('ROLLBACK;');
      return res.status(400).json({ error: `Insufficient stock. Only ${product.quantity_in_stock} ${product.unit} available.` });
    }

    const newStock = product.quantity_in_stock - qtySold;
    const now = getNowSQLiteUTC();

    // Decrement stock
    db.prepare(`
      UPDATE products
      SET quantity_in_stock = ?, updated_at = ?
      WHERE id = ? AND shop_id = ?
    `).run(newStock, now, productId, shopId);

    // Store complete historical snapshot on every new sale:
    // product_id, quantity_sold, sale_price, cost_price, profit_per_unit, total_profit
    const profitPerUnit = Math.round(((product.selling_price - product.cost_price) + Number.EPSILON) * 100) / 100;
    const totalSaleProfit = Math.round(((profitPerUnit * qtySold) + Number.EPSILON) * 100) / 100;
    const saleResult = db.prepare(`
      INSERT INTO sales (product_id, quantity_sold, sale_price, cost_price, profit_per_unit, total_profit, is_profit_estimated, sold_by_user_id, sale_date)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(productId, qtySold, product.selling_price, product.cost_price, profitPerUnit, totalSaleProfit, req.user.id, now);

    let lowStockAlert = null;

    // Trigger low-stock alert when stock REACHES or falls below minimum threshold
    if (newStock <= product.low_stock_threshold) {
      const suggestedQty = product.reorder_quantity > 0
        ? product.reorder_quantity
        : Math.max(product.low_stock_threshold * 2 - newStock, product.low_stock_threshold, 5);

      const branchInfo = db.prepare('SELECT branch_name, shop_name FROM shop_details WHERE id = ?').get(shopId);
      const branchLabel = branchInfo?.branch_name ? ` at ${branchInfo.branch_name}` : '';
      const merchantLabel = product.merchant_name ? ` Supplier: ${product.merchant_name}.` : '';
      const message = `Low stock alert: "${product.name}" has only ${newStock} ${product.unit} remaining${branchLabel} (minimum: ${product.low_stock_threshold} ${product.unit}).${merchantLabel}`;

      const existingUnread = db.prepare(`
        SELECT id FROM notifications
        WHERE product_id = ? AND is_read = 0
      `).get(productId);

      if (!existingUnread) {
        db.prepare(`
          INSERT INTO notifications (product_id, message, is_read, type, merchant_id, suggested_qty, shop_id, created_at)
          VALUES (?, ?, 0, 'low_stock', ?, ?, ?, ?)
        `).run(productId, message, product.merchant_id || null, suggestedQty, shopId, now);
      } else {
        db.prepare(`
          UPDATE notifications
          SET message = ?, merchant_id = ?, suggested_qty = ?, created_at = ?
          WHERE id = ?
        `).run(message, product.merchant_id || null, suggestedQty, now, existingUnread.id);
      }

      lowStockAlert = {
        product_id: productId,
        product_name: product.name,
        remaining_stock: newStock,
        threshold: product.low_stock_threshold,
        unit: product.unit,
        suggested_qty: suggestedQty,
        merchant_name: product.merchant_name || null
      };
    }

    db.exec('COMMIT;');

    // Never expose prices to worker role
    const responseData = {
      sale_id: Number(saleResult.lastInsertRowid),
      product_id: productId,
      product_name: product.name,
      quantity_sold: qtySold,
      unit: product.unit,
      new_stock: newStock,
      sale_date: now + 'Z'
    };

    if (req.user.role === 'owner') {
      responseData.sale_price = product.selling_price;
      responseData.cost_price = product.cost_price;
      responseData.profit_per_unit = profitPerUnit;
      responseData.total_profit = totalSaleProfit;
      responseData.total_amount = Number((product.selling_price * qtySold).toFixed(2));
      responseData.low_stock_alert = lowStockAlert;
    }

    return res.status(201).json({
      message: 'Sale recorded successfully.',
      data: responseData
    });
  } catch (error) {
    db.exec('ROLLBACK;');
    console.error('Sale transaction error:', error);
    return res.status(500).json({ error: 'Internal server error while processing the sale.' });
  }
});

// @route   GET /api/sales/mine
// @desc    Get current worker's own sales for TODAY in IST (Asia/Kolkata). No price details exposed.
// @access  Private (Worker or Owner)
router.get('/mine', requireAuth, (req, res) => {
  const shopId = req.user.shop_id;

  try {
    const sales = db.prepare(`
      SELECT s.id, p.name AS product_name, COALESCE(p.unit, 'units') AS unit, s.quantity_sold, s.sale_date
      FROM sales s
      JOIN products p ON s.product_id = p.id
      WHERE s.sold_by_user_id = ?
        AND p.shop_id = ?
        AND ${toISTDateSQL('s.sale_date')} = ${NOW_IST_DATE_SQL}
      ORDER BY s.sale_date DESC
    `).all(req.user.id, shopId);

    return res.json(sales);
  } catch (error) {
    console.error('Error fetching personal sales:', error);
    return res.status(500).json({ error: 'Internal server error fetching your sales history.' });
  }
});

// @route   GET /api/sales/records
// @desc    Worker-wise detailed sales records for owner with IST date filtering, worker filter, and search
// @access  Private (Owner only)
router.get('/records', requireAuth, requireRole('owner'), (req, res) => {
  const {
    branch_id,
    all_branches,
    worker_id,
    date,
    start_date,
    end_date,
    scope,
    search
  } = req.query;

  try {
    const params = [];
    let whereClauses = [];

    // Shop / Branch isolation (strict owner_id)
    if (all_branches === 'true') {
      whereClauses.push(`sh.owner_id = ?`);
      params.push(req.user.id);
    } else {
      let shopId = req.user.shop_id;
      if (branch_id) {
        const branch = verifyOwnerBranch(parseInt(branch_id, 10), req.user);
        if (!branch) {
          return res.status(403).json({ error: 'Forbidden: Access to another owner\'s sales records is denied.' });
        }
        shopId = branch.id;
      }
      whereClauses.push(`p.shop_id = ? AND sh.owner_id = ?`);
      params.push(shopId, req.user.id);
    }

    // Worker filter
    if (worker_id && worker_id !== 'all') {
      if (worker_id === 'owner') {
        whereClauses.push(`u.role = 'owner'`);
      } else if (worker_id === 'deleted') {
        whereClauses.push(`s.sold_by_user_id IS NULL`);
      } else {
        whereClauses.push(`s.sold_by_user_id = ?`);
        params.push(parseInt(worker_id, 10));
      }
    }

    // IST Date filter
    const todayIST = getTodayIST();
    if (start_date && end_date) {
      whereClauses.push(`${toISTDateSQL('s.sale_date')} BETWEEN ? AND ?`);
      params.push(start_date, end_date);
    } else if (date) {
      whereClauses.push(`${toISTDateSQL('s.sale_date')} = ?`);
      params.push(date);
    } else if (scope === 'all') {
      // no date filter
    } else if (scope === 'month') {
      whereClauses.push(`${toISTMonthSQL('s.sale_date')} = ${NOW_IST_MONTH_SQL}`);
    } else {
      // default: today in IST
      whereClauses.push(`${toISTDateSQL('s.sale_date')} = ${NOW_IST_DATE_SQL}`);
    }

    // Search filter (product name or worker name/username)
    const q = String(search || '').trim().toLowerCase();
    if (q) {
      whereClauses.push(`(LOWER(p.name) LIKE ? OR LOWER(COALESCE(u.name, '')) LIKE ? OR LOWER(COALESCE(u.username, '')) LIKE ?)`);
      const pat = `%${q}%`;
      params.push(pat, pat, pat);
    }

    const whereSQL = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const rows = db.prepare(`
      SELECT
        s.id,
        s.product_id,
        p.name AS product_name,
        p.category,
        COALESCE(p.unit, 'units') AS unit,
        s.quantity_sold,
        s.sale_price AS selling_price,
        COALESCE(s.cost_price, p.cost_price) AS cost_price,
        ROUND(COALESCE(s.profit_per_unit, s.sale_price - COALESCE(s.cost_price, p.cost_price)), 2) AS profit_per_unit,
        ROUND(COALESCE(s.total_profit, s.quantity_sold * (s.sale_price - COALESCE(s.cost_price, p.cost_price))), 2) AS profit,
        COALESCE(s.estimated_profit, 0) AS estimated_profit,
        COALESCE(s.is_profit_estimated, 0) AS is_profit_estimated,
        CASE WHEN s.cost_price IS NULL THEN 1 ELSE 0 END AS is_cost_estimated,
        ROUND(s.quantity_sold * s.sale_price, 2) AS total_amount,
        s.sold_by_user_id AS worker_id,
        COALESCE(u.name, 'Removed Staff') AS worker_name,
        COALESCE(u.username, u.email, '') AS worker_handle,
        COALESCE(u.role, 'worker') AS sold_by_role,
        sh.id AS branch_id,
        sh.branch_name,
        s.sale_date
      FROM sales s
      JOIN products p ON s.product_id = p.id
      JOIN shop_details sh ON p.shop_id = sh.id
      LEFT JOIN users u ON s.sold_by_user_id = u.id
      ${whereSQL}
      ORDER BY s.sale_date DESC
    `).all(...params);

    // Aggregate worker-wise totals
    const workerMap = new Map();
    let overallTotalSales = 0;
    let overallTotalUnits = 0;
    let overallTotalProfit = 0;

    for (const row of rows) {
      const key = row.worker_id !== null ? String(row.worker_id) : 'deleted';
      if (!workerMap.has(key)) {
        workerMap.set(key, {
          worker_id: row.worker_id,
          worker_name: row.worker_name,
          worker_handle: row.worker_handle,
          role: row.sold_by_role,
          total_transactions: 0,
          total_units: 0,
          total_sales: 0,
          total_profit: 0
        });
      }
      const agg = workerMap.get(key);
      agg.total_transactions += 1;
      agg.total_units += row.quantity_sold;
      agg.total_sales = Number((agg.total_sales + row.total_amount).toFixed(2));
      agg.total_profit = Number((agg.total_profit + row.profit).toFixed(2));

      overallTotalSales = Number((overallTotalSales + row.total_amount).toFixed(2));
      overallTotalUnits += row.quantity_sold;
      overallTotalProfit = Number((overallTotalProfit + row.profit).toFixed(2));
    }

    const workerTotals = Array.from(workerMap.values()).sort((a, b) => b.total_sales - a.total_sales);

    return res.json({
      timezone: APP_TIMEZONE,
      today_ist: todayIST,
      sales: rows,
      worker_totals: workerTotals,
      overall: {
        total_transactions: rows.length,
        total_units: overallTotalUnits,
        total_sales: overallTotalSales,
        total_profit: overallTotalProfit
      }
    });
  } catch (error) {
    console.error('Error fetching worker-wise sales records:', error);
    return res.status(500).json({ error: 'Internal server error fetching sales records.' });
  }
});

// @route   GET /api/sales/summary
// @desc    Aggregated profit, revenue, and unit sales using Asia/Kolkata (IST) calendar dates
// @access  Private (Owner)
router.get('/summary', requireAuth, requireRole('owner'), (req, res) => {
  const { period, branch_id } = req.query;
  let shopId = req.user.shop_id;
  if (branch_id) {
    const branch = verifyOwnerBranch(parseInt(branch_id, 10), req.user);
    if (!branch) {
      return res.status(403).json({ error: 'Forbidden: Access to another owner\'s sales summary is denied.' });
    }
    shopId = branch.id;
  }

  try {
    if (period) {
      let query = '';
      if (period === 'day') {
        query = `
          SELECT
            COALESCE(SUM(s.quantity_sold * s.sale_price), 0) as revenue,
            COALESCE(SUM(s.quantity_sold * COALESCE(s.cost_price, p.cost_price)), 0) as cost,
            COALESCE(SUM(s.quantity_sold * (s.sale_price - COALESCE(s.cost_price, p.cost_price))), 0) as profit,
            COALESCE(SUM(s.quantity_sold), 0) as units_sold
          FROM sales s
          JOIN products p ON s.product_id = p.id
          WHERE p.shop_id = ? AND ${toISTDateSQL('s.sale_date')} = ${NOW_IST_DATE_SQL}
        `;
      } else if (period === 'week') {
        query = `
          SELECT
            COALESCE(SUM(s.quantity_sold * s.sale_price), 0) as revenue,
            COALESCE(SUM(s.quantity_sold * COALESCE(s.cost_price, p.cost_price)), 0) as cost,
            COALESCE(SUM(s.quantity_sold * (s.sale_price - COALESCE(s.cost_price, p.cost_price))), 0) as profit,
            COALESCE(SUM(s.quantity_sold), 0) as units_sold
          FROM sales s
          JOIN products p ON s.product_id = p.id
          WHERE p.shop_id = ? AND ${toISTDateSQL('s.sale_date')} >= date('now', '+5 hours', '+30 minutes', '-6 days')
        `;
      } else if (period === 'month') {
        query = `
          SELECT
            COALESCE(SUM(s.quantity_sold * s.sale_price), 0) as revenue,
            COALESCE(SUM(s.quantity_sold * COALESCE(s.cost_price, p.cost_price)), 0) as cost,
            COALESCE(SUM(s.quantity_sold * (s.sale_price - COALESCE(s.cost_price, p.cost_price))), 0) as profit,
            COALESCE(SUM(s.quantity_sold), 0) as units_sold
          FROM sales s
          JOIN products p ON s.product_id = p.id
          WHERE p.shop_id = ? AND ${toISTMonthSQL('s.sale_date')} = ${NOW_IST_MONTH_SQL}
        `;
      } else {
        return res.status(400).json({ error: 'Invalid period parameter. Use day, week, or month.' });
      }

      const stats = db.prepare(query).get(shopId);
      return res.json(stats);
    }

    const todayStats = db.prepare(`
      SELECT
        COALESCE(SUM(s.quantity_sold * s.sale_price), 0) as revenue,
        COALESCE(SUM(s.quantity_sold * COALESCE(s.cost_price, p.cost_price)), 0) as cost,
        COALESCE(SUM(COALESCE(s.total_profit, s.quantity_sold * (s.sale_price - COALESCE(s.cost_price, p.cost_price)))), 0) as profit,
        ROUND(COALESCE(SUM(CASE WHEN COALESCE(s.is_profit_estimated, 0) = 1 THEN COALESCE(s.estimated_profit, 0) ELSE 0 END), 0), 2) as estimated_profit,
        SUM(CASE WHEN s.sale_price <= COALESCE(s.cost_price, p.cost_price) AND COALESCE(s.cost_price, p.cost_price) > 0 THEN 1 ELSE 0 END) as zero_profit_count,
        COALESCE(SUM(s.quantity_sold), 0) as units_sold
      FROM sales s
      JOIN products p ON s.product_id = p.id
      WHERE p.shop_id = ? AND ${toISTDateSQL('s.sale_date')} = ${NOW_IST_DATE_SQL}
    `).get(shopId);

    const monthStats = db.prepare(`
      SELECT
        COALESCE(SUM(s.quantity_sold * s.sale_price), 0) as revenue,
        COALESCE(SUM(s.quantity_sold * COALESCE(s.cost_price, p.cost_price)), 0) as cost,
        COALESCE(SUM(COALESCE(s.total_profit, s.quantity_sold * (s.sale_price - COALESCE(s.cost_price, p.cost_price)))), 0) as profit,
        ROUND(COALESCE(SUM(CASE WHEN COALESCE(s.is_profit_estimated, 0) = 1 THEN COALESCE(s.estimated_profit, 0) ELSE 0 END), 0), 2) as estimated_profit,
        SUM(CASE WHEN s.sale_price <= COALESCE(s.cost_price, p.cost_price) AND COALESCE(s.cost_price, p.cost_price) > 0 THEN 1 ELSE 0 END) as zero_profit_count,
        COALESCE(SUM(s.quantity_sold), 0) as units_sold
      FROM sales s
      JOIN products p ON s.product_id = p.id
      WHERE p.shop_id = ? AND ${toISTMonthSQL('s.sale_date')} = ${NOW_IST_MONTH_SQL}
    `).get(shopId);

    const totalStats = db.prepare(`
      SELECT
        COALESCE(SUM(s.quantity_sold * s.sale_price), 0) as revenue,
        COALESCE(SUM(s.quantity_sold * COALESCE(s.cost_price, p.cost_price)), 0) as cost,
        COALESCE(SUM(COALESCE(s.total_profit, s.quantity_sold * (s.sale_price - COALESCE(s.cost_price, p.cost_price)))), 0) as profit,
        ROUND(COALESCE(SUM(CASE WHEN COALESCE(s.is_profit_estimated, 0) = 1 THEN COALESCE(s.estimated_profit, 0) ELSE 0 END), 0), 2) as estimated_profit,
        SUM(CASE WHEN COALESCE(s.is_profit_estimated, 0) = 1 THEN 1 ELSE 0 END) as estimated_sales_count,
        SUM(CASE WHEN s.sale_price <= COALESCE(s.cost_price, p.cost_price) AND COALESCE(s.cost_price, p.cost_price) > 0 THEN 1 ELSE 0 END) as zero_profit_count,
        COALESCE(SUM(s.quantity_sold), 0) as units_sold
      FROM sales s
      JOIN products p ON s.product_id = p.id
      WHERE p.shop_id = ?
    `).get(shopId);

    const ownerMarkup = req.user.target_profit_margin ?? 40;
    const rawInventory = db.prepare(`
      SELECT
        ROUND(COALESCE(SUM(quantity_in_stock * cost_price), 0), 2) as purchase_cost,
        ROUND(COALESCE(SUM(quantity_in_stock * selling_price), 0), 2) as selling_value,
        ROUND(COALESCE(SUM(quantity_in_stock * (selling_price - cost_price)), 0), 2) as actual_configured_profit,
        SUM(CASE WHEN selling_price <= cost_price AND quantity_in_stock > 0 THEN 1 ELSE 0 END) as at_cost_product_count
      FROM products
      WHERE shop_id = ?
    `).get(shopId);

    // Expected Profit (Stock) = Total Current Stock Cost × configured markup % / 100 (default 40%)
    const expectedProfit = Math.round(((rawInventory.purchase_cost * (ownerMarkup / 100)) + Number.EPSILON) * 100) / 100;
    const expectedSellingValue = Math.round(((rawInventory.purchase_cost + expectedProfit) + Number.EPSILON) * 100) / 100;

    const inventoryExpected = {
      purchase_cost: rawInventory.purchase_cost,
      selling_value: rawInventory.selling_value,
      markup_percent: ownerMarkup,
      expected_profit: expectedProfit,
      expected_selling_value: expectedSellingValue,
      actual_configured_profit: rawInventory.actual_configured_profit,
      at_cost_product_count: rawInventory.at_cost_product_count || 0
    };

    const rawChartData = db.prepare(`
      SELECT
        p.name as product_name,
        ${toISTMonthSQL('s.sale_date')} as month,
        SUM(s.quantity_sold) as units_sold
      FROM sales s
      JOIN products p ON s.product_id = p.id
      WHERE p.shop_id = ? AND ${toISTDateSQL('s.sale_date')} >= date('now', '+5 hours', '+30 minutes', '-6 months')
      GROUP BY p.name, month
      ORDER BY month ASC
    `).all(shopId);

    const monthMap = new Map();
    rawChartData.forEach(row => {
      if (!monthMap.has(row.month)) {
        monthMap.set(row.month, { month: row.month });
      }
      monthMap.get(row.month)[row.product_name] = row.units_sold;
    });

    return res.json({
      timezone: APP_TIMEZONE,
      today_ist: getTodayIST(),
      current_month_ist: getCurrentMonthIST(),
      today: todayStats,
      thisMonth: monthStats,
      total: totalStats,
      inventoryExpected,
      chartData: Array.from(monthMap.values())
    });
  } catch (error) {
    console.error('Error generating summary:', error);
    return res.status(500).json({ error: 'Internal server error while fetching sales summary.' });
  }
});

// @route   GET /api/sales/reports
// @desc    Comprehensive Daily, Monthly & Inventory reports in IST
// @access  Private (Owner only)
router.get('/reports', requireAuth, requireRole('owner'), (req, res) => {
  let shopId = req.user.shop_id;
  if (req.query.branch_id) {
    const branch = verifyOwnerBranch(parseInt(req.query.branch_id, 10), req.user);
    if (!branch) {
      return res.status(403).json({ error: 'Forbidden: Access to another owner\'s reports is denied.' });
    }
    shopId = branch.id;
  }

  try {
    // Daily report (last 14 IST calendar days) using historical cost snapshot
    const dailyReport = db.prepare(`
      SELECT
        ${toISTDateSQL('s.sale_date')} AS date,
        COUNT(*) AS transactions,
        COALESCE(SUM(s.quantity_sold), 0) AS units_sold,
        ROUND(COALESCE(SUM(s.quantity_sold * s.sale_price), 0), 2) AS revenue,
        ROUND(COALESCE(SUM(s.quantity_sold * COALESCE(s.cost_price, p.cost_price)), 0), 2) AS cost,
        ROUND(COALESCE(SUM(s.quantity_sold * (s.sale_price - COALESCE(s.cost_price, p.cost_price))), 0), 2) AS profit
      FROM sales s
      JOIN products p ON s.product_id = p.id
      WHERE p.shop_id = ? AND ${toISTDateSQL('s.sale_date')} >= date('now', '+5 hours', '+30 minutes', '-13 days')
      GROUP BY date
      ORDER BY date ASC
    `).all(shopId);

    // Monthly report (last 6 IST months) using historical cost snapshot
    const monthlyReport = db.prepare(`
      SELECT
        ${toISTMonthSQL('s.sale_date')} AS month,
        COUNT(*) AS transactions,
        COALESCE(SUM(s.quantity_sold), 0) AS units_sold,
        ROUND(COALESCE(SUM(s.quantity_sold * s.sale_price), 0), 2) AS revenue,
        ROUND(COALESCE(SUM(s.quantity_sold * COALESCE(s.cost_price, p.cost_price)), 0), 2) AS cost,
        ROUND(COALESCE(SUM(s.quantity_sold * (s.sale_price - COALESCE(s.cost_price, p.cost_price))), 0), 2) AS profit
      FROM sales s
      JOIN products p ON s.product_id = p.id
      WHERE p.shop_id = ? AND ${toISTDateSQL('s.sale_date')} >= date('now', '+5 hours', '+30 minutes', '-6 months')
      GROUP BY month
      ORDER BY month ASC
    `).all(shopId);

    // Overall Profit Summary (Daily, Monthly, All-Time Total Actual Profit + Expected Profit from Stock)
    const profitTotals = db.prepare(`
      SELECT
        ROUND(COALESCE(SUM(s.quantity_sold * COALESCE(s.cost_price, p.cost_price)), 0), 2) AS total_purchase_cost,
        ROUND(COALESCE(SUM(s.quantity_sold * s.sale_price), 0), 2) AS total_selling_revenue,
        ROUND(COALESCE(SUM(s.quantity_sold * (s.sale_price - COALESCE(s.cost_price, p.cost_price))), 0), 2) AS total_actual_profit,
        ROUND(COALESCE(SUM(CASE WHEN ${toISTDateSQL('s.sale_date')} = ${NOW_IST_DATE_SQL}
          THEN s.quantity_sold * (s.sale_price - COALESCE(s.cost_price, p.cost_price)) ELSE 0 END), 0), 2) AS daily_profit,
        ROUND(COALESCE(SUM(CASE WHEN ${toISTMonthSQL('s.sale_date')} = ${NOW_IST_MONTH_SQL}
          THEN s.quantity_sold * (s.sale_price - COALESCE(s.cost_price, p.cost_price)) ELSE 0 END), 0), 2) AS monthly_profit,
        COALESCE(SUM(s.quantity_sold), 0) AS total_units_sold
      FROM sales s
      JOIN products p ON s.product_id = p.id
      WHERE p.shop_id = ?
    `).get(shopId);

    // Top-selling products using historical cost snapshot
    const topProducts = db.prepare(`
      SELECT
        p.id,
        p.name,
        p.category,
        COALESCE(SUM(s.quantity_sold), 0) AS units_sold,
        ROUND(COALESCE(SUM(s.quantity_sold * COALESCE(s.cost_price, p.cost_price)), 0), 2) AS cost,
        ROUND(COALESCE(SUM(s.quantity_sold * s.sale_price), 0), 2) AS revenue,
        ROUND(COALESCE(SUM(s.quantity_sold * (s.sale_price - COALESCE(s.cost_price, p.cost_price))), 0), 2) AS profit
      FROM sales s
      JOIN products p ON s.product_id = p.id
      WHERE p.shop_id = ?
      GROUP BY p.id
      ORDER BY revenue DESC
      LIMIT 10
    `).all(shopId);

    // Inventory report & expected profit valuation (Cost × configured markup %, default 40%)
    const ownerMarkup = req.user.target_profit_margin ?? 40;
    const rawInvSummary = db.prepare(`
      SELECT
        COUNT(*) AS total_products,
        COALESCE(SUM(quantity_in_stock), 0) AS total_units,
        ROUND(COALESCE(SUM(quantity_in_stock * cost_price), 0), 2) AS inventory_cost_value,
        ROUND(COALESCE(SUM(quantity_in_stock * selling_price), 0), 2) AS inventory_retail_value,
        ROUND(COALESCE(SUM(quantity_in_stock * (selling_price - cost_price)), 0), 2) AS configured_expected_profit,
        SUM(CASE WHEN quantity_in_stock <= low_stock_threshold THEN 1 ELSE 0 END) AS low_stock_count,
        SUM(CASE WHEN quantity_in_stock = 0 THEN 1 ELSE 0 END) AS out_of_stock_count
      FROM products
      WHERE shop_id = ?
    `).get(shopId);
    const invExpectedProfit = Math.round(((rawInvSummary.inventory_cost_value * (ownerMarkup / 100)) + Number.EPSILON) * 100) / 100;
    const inventorySummary = {
      ...rawInvSummary,
      markup_percent: ownerMarkup,
      expected_profit: invExpectedProfit,
      expected_selling_value: Math.round(((rawInvSummary.inventory_cost_value + invExpectedProfit) + Number.EPSILON) * 100) / 100
    };

    const inventoryItems = db.prepare(`
      SELECT
        p.id, p.name, p.category, p.quantity_in_stock, p.low_stock_threshold,
        COALESCE(p.unit, 'units') AS unit,
        p.cost_price, p.selling_price,
        ROUND(p.quantity_in_stock * p.cost_price, 2) AS stock_value,
        ROUND(p.quantity_in_stock * (p.selling_price - p.cost_price), 2) AS expected_profit,
        m.name AS merchant_name, m.phone AS merchant_phone
      FROM products p
      LEFT JOIN merchants m ON p.merchant_id = m.id
      WHERE p.shop_id = ?
      ORDER BY (p.quantity_in_stock - p.low_stock_threshold) ASC, p.name ASC
    `).all(shopId);

    return res.json({
      timezone: APP_TIMEZONE,
      today_ist: getTodayIST(),
      current_month_ist: getCurrentMonthIST(),
      profitTotals,
      dailyReport,
      monthlyReport,
      topProducts,
      inventorySummary,
      inventoryItems
    });
  } catch (error) {
    console.error('Error generating reports:', error);
    return res.status(500).json({ error: 'Internal server error generating reports.' });
  }
});

// @route   POST /api/sales/recalculate-estimated-profit
// @desc    Explicit owner-approved action to calculate ESTIMATED profit (using markup %, default 40%)
//          for historical sales that were genuinely recorded at cost (sale_price <= cost_price).
//          NEVER modifies actual recorded sale_price, cost_price, profit_per_unit, or total_profit!
// @access  Private (Owner only)
router.post('/recalculate-estimated-profit', requireAuth, requireRole('owner'), (req, res) => {
  const targetBranchId = req.body.branch_id ? parseInt(req.body.branch_id, 10) : req.user.shop_id;
  const branch = verifyOwnerBranch(targetBranchId, req.user);
  if (!branch) {
    return res.status(403).json({ error: 'Forbidden: You do not own this branch.' });
  }

  const markup = req.body.markup_percent !== undefined && req.body.markup_percent !== ''
    ? Number(req.body.markup_percent)
    : (req.user.target_profit_margin ?? 40);

  if (!Number.isFinite(markup) || markup < 0 || markup > 500) {
    return res.status(400).json({ error: 'Markup percent must be between 0% and 500%.' });
  }

  db.exec('BEGIN TRANSACTION;');
  try {
    const rows = db.prepare(`
      SELECT s.id, s.quantity_sold, s.sale_price, COALESCE(s.cost_price, p.cost_price) AS unit_cost
      FROM sales s
      JOIN products p ON s.product_id = p.id
      WHERE p.shop_id = ?
        AND s.sale_price <= COALESCE(s.cost_price, p.cost_price)
        AND COALESCE(s.cost_price, p.cost_price) > 0
    `).all(branch.id);

    const upd = db.prepare(`
      UPDATE sales
      SET estimated_profit = ?, is_profit_estimated = 1
      WHERE id = ?
    `);

    let totalEstimated = 0;
    for (const r of rows) {
      const est = Math.round(((r.quantity_sold * r.unit_cost * (markup / 100)) + Number.EPSILON) * 100) / 100;
      upd.run(est, r.id);
      totalEstimated = Math.round(((totalEstimated + est) + Number.EPSILON) * 100) / 100;
    }

    db.exec('COMMIT;');
    return res.json({
      message: `Calculated estimated profit (${markup}% markup) for ${rows.length} zero-profit past sale(s): ₹${totalEstimated.toFixed(2)}. Actual recorded selling prices were NOT changed.`,
      recalculated_count: rows.length,
      markup_percent: markup,
      total_estimated_profit: totalEstimated
    });
  } catch (error) {
    db.exec('ROLLBACK;');
    console.error('Error recalculating estimated profit:', error);
    return res.status(500).json({ error: 'Internal server error recalculating estimated profit.' });
  }
});

// @route   DELETE /api/sales/recalculate-estimated-profit
// @desc    Clear estimated profit flags for a branch (revert view to recorded actual profit only)
// @access  Private (Owner only)
router.delete('/recalculate-estimated-profit', requireAuth, requireRole('owner'), (req, res) => {
  const targetBranchId = req.query.branch_id ? parseInt(req.query.branch_id, 10) : req.user.shop_id;
  const branch = verifyOwnerBranch(targetBranchId, req.user);
  if (!branch) {
    return res.status(403).json({ error: 'Forbidden: You do not own this branch.' });
  }

  try {
    db.prepare(`
      UPDATE sales
      SET estimated_profit = NULL, is_profit_estimated = 0
      WHERE product_id IN (SELECT id FROM products WHERE shop_id = ?)
    `).run(branch.id);
    return res.json({ message: 'Cleared estimated profit values. Showing actual recorded profit only.' });
  } catch (error) {
    console.error('Error clearing estimated profit:', error);
    return res.status(500).json({ error: 'Internal server error clearing estimated profit.' });
  }
});

export default router;
