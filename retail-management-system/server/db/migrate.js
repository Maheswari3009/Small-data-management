/**
 * Safe, idempotent database migration script.
 * Preserves ALL existing tables, shops, branches, users, products, sales, and notifications.
 */
export const runMigrations = (db) => {
  const hasColumn = (table, column) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all();
    return cols.some((c) => c.name === column);
  };

  const addColumnIfMissing = (table, column, definition) => {
    if (!hasColumn(table, column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
      console.log(`[Migration] Added column ${table}.${column}`);
    }
  };

  // 1. Create new tables if they don't exist
  db.exec(`
    CREATE TABLE IF NOT EXISTS email_otps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT 'owner_registration',
      expires_at TEXT NOT NULL,
      attempts INTEGER DEFAULT 0,
      verified_at TEXT,
      verification_token_hash TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS merchants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE NOT NULL,
      shop_id INTEGER REFERENCES shop_details(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      business_name TEXT DEFAULT '',
      phone TEXT NOT NULL,
      email TEXT DEFAULT '',
      address TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS merchant_products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchant_id INTEGER REFERENCES merchants(id) ON DELETE CASCADE NOT NULL,
      product_id INTEGER REFERENCES products(id) ON DELETE CASCADE NOT NULL,
      UNIQUE(merchant_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS purchase_bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE NOT NULL,
      shop_id INTEGER REFERENCES shop_details(id) ON DELETE CASCADE NOT NULL,
      merchant_id INTEGER REFERENCES merchants(id) ON DELETE SET NULL,
      merchant_name TEXT DEFAULT '',
      merchant_contact TEXT DEFAULT '',
      invoice_number TEXT DEFAULT '',
      invoice_date TEXT DEFAULT '',
      file_name TEXT NOT NULL,
      file_type TEXT NOT NULL,
      file_hash TEXT NOT NULL,
      raw_text TEXT DEFAULT '',
      total_amount REAL DEFAULT 0,
      status TEXT CHECK (status IN ('preview', 'confirmed', 'cancelled')) DEFAULT 'preview',
      confirmed_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS purchase_bill_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bill_id INTEGER REFERENCES purchase_bills(id) ON DELETE CASCADE NOT NULL,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      product_name TEXT NOT NULL,
      category TEXT DEFAULT 'General',
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      total_price REAL NOT NULL,
      action TEXT CHECK (action IN ('update', 'add')) DEFAULT 'add'
    );

    CREATE TABLE IF NOT EXISTS merchant_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE NOT NULL,
      shop_id INTEGER REFERENCES shop_details(id) ON DELETE CASCADE NOT NULL,
      merchant_id INTEGER REFERENCES merchants(id) ON DELETE SET NULL,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      notification_id INTEGER REFERENCES notifications(id) ON DELETE SET NULL,
      product_name TEXT NOT NULL,
      merchant_name TEXT DEFAULT '',
      merchant_phone TEXT DEFAULT '',
      quantity INTEGER NOT NULL,
      unit TEXT DEFAULT 'units',
      language TEXT CHECK (language IN ('en', 'te', 'hi')) DEFAULT 'en',
      message_text TEXT NOT NULL,
      status TEXT CHECK (status IN ('pending_approval', 'approved', 'sent', 'whatsapp_opened', 'failed')) DEFAULT 'pending_approval',
      delivery_channel TEXT DEFAULT 'none',
      delivery_error TEXT DEFAULT '',
      approved_at DATETIME,
      sent_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // 2. Safely add new columns to existing tables (non-constant defaults avoided for SQLite ALTER TABLE compatibility)
  addColumnIfMissing('users', 'contact', `TEXT DEFAULT ''`);
  addColumnIfMissing('users', 'email_verified', `INTEGER DEFAULT 0`);
  addColumnIfMissing('users', 'voice_enabled', `INTEGER DEFAULT 1`);
  addColumnIfMissing('users', 'voice_language', `TEXT DEFAULT 'en'`);
  addColumnIfMissing('users', 'target_profit_margin', `REAL DEFAULT 40`);
  addColumnIfMissing('users', 'created_at', `DATETIME`);

  addColumnIfMissing('sales', 'cost_price', `REAL`);
  addColumnIfMissing('sales', 'profit_per_unit', `REAL`);
  addColumnIfMissing('sales', 'total_profit', `REAL`);
  addColumnIfMissing('sales', 'estimated_profit', `REAL`);
  addColumnIfMissing('sales', 'is_profit_estimated', `INTEGER DEFAULT 0`);

  addColumnIfMissing('purchase_bill_items', 'profit_margin', `REAL DEFAULT 40`);
  addColumnIfMissing('purchase_bill_items', 'suggested_selling_price', `REAL DEFAULT 0`);
  addColumnIfMissing('purchase_bill_items', 'selling_price', `REAL DEFAULT 0`);
  addColumnIfMissing('purchase_bill_items', 'expected_profit_per_unit', `REAL DEFAULT 0`);
  addColumnIfMissing('purchase_bill_items', 'total_expected_profit', `REAL DEFAULT 0`);
  addColumnIfMissing('purchase_bill_items', 'overwrite_selling_price', `INTEGER DEFAULT 0`);

  addColumnIfMissing('products', 'merchant_id', `INTEGER REFERENCES merchants(id) ON DELETE SET NULL`);
  addColumnIfMissing('products', 'unit', `TEXT DEFAULT 'units'`);
  addColumnIfMissing('products', 'reorder_quantity', `INTEGER DEFAULT 0`);
  addColumnIfMissing('products', 'sku', `TEXT DEFAULT ''`);
  addColumnIfMissing('products', 'updated_at', `DATETIME`);

  addColumnIfMissing('notifications', 'type', `TEXT DEFAULT 'low_stock'`);
  addColumnIfMissing('notifications', 'merchant_id', `INTEGER REFERENCES merchants(id) ON DELETE SET NULL`);
  addColumnIfMissing('notifications', 'suggested_qty', `INTEGER DEFAULT 0`);
  addColumnIfMissing('notifications', 'shop_id', `INTEGER REFERENCES shop_details(id) ON DELETE CASCADE`);

  // 3. Backfill notifications.shop_id and historical sales.cost_price (one-time safe backfill)
  db.exec(`
    UPDATE notifications
    SET shop_id = (SELECT p.shop_id FROM products p WHERE p.id = notifications.product_id)
    WHERE shop_id IS NULL AND product_id IS NOT NULL;

    UPDATE sales
    SET cost_price = (SELECT p.cost_price FROM products p WHERE p.id = sales.product_id)
    WHERE cost_price IS NULL AND product_id IS NOT NULL;

    UPDATE sales
    SET profit_per_unit = ROUND(sale_price - cost_price, 2),
        total_profit = ROUND((sale_price - cost_price) * quantity_sold, 2)
    WHERE (profit_per_unit IS NULL OR total_profit IS NULL) AND cost_price IS NOT NULL;

    UPDATE users
    SET target_profit_margin = 40
    WHERE target_profit_margin IS NULL OR target_profit_margin = 45;
  `);

  // 4. Create helpful indexes for performance & isolation queries
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_email_otps_email ON email_otps(email);
    CREATE INDEX IF NOT EXISTS idx_merchants_owner ON merchants(owner_id);
    CREATE INDEX IF NOT EXISTS idx_products_shop ON products(shop_id);
    CREATE INDEX IF NOT EXISTS idx_products_merchant ON products(merchant_id);
    CREATE INDEX IF NOT EXISTS idx_sales_product_date ON sales(product_id, sale_date);
    CREATE INDEX IF NOT EXISTS idx_sales_user ON sales(sold_by_user_id);
    CREATE INDEX IF NOT EXISTS idx_bills_owner_hash ON purchase_bills(owner_id, file_hash);
    CREATE INDEX IF NOT EXISTS idx_orders_owner ON merchant_orders(owner_id);
  `);

  console.log('[Migration] Database schema is up to date.');
};
