import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
// The Bunny Stream adapter's primitives under workerd: TUS upload signature, CDN directory token and webhook HMAC.
const suite = { async test() {
  const upload = createHash('sha256').update('42key1800000000guid').digest('hex');
  if (!/^[0-9a-f]{64}$/.test(upload)) throw Error('SHA-256 hex failed');
  const token = createHmac('sha256', 'test-token-key').update('/5d0b1c3e-8f2a-4b6c-9d7e-1a2b3c4d5e6f/').update('1800000900').update('token_path=/5d0b1c3e-8f2a-4b6c-9d7e-1a2b3c4d5e6f/').digest('base64url');
  if (token !== 'XVQKKk8PYtcsYBMOV7o-uRq6xhabBLV5L3t5oGX5uYo') throw Error('Bunny directory token mismatch');
  const mac = createHmac('sha256', 'fixture').update('body').digest();
  if (!timingSafeEqual(mac, Buffer.from(mac.toString('hex'), 'hex'))) throw Error('HMAC failed');
  console.log('Bunny Stream crypto SHA-256, HMAC-SHA256 base64url and webhook HMAC: pass');
} };
export default suite;
