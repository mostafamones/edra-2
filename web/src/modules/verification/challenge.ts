import "@tanstack/react-start/server-only";

import { createHash, randomBytes, randomInt } from "node:crypto";

/**
 * Inbound WhatsApp challenges. The token travels in the message the person sends to Edra; its letter
 * binds it to one purpose, so a parent link can never verify a signup and vice versa. Only hashes
 * are stored.
 */
export type ChallengePurpose = "account_signup" | "parent_phone";

const LETTER: Record<ChallengePurpose, string> = { account_signup: "A", parent_phone: "P" };
const PURPOSE: Record<string, ChallengePurpose> = { A: "account_signup", P: "parent_phone" };
// 32 symbols without 0/O, 1/I: 12 characters carry 60 bits.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const TOKEN_LENGTH = 12;
const TOKEN_PATTERN = new RegExp(`(?:^|[^A-Z0-9])EDRA-([AP])-([${ALPHABET}]{${TOKEN_LENGTH}})(?![A-Z0-9])`);

const MESSAGE: Record<ChallengePurpose, (token: string) => string> = {
  account_signup: token => `Create my Edra account with this number: ${token}`,
  parent_phone: token => `I am the parent. Confirm my number for Edra: ${token}`,
};

export function newChallengeToken(purpose: ChallengePurpose) {
  let body = "";
  for (let index = 0; index < TOKEN_LENGTH; index++) body += ALPHABET[randomInt(ALPHABET.length)];
  return `EDRA-${LETTER[purpose]}-${body}`;
}

/** The first challenge token in a message body, with the purpose its letter names. */
export function parseChallengeToken(body: string): { purpose: ChallengePurpose; token: string } | null {
  const match = TOKEN_PATTERN.exec(body.toUpperCase());
  return match ? { purpose: PURPOSE[match[1]], token: `EDRA-${match[1]}-${match[2]}` } : null;
}

export function hashSecret(value: string) {
  return createHash("sha256").update(`edra-whatsapp-verification:${value}`, "utf8").digest("hex");
}

/** Browser-held secret that is the only way to read a signup challenge's status. */
export function newClaimSecret() {
  return randomBytes(32).toString("base64url");
}

/** wa.me click-to-chat link to Edra's verification number with the challenge message prefilled. */
export function challengeLink(number: string, purpose: ChallengePurpose, token: string) {
  return `https://wa.me/${number}?text=${encodeURIComponent(MESSAGE[purpose](token))}`;
}
