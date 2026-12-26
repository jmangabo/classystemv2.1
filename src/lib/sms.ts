export type SmsProvider = 'semaphore' | 'twilio';

export interface SmsConfig {
  provider: SmsProvider | null;
  semaphoreApiKey?: string;
  semaphoreSenderName?: string;
  twilioAccountSid?: string;
  twilioAuthToken?: string;
  twilioFromNumber?: string;
}

export interface NormalizedPhone {
  e164: string;
  phLocal: string;
}

export type SmsSendStatus =
  | 'sent'
  | 'not_configured'
  | 'invalid_number'
  | 'skipped'
  | 'failed';

export interface SendParentSmsInput {
  to: unknown;
  message: unknown;
  studentId?: unknown;
  studentName?: unknown;
  scanType?: unknown;
  requestedByUid?: string;
  force?: boolean;
}

export interface SendParentSmsResult {
  sent: boolean;
  status: SmsSendStatus;
  provider: SmsProvider | null;
  recipient?: string;
  messageId?: string;
  error?: string;
}

const COOLDOWN_MS = 60_000;
const RATE_WINDOW_MS = 60_000;
const MAX_SMS_PER_WINDOW = 30;
const MAX_MESSAGE_LENGTH = 480;
const PROVIDER_TIMEOUT_MS = 10_000;

const recentSends = new Map<string, number>();
const userRateBuckets = new Map<string, { count: number; resetAt: number }>();

function pruneCaches(now: number) {
  if (recentSends.size > 2000) {
    for (const [k, ts] of recentSends.entries()) {
      if (now - ts > COOLDOWN_MS * 2) recentSends.delete(k);
    }
  }
  if (userRateBuckets.size > 500) {
    for (const [k, bucket] of userRateBuckets.entries()) {
      if (now > bucket.resetAt) userRateBuckets.delete(k);
    }
  }
}

export function getSmsConfig(): SmsConfig {
  const explicit = String(process.env.SMS_PROVIDER || '').trim().toLowerCase();
  const semaphoreApiKey = String(process.env.SEMAPHORE_API_KEY || '').trim();
  const semaphoreSenderName = String(process.env.SEMAPHORE_SENDER_NAME || '').trim();
  const twilioAccountSid = String(process.env.TWILIO_ACCOUNT_SID || '').trim();
  const twilioAuthToken = String(process.env.TWILIO_AUTH_TOKEN || '').trim();
  const twilioFromNumber = String(process.env.TWILIO_FROM_NUMBER || '').trim();

  const hasSemaphore = semaphoreApiKey.length > 0;
  const hasTwilio =
    twilioAccountSid.length > 0 &&
    twilioAuthToken.length > 0 &&
    twilioFromNumber.length > 0;

  if (explicit === 'semaphore') {
    return hasSemaphore
      ? { provider: 'semaphore', semaphoreApiKey, semaphoreSenderName: semaphoreSenderName || undefined }
      : { provider: null };
  }
  if (explicit === 'twilio') {
    return hasTwilio
      ? { provider: 'twilio', twilioAccountSid, twilioAuthToken, twilioFromNumber }
      : { provider: null };
  }
  if (hasSemaphore) {
    return { provider: 'semaphore', semaphoreApiKey, semaphoreSenderName: semaphoreSenderName || undefined };
  }
  if (hasTwilio) {
    return { provider: 'twilio', twilioAccountSid, twilioAuthToken, twilioFromNumber };
  }
  return { provider: null };
}

export function normalizePhoneNumber(raw: unknown): NormalizedPhone | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 32) return null;

  // Reject alphabetic characters (only digits, leading +, spaces, hyphens, parentheses allowed)
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return null;

  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) return null;

  // Philippine mobile formats: 09XXXXXXXXX, 9XXXXXXXXX, 639XXXXXXXXX
  if (/^09\d{9}$/.test(digits)) {
    return { e164: `+63${digits.slice(1)}`, phLocal: digits };
  }
  if (/^9\d{9}$/.test(digits)) {
    return { e164: `+63${digits}`, phLocal: `0${digits}` };
  }
  if (/^639\d{9}$/.test(digits)) {
    return { e164: `+${digits}`, phLocal: `0${digits.slice(2)}` };
  }

  // General international E.164 when explicitly prefixed with '+'
  if (trimmed.startsWith('+') && digits.length >= 10 && digits.length <= 15) {
    return { e164: `+${digits}`, phLocal: `+${digits}` };
  }

  return null;
}

function sanitizeMessage(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_MESSAGE_LENGTH);
}

