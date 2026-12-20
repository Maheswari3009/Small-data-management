-- Enable foreign key support
PRAGMA foreign_keys = ON;

-- Shop Details Table (Multi-owner, Multi-branch)
CREATE TABLE IF NOT EXISTS shop_details (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    shop_name TEXT NOT NULL,
    branch_name TEXT NOT NULL DEFAULT 'Main Branch',
    address TEXT NOT NULL DEFAULT '',
    contact TEXT NOT NULL DEFAULT '',
    tax_id TEXT NOT NULL DEFAULT '',
    hours TEXT NOT NULL DEFAULT ''
);

-- Users Table
-- Owners login with unique email (Gmail). Workers login with unique username.
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE CHECK (
        (role = 'owner' AND email IS NOT NULL AND username IS NULL) OR 
        (role = 'worker' AND email IS NULL AND username IS NOT NULL)
    ),
    username TEXT UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT CHECK (role IN ('owner', 'worker')) NOT NULL,
    shop_id INTEGER REFERENCES shop_details(id) ON DELETE CASCADE NOT NULL,
    contact TEXT DEFAULT '',
    email_verified INTEGER DEFAULT 0,
    voice_enabled INTEGER DEFAULT 1,
    voice_language TEXT CHECK (voice_language IN ('en', 'te', 'hi')) DEFAULT 'en',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Email OTPs Table (securely hashed OTPs with expiry & attempt limits)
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

-- Merchants / Suppliers Table (isolated per owner)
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

-- Products Table (isolated per shop/branch)
CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    cost_price REAL NOT NULL,
    selling_price REAL NOT NULL,
    quantity_in_stock INTEGER NOT NULL,
    low_stock_threshold INTEGER DEFAULT 5,
    shop_id INTEGER REFERENCES shop_details(id) ON DELETE CASCADE NOT NULL,
    merchant_id INTEGER REFERENCES merchants(id) ON DELETE SET NULL,
    unit TEXT DEFAULT 'units',
    reorder_quantity INTEGER DEFAULT 0,
    sku TEXT DEFAULT '',
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Merchant <-> Products association (many-to-many)
CREATE TABLE IF NOT EXISTS merchant_products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    merchant_id INTEGER REFERENCES merchants(id) ON DELETE CASCADE NOT NULL,
    product_id INTEGER REFERENCES products(id) ON DELETE CASCADE NOT NULL,
    UNIQUE(merchant_id, product_id)
);

-- Sales Table
CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER REFERENCES products(id) ON DELETE CASCADE,
    quantity_sold INTEGER NOT NULL,
    sale_price REAL NOT NULL,
    sold_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    sale_date DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Notifications Table
CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER REFERENCES products(id) ON DELETE CASCADE,
    message TEXT NOT NULL,
    is_read BOOLEAN DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    type TEXT DEFAULT 'low_stock',
    merchant_id INTEGER REFERENCES merchants(id) ON DELETE SET NULL,
    suggested_qty INTEGER DEFAULT 0,
    shop_id INTEGER REFERENCES shop_details(id) ON DELETE CASCADE
);

-- Purchase Bills Table (Invoice upload & duplicate prevention)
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

-- Purchase Bill Line Items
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

-- Merchant Reorder Orders (Strict owner approval workflow)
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
