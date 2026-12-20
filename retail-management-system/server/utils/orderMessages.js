export const isWhatsAppCloudConfigured = () => {
  return Boolean(process.env.WHATSAPP_API_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
};

/**
 * Normalize Indian or international phone numbers for WhatsApp wa.me links.
 * 10-digit numbers default to India (+91).
 */
export const normalizePhoneForWhatsApp = (phone) => {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
};

export const buildWhatsAppUrl = (phone, message) => {
  const cleanPhone = normalizePhoneForWhatsApp(phone);
  const encoded = encodeURIComponent(message || '');
  if (!cleanPhone) {
    return `https://wa.me/?text=${encoded}`;
  }
  return `https://wa.me/${cleanPhone}?text=${encoded}`;
};

export const buildOrderMessage = ({
  language = 'en',
  merchantName = '',
  shopName = '',
  branchName = '',
  ownerName = '',
  ownerContact = '',
  productName = '',
  currentStock = 0,
  quantity = 1,
  unit = 'units'
}) => {
  const storeLabel = branchName && branchName !== shopName
    ? `${shopName} (${branchName})`
    : (shopName || branchName || '');
  const contactLineEn = ownerContact ? `\nContact: ${ownerContact}` : '';
  const contactLineTe = ownerContact ? `\nఫోన్ నంబర్: ${ownerContact}` : '';
  const contactLineHi = ownerContact ? `\nसंपर्क नंबर: ${ownerContact}` : '';

  if (language === 'te') {
    return [
      `నమస్కారం ${merchantName || 'గారు'},`,
      '',
      `మా దుకాణం${storeLabel ? ` (${storeLabel})` : ''} లో "${productName}" స్టాక్ తక్కువగా ఉంది (ప్రస్తుత స్టాక్: ${currentStock} ${unit}).`,
      `దయచేసి ఈ క్రింది ఆర్డర్‌ను పంపగలరు:`,
      `• వస్తువు: ${productName}`,
      `• కావలసిన పరిమాణం: ${quantity} ${unit}`,
      '',
      `దయచేసి ధర మరియు డెలివరీ సమయాన్ని నిర్ధారించండి.`,
      `ధన్యవాదాలు,`,
      `${ownerName || storeLabel}${contactLineTe}`
    ].join('\n').trim();
  }

  if (language === 'hi') {
    return [
      `नमस्ते ${merchantName || 'जी'},`,
      '',
      `हमारी दुकान${storeLabel ? ` (${storeLabel})` : ''} में "${productName}" का स्टॉक कम हो गया है (वर्तमान स्टॉक: ${currentStock} ${unit})।`,
      `कृपया नीचे दिया गया ऑर्डर भेजने की कृपा करें:`,
      `• उत्पाद: ${productName}`,
      `• आवश्यक मात्रा: ${quantity} ${unit}`,
      '',
      `कृपया कीमत और डिलीवरी के समय की पुष्टि करें।`,
      `धन्यवाद,`,
      `${ownerName || storeLabel}${contactLineHi}`
    ].join('\n').trim();
  }

  // Default: English
  return [
    `Hello ${merchantName || 'Sir/Madam'},`,
    '',
    `Stock for "${productName}" is running low at ${storeLabel || 'our shop'} (Current stock: ${currentStock} ${unit}).`,
    `Please supply the following purchase order:`,
    `• Product: ${productName}`,
    `• Order Quantity: ${quantity} ${unit}`,
    '',
    `Please confirm availability, pricing, and delivery time.`,
    `Thank you,`,
    `${ownerName || storeLabel}${contactLineEn}`
  ].join('\n').trim();
};

/**
 * Attempt real WhatsApp Cloud API delivery if env credentials are configured.
 * Throws or returns { sent: false, error } on failure — never falsely reports sent.
 */
export const sendViaWhatsAppCloudAPI = async (phone, message) => {
  if (!isWhatsAppCloudConfigured()) {
    return {
      sent: false,
      configured: false,
      error: 'WhatsApp Cloud API credentials are not configured in server/.env.'
    };
  }

  const normalizedPhone = normalizePhoneForWhatsApp(phone);
  if (!normalizedPhone) {
    return {
      sent: false,
      configured: true,
      error: 'Merchant phone number is missing or invalid.'
    };
  }

  const baseUrl = (process.env.WHATSAPP_API_URL || 'https://graph.facebook.com/v20.0').replace(/\/$/, '');
  const url = `${baseUrl}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.WHATSAPP_API_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: normalizedPhone,
      type: 'text',
      text: { body: message }
    })
  });

  if (!response.ok) {
    const errBody = await response.text();
    return {
      sent: false,
      configured: true,
      error: `WhatsApp API rejected message (${response.status}): ${errBody.slice(0, 200)}`
    };
  }

  const data = await response.json();
  return {
    sent: true,
    configured: true,
    messageId: data?.messages?.[0]?.id || null
  };
};
