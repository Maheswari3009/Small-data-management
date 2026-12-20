import nodemailer from 'nodemailer';

const getSmtpCredentials = () => {
  const user = String(process.env.SMTP_USER || '').trim();
  // Google displays App Passwords grouped with spaces (e.g. "abcd efgh ijkl mnop"); strip whitespace safely
  const pass = String(process.env.SMTP_PASS || '').replace(/\s+/g, '');
  return { user, pass };
};

export const isEmailConfigured = () => {
  const { user, pass } = getSmtpCredentials();
  return Boolean(user && pass);
};

const createTransporter = () => {
  const { user, pass } = getSmtpCredentials();
  const host = String(process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = parseInt(process.env.SMTP_PORT || '465', 10);
  const secure = process.env.SMTP_SECURE !== undefined
    ? process.env.SMTP_SECURE === 'true'
    : port === 465;

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass }
  });
};

export const sendOtpEmail = async ({ to, otp, expiryMinutes = 10 }) => {
  if (!isEmailConfigured()) {
    const err = new Error(
      'Email OTP service is not configured yet. Please set SMTP_USER and SMTP_PASS (Gmail App Password) in server/.env and restart the server.'
    );
    err.code = 'SMTP_NOT_CONFIGURED';
    throw err;
  }

  // Dynamic recipient is strictly required — never default to SMTP_USER
  const recipient = String(to || '').trim().toLowerCase();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    throw new Error('A valid recipient email address is required to send the OTP.');
  }

  const { user } = getSmtpCredentials();
  const transporter = createTransporter();
  const from = String(process.env.EMAIL_FROM || '').trim() || `SmartRetail <${user}>`;

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; background: #0f172a; color: #e2e8f0; border-radius: 14px; padding: 28px; border: 1px solid #334155;">
      <h2 style="margin: 0 0 8px; color: #818cf8;">SmartRetail Email Verification</h2>
      <p style="margin: 0 0 20px; font-size: 14px; color: #94a3b8;">
        Use the One-Time Password (OTP) below to verify <strong>${recipient}</strong> and register your shop account.
      </p>
      <div style="background: #1e293b; border: 1px dashed #6366f1; border-radius: 10px; padding: 18px; text-align: center; margin-bottom: 20px;">
        <span style="font-size: 32px; font-weight: bold; letter-spacing: 8px; color: #ffffff; font-family: monospace;">${otp}</span>
      </div>
      <p style="font-size: 13px; color: #cbd5e1; margin: 0 0 8px;">
        This code expires in <strong>${expiryMinutes} minutes</strong>.
      </p>
      <p style="font-size: 12px; color: #64748b; margin: 0;">
        If you did not request this verification code, you can safely ignore this email. Never share your OTP with anyone.
      </p>
    </div>
  `;

  return transporter.sendMail({
    from,
    to: recipient,
    subject: `Your SmartRetail Registration OTP Code`,
    text: `Your OTP to verify ${recipient} for SmartRetail registration is ${otp}. This code expires in ${expiryMinutes} minutes. Do not share this code with anyone.`,
    html
  });
};