function checkRateLimit(uid: string | undefined, now: number): boolean {
  if (!uid) return true;
  const bucket = userRateBuckets.get(uid);
  if (!bucket || now > bucket.resetAt) {
    userRateBuckets.set(uid, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (bucket.count >= MAX_SMS_PER_WINDOW) {
    return false;
  }
  bucket.count += 1;
  return true;
}

export async function sendParentSms(input: SendParentSmsInput): Promise<SendParentSmsResult> {
  const now = Date.now();
  pruneCaches(now);

  const normalized = normalizePhoneNumber(input.to);
  if (!normalized) {
    return {
      sent: false,
      status: 'invalid_number',
      provider: getSmsConfig().provider,
      error: 'Parent contact number is missing or not a valid mobile number.',
    };
  }

  const message = sanitizeMessage(input.message);
  if (!message) {
    return {
      sent: false,
      status: 'failed',
      provider: getSmsConfig().provider,
      recipient: normalized.e164,
      error: 'SMS message content is empty.',
    };
  }

  const config = getSmsConfig();
  if (!config.provider) {
    return {
      sent: false,
      status: 'not_configured',
      provider: null,
      recipient: normalized.e164,
      error: 'SMS gateway is not configured on the server yet.',
    };
  }

  const safeStudentId = typeof input.studentId === 'string' ? input.studentId.trim().slice(0, 128) : '';
  const safeScanType = input.scanType === 'OUT' ? 'OUT' : 'IN';
  const dedupKey = `${safeStudentId || normalized.e164}:${safeScanType}:${normalized.e164}`;

  if (!input.force) {
    const lastSentAt = recentSends.get(dedupKey);
    if (lastSentAt && now - lastSentAt < COOLDOWN_MS) {
      return {
        sent: false,
        status: 'skipped',
        provider: config.provider,
        recipient: normalized.e164,
        error: 'Duplicate SMS skipped (an alert was already sent within the last minute).',
      };
    }
  }

  if (!checkRateLimit(input.requestedByUid, now)) {
    return {
      sent: false,
      status: 'failed',
      provider: config.provider,
      recipient: normalized.e164,
      error: 'Too many SMS requests. Please wait a moment and try again.',
    };
  }

  try {
    if (config.provider === 'semaphore' && config.semaphoreApiKey) {
      const body = new URLSearchParams({
        apikey: config.semaphoreApiKey,
        number: normalized.phLocal,
        message,
      });
      if (config.semaphoreSenderName) {
        body.set('sendername', config.semaphoreSenderName.slice(0, 11));
      }

      const response = await fetch('https://api.semaphore.co/api/v4/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      });

      const data: any = await response.json().catch(() => null);
      if (!response.ok) {
        const providerMsg =
          typeof data?.message === 'string'
            ? data.message
            : Array.isArray(data) && typeof data[0]?.message === 'string'
            ? data[0].message
            : `Provider returned HTTP ${response.status}`;
        return {
          sent: false,
          status: 'failed',
          provider: 'semaphore',
          recipient: normalized.e164,
          error: providerMsg.slice(0, 160),
        };
      }

      recentSends.set(dedupKey, now);
      const messageId =
        Array.isArray(data) && data[0]?.message_id != null
          ? String(data[0].message_id)
          : data?.message_id != null
          ? String(data.message_id)
          : undefined;
      return {
        sent: true,
        status: 'sent',
        provider: 'semaphore',
        recipient: normalized.e164,
        messageId,
      };
    }

    if (
      config.provider === 'twilio' &&
      config.twilioAccountSid &&
      config.twilioAuthToken &&
      config.twilioFromNumber
    ) {
      const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(config.twilioAccountSid)}/Messages.json`;
      const authHeader = Buffer.from(`${config.twilioAccountSid}:${config.twilioAuthToken}`).toString('base64');
      const body = new URLSearchParams({
        To: normalized.e164,
        From: config.twilioFromNumber,
        Body: message,
      });

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      });

      const data: any = await response.json().catch(() => null);
      if (!response.ok) {
        const providerMsg =
          typeof data?.message === 'string'
            ? data.message
            : `Provider returned HTTP ${response.status}`;
        return {
          sent: false,
          status: 'failed',
          provider: 'twilio',
          recipient: normalized.e164,
          error: providerMsg.slice(0, 160),
        };
      }

      recentSends.set(dedupKey, now);
      return {
        sent: true,
        status: 'sent',
        provider: 'twilio',
        recipient: normalized.e164,
        messageId: typeof data?.sid === 'string' ? data.sid : undefined,
      };
    }

    return {
      sent: false,
      status: 'not_configured',
      provider: null,
      recipient: normalized.e164,
      error: 'SMS gateway is not configured on the server yet.',
    };
  } catch (err: any) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return {
      sent: false,
      status: 'failed',
      provider: config.provider,
      recipient: normalized.e164,
      error: isTimeout
        ? 'SMS gateway timed out while sending the message.'
        : 'Unable to reach SMS gateway right now.',
    };
  }
}
