import { DatabaseSync } from 'node:sqlite';
import path from 'path';
import { fileURLToPath } from 'url';
import { runMigrations } from './migrate.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_PATH = path.join(__dirname, 'retail.db');

const db = new DatabaseSync(DB_PATH);

// Enable foreign key support in SQLite
db.exec('PRAGMA foreign_keys = ON;');

// Run safe, idempotent schema migrations preserving all existing data
runMigrations(db);

console.log('Connected to the SQLite database at:', DB_PATH);

export default db;
