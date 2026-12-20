import 'dotenv/config';

// Enforce Indian Standard Time (Asia/Kolkata) across the Node.js runtime
process.env.TZ = 'Asia/Kolkata';

import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// Import routes (after dotenv/config has loaded environment variables)
import authRoutes from './routes/auth.js';
import productRoutes from './routes/products.js';
import salesRoutes from './routes/sales.js';
import notificationRoutes from './routes/notifications.js';
import shopRoutes from './routes/shop.js';
import branchRoutes from './routes/branches.js';
import merchantRoutes from './routes/merchants.js';
import billRoutes from './routes/bills.js';
import orderRoutes from './routes/orders.js';
import ttsRoutes from './routes/tts.js';
import { APP_TIMEZONE, formatISTDateTime, getTodayIST } from './utils/timezone.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;

// Trust first proxy in production deployments (Render, Railway, Nginx, Cloudflare, etc.)
app.set('trust proxy', 1);

// Support comma-separated allowed origins for public multi-domain deployments
const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map(o => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

// Configure CORS to allow cookie transfer from frontend
app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    const normalized = origin.replace(/\/$/, '');
    if (
      allowedOrigins.includes(normalized) ||
      (process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized))
    ) {
      return callback(null, true);
    }
    return callback(new Error('Blocked by CORS policy'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-branch-id']
}));

// Parsers
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

// Route registrations
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/shop', shopRoutes);
app.use('/api/branches', branchRoutes);
app.use('/api/merchants', merchantRoutes);
app.use('/api/bills', billRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/tts', ttsRoutes);

// Simple healthcheck with IST time metadata
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timezone: APP_TIMEZONE,
    todayIST: getTodayIST(),
    timestamp: new Date().toISOString(),
    formattedIST: formatISTDateTime(new Date())
  });
});

// Serve built React frontend in production (single-service public deployment)
const clientDistPath = path.resolve(__dirname, '..', 'client', 'dist');
if (process.env.NODE_ENV === 'production' && fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path === '/health') return next();
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

// Error handling middleware (handles multer size/type errors cleanly too)
app.use((err, req, res, next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'File is too large. Maximum allowed size is 10 MB.' });
  }
  if (err && err.message && err.message.startsWith('Unsupported file type')) {
    return res.status(400).json({ error: err.message });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON payload in request body.' });
  }
  console.error('Unhandled Error:', err);
  res.status(500).json({ error: 'An unexpected internal server error occurred.' });
});

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT} (Timezone: ${APP_TIMEZONE})`);
});
