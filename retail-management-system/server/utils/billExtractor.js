import { PDFParse } from 'pdf-parse';
import { createWorker } from 'tesseract.js';

/**
 * Extract raw text from a PDF buffer using pdf-parse v2.
 */
export const extractTextFromPDF = async (buffer) => {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return (result?.text || '').trim();
  } finally {
    try {
      await parser.destroy();
    } catch {
      // ignore cleanup errors
    }
  }
};

/**
 * Extract raw text from an image buffer (JPG, JPEG, PNG) using Tesseract OCR.
 */
export const extractTextFromImage = async (buffer) => {
  const worker = await createWorker('eng');
  try {
    const { data } = await worker.recognize(buffer);
    return (data?.text || '').trim();
  } finally {
    await worker.terminate();
  }
};

const cleanNumber = (str) => {
  if (str === undefined || str === null) return NaN;
  const cleaned = String(str).replace(/[₹$,\s]/g, '').replace(/[^\d.-]/g, '');
  return parseFloat(cleaned);
};

const normalizeDate = (raw) => {
  if (!raw) return '';
  const m1 = raw.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m1) {
    const [, y, m, d] = m1;
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  const m2 = raw.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (m2) {
    let [, d, m, y] = m2;
    if (y.length === 2) y = `20${y}`;
    const dd = parseInt(d, 10);
    const mm = parseInt(m, 10);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      return `${y}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
  }
  return raw.trim();
};

const SKIP_LINE_RE = /^(sub\s*total|subtotal|grand\s*total|total|net\s*amount|amount\s*payable|balance|cgst|sgst|igst|tax|vat|gst|discount|round\s*off|invoice|bill|receipt|date|time|phone|mob|mobile|tel|email|address|gstin|pan|thank|terms|conditions|signature|authorized|sl\.?\s*no|s\.?\s*no|sr\.?\s*no|item\s+qty|description\s+qty|particulars|product\s+name|name\s+quantity)/i;

const cleanProductName = (raw) => {
  return raw
    .replace(/^\d+[\.)\-\s]+/, '') // strip serial number prefix like "1. " or "01 "
    .replace(/\b(hsn|sac)[:\s]*\d+\b/gi, '')
    .replace(/[|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Match extracted item name against existing products (case-insensitive exact or containment).
 */
export const matchExistingProduct = (extractedName, existingProducts = []) => {
  const norm = extractedName.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!norm) return null;

  // 1. Exact normalized match
  const exact = existingProducts.find((p) => {
    const pn = p.name.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    return pn === norm;
  });
  if (exact) return exact;

  // 2. Containment match (minimum 4 chars to avoid false positives)
  const contained = existingProducts.find((p) => {
    const pn = p.name.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    return (pn.length >= 4 && norm.includes(pn)) || (norm.length >= 4 && pn.includes(norm));
  });
  if (contained) return contained;

  // 3. Token overlap >= 70%
  const tokens = norm.split(' ').filter(t => t.length >= 3);
  if (tokens.length === 0) return null;

  let best = null;
  let bestScore = 0;
  for (const p of existingProducts) {
    const pTokens = p.name.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(t => t.length >= 3);
    if (pTokens.length === 0) continue;
    const overlap = tokens.filter(t => pTokens.includes(t)).length;
    const score = overlap / Math.max(tokens.length, pTokens.length);
    if (score >= 0.65 && score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best;
};

/**
 * Parse extracted invoice text into structured bill header + line items.
 */
export const parseInvoiceText = (rawText, existingProducts = [], existingMerchants = []) => {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map(l => l.replace(/\t+/g, '  ').trim())
    .filter(Boolean);

  let invoice_number = '';
  let invoice_date = '';
  let merchant_name = '';
  let merchant_contact = '';
  let total_amount = 0;
  const items = [];

  // Extract metadata
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Invoice number
    if (!invoice_number) {
      const invMatch = line.match(/(?:invoice|inv|bill|receipt)\s*(?:no\.?|number|#|:)\s*[:#-]?\s*([A-Z0-9\/\-]{2,30})/i);
      if (invMatch) invoice_number = invMatch[1].trim();
    }

    // Invoice date
    if (!invoice_date) {
      const dateMatch = line.match(/(?:date|dated|inv\s*date|bill\s*date)\s*[:\-]?\s*(\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4})/i)
        || line.match(/\b(\d{1,2}[-/]\d{1,2}[-/]\d{2,4})\b/)
        || line.match(/\b(\d{4}[-/]\d{1,2}[-/]\d{1,2})\b/);
      if (dateMatch) {
        invoice_date = normalizeDate(dateMatch[1]);
      }
    }

    // Merchant phone number
    if (!merchant_contact) {
      const phoneMatch = line.match(/(?:ph|phone|mob|mobile|tel|contact|whatsapp)\s*[:.\-]?\s*(\+?[\d\s\-()]{10,16})/i)
        || line.match(/\b((?:\+91[\s\-]?)?[6-9]\d{9})\b/);
      if (phoneMatch) {
        merchant_contact = phoneMatch[1].replace(/\s+/g, ' ').trim();
      }
    }

    // Merchant name explicit label
    if (!merchant_name) {
      const merchMatch = line.match(/(?:supplier|merchant|vendor|seller|from|sold\s*by|m\/s\.?)\s*[:\-]?\s*(.{2,60})/i);
      if (merchMatch) {
        merchant_name = merchMatch[1].trim();
      }
    }

    // Grand total
    const grandMatch = line.match(/(?:grand\s*total|net\s*amount|total\s*amount|amount\s*payable|bill\s*total|total)\s*[:\-=]?\s*[₹Rs.\s]*([\d,]+(?:\.\d{1,2})?)/i);
    if (grandMatch && !/sub\s*total/i.test(line)) {
      const val = cleanNumber(grandMatch[1]);
      if (Number.isFinite(val) && val > total_amount) {
        total_amount = val;
      }
    }
  }

  // Heuristic fallback for merchant name: first clean header line in top 4 lines
  if (!merchant_name && lines.length > 0) {
    for (const candidate of lines.slice(0, 4)) {
      if (
        candidate.length >= 3 &&
        candidate.length <= 60 &&
        !/^(tax\s*invoice|invoice|cash\s*memo|bill|receipt|gstin|date|page\s+\d)/i.test(candidate) &&
        !/^\d+$/.test(candidate)
      ) {
        merchant_name = candidate;
        break;
      }
    }
  }

  // Match merchant against existing merchants
  let matchedMerchant = null;
  if (existingMerchants.length > 0) {
    const cleanPhoneDigits = merchant_contact.replace(/\D/g, '').slice(-10);
    const normMerch = merchant_name.toLowerCase().trim();
    matchedMerchant = existingMerchants.find((m) => {
      const mPhone = (m.phone || '').replace(/\D/g, '').slice(-10);
      if (cleanPhoneDigits && mPhone && cleanPhoneDigits === mPhone) return true;
      const mn = (m.name || '').toLowerCase().trim();
      const mb = (m.business_name || '').toLowerCase().trim();
      return (normMerch && mn && (normMerch.includes(mn) || mn.includes(normMerch)))
        || (normMerch && mb && (normMerch.includes(mb) || mb.includes(normMerch)));
    }) || null;
  }

  // Parse product line items
  for (const line of lines) {
    if (SKIP_LINE_RE.test(line)) continue;

    // Pattern A: "Product Name   10   50.00   500.00" (Name, Qty, UnitPrice, Total)
    const patternA = line.match(
      /^(.+?)\s{1,}(\d+(?:\.\d+)?)\s*(?:pcs|pc|bags?|kg|kgs|g|gm|ltr|l|litres?|box|boxes|pkts?|packs?|units?|bottles?|btl|doz)?\s+[xX×*@]?\s*[₹Rs.\s]*([\d,]+(?:\.\d{1,2})?)\s+[₹Rs.\s]*([\d,]+(?:\.\d{1,2})?)\s*$/i
    );
    if (patternA) {
      const name = cleanProductName(patternA[1]);
      const qty = Math.round(cleanNumber(patternA[2]));
      const unitPrice = cleanNumber(patternA[3]);
      const total = cleanNumber(patternA[4]);
      if (name.length >= 2 && qty > 0 && qty < 100000 && Number.isFinite(unitPrice) && unitPrice >= 0) {
        const calcTotal = Number.isFinite(total) && total > 0 ? total : Number((qty * unitPrice).toFixed(2));
        items.push({
          product_name: name,
          quantity: qty,
          unit_price: Number(unitPrice.toFixed(2)),
          total_price: Number(calcTotal.toFixed(2))
        });
        continue;
      }
    }

    // Pattern B: "Product Name x 5 @ 120" or "Product Name - 5 - 120"
    const patternB = line.match(
      /^(.+?)\s+(?:qty[:\s]*)?(\d+)\s*(?:x|X|×|@|pcs|bags?|kg|units?|pkts?)?\s*[-–|:@]\s*[₹Rs.\s]*([\d,]+(?:\.\d{1,2})?)\s*(?:[-–|=]\s*[₹Rs.\s]*([\d,]+(?:\.\d{1,2})?))?$/i
    );
    if (patternB) {
      const name = cleanProductName(patternB[1]);
      const qty = Math.round(cleanNumber(patternB[2]));
      const unitPrice = cleanNumber(patternB[3]);
      const maybeTotal = patternB[4] ? cleanNumber(patternB[4]) : NaN;
      if (name.length >= 2 && qty > 0 && qty < 100000 && Number.isFinite(unitPrice) && unitPrice >= 0) {
        const total = Number.isFinite(maybeTotal) && maybeTotal > 0 ? maybeTotal : Number((qty * unitPrice).toFixed(2));
        items.push({
          product_name: name,
          quantity: qty,
          unit_price: Number(unitPrice.toFixed(2)),
          total_price: Number(total.toFixed(2))
        });
        continue;
      }
    }

    // Pattern C: "1. Rice Bag  10  500" (Name, Qty, Amount — either unit price or total)
    const patternC = line.match(
      /^(.+?)\s+(\d+)\s+[₹Rs.\s]*([\d,]+(?:\.\d{1,2})?)\s*$/i
    );
    if (patternC) {
      const name = cleanProductName(patternC[1]);
      // Skip metadata lines like "Pin 500001" or "Date 12 2026"
      if (/\b(gst|pin|zip|code|road|street|sector|plot|flat|door|phone|tel|mob|page|hsn|sac)\b/i.test(name)) {
        continue;
      }
      const qty = Math.round(cleanNumber(patternC[2]));
      const price = cleanNumber(patternC[3]);
      if (name.length >= 2 && /[a-zA-Z]/.test(name) && qty > 0 && qty < 10000 && Number.isFinite(price) && price > 0) {
        items.push({
          product_name: name,
          quantity: qty,
          unit_price: Number(price.toFixed(2)),
          total_price: Number((qty * price).toFixed(2))
        });
      }
    }
  }

  // Enrich items with existing product matches
  const enrichedItems = items.map((item) => {
    const matched = matchExistingProduct(item.product_name, existingProducts);
    return {
      ...item,
      product_id: matched ? matched.id : null,
      matched_product_name: matched ? matched.name : null,
      current_stock: matched ? matched.quantity_in_stock : null,
      category: matched ? matched.category : 'General',
      action: matched ? 'update' : 'add'
    };
  });

  if (total_amount <= 0 && enrichedItems.length > 0) {
    total_amount = Number(enrichedItems.reduce((sum, it) => sum + (it.total_price || 0), 0).toFixed(2));
  }

  return {
    invoice_number,
    invoice_date,
    merchant_name,
    merchant_contact,
    merchant_id: matchedMerchant ? matchedMerchant.id : null,
    total_amount,
    items: enrichedItems
  };
};
