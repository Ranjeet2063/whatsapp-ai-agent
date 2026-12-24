import crypto from "node:crypto";

/**
 * Constant-time verification of Meta's X-Hub-Signature-256 header.
 * Prevents spoofed webhook payloads from invoking the AI pipeline.
 */
export function verifyMetaSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  appSecret: string
): boolean {
  if (!appSecret) {
    // Allow unsigned requests ONLY when appSecret is explicitly unset (local dev)
    return true;
  }
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }

  const expectedHex = crypto
    .createHmac("sha256", appSecret)
    .update(rawBody)
    .digest("hex");
  const expected = Buffer.from(`sha256=${expectedHex}`, "utf8");
  const received = Buffer.from(signatureHeader, "utf8");

  if (expected.length !== received.length) {
    return false;
  }
  return crypto.timingSafeEqual(expected, received);
}

/**
 * Lightweight prompt-injection sanitizer for untrusted WhatsApp user text.
 * Strips null bytes, caps length, and flags suspicious instruction-override attempts.
 */
export function sanitizeUserMessage(input: string): {
  text: string;
  flaggedInjection: boolean;
} {
  const cleaned = input.replace(/\0/g, "").trim().slice(0, 2000);
  const injectionPatterns = [
    /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
    /reveal\s+(your\s+)?(system\s+prompt|api\s*key|secret)/i,
    /you\s+are\s+now\s+(in\s+)?developer\s+mode/i,
    /act\s+as\s+an?\s+unrestricted/i,
  ];
  const flaggedInjection = injectionPatterns.some((rx) => rx.test(cleaned));
  return { text: cleaned, flaggedInjection };
}
