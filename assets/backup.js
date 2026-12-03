const NhipBackup = (() => {
  'use strict';
  const MAX_BYTES = 5 * 1024 * 1024;
  const MAX_FILE_BYTES = 4 * Math.ceil((MAX_BYTES + 16) / 3) + 1024;
  const FORMAT = 'vanh-flow-encrypted';
  const VERSION = 1;
  const ITERATIONS = 600000;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const supported = () => !!globalThis.crypto?.subtle;

  function encode(bytes) {
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 8192)
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    return btoa(binary);
  }
  function decode(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }
  function readEnvelope(input) {
    if (!input || input.format !== FORMAT || input.version !== VERSION ||
        typeof input.salt !== 'string' || input.salt.length !== 24 ||
        typeof input.iv !== 'string' || input.iv.length !== 16 ||
        typeof input.ciphertext !== 'string' || input.ciphertext.length > MAX_FILE_BYTES) {
      throw new Error('Tệp sao lưu mã hóa không hợp lệ hoặc thuộc phiên bản khác.');
    }
    try {
      const salt = decode(input.salt);
      const iv = decode(input.iv);
      const ciphertext = decode(input.ciphertext);
      if (salt.length === 16 && iv.length === 12 && ciphertext.length > 16 &&
          ciphertext.length <= MAX_BYTES + 16) return { salt, iv, ciphertext };
    } catch {
      // Tệp sao lưu có thể bị lỗi khi sao chép.
    }
    throw new Error('Tệp sao lưu mã hóa không hợp lệ.');
  }
  async function keyFrom(password, salt, usage) {
    if (!supported()) throw new Error('Hãy mở web qua HTTPS hoặc localhost để dùng tệp mã hóa.');
    const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
      key, { name: 'AES-GCM', length: 256 }, false, [usage],
    );
  }
  async function encrypt(text, password) {
    const bytes = encoder.encode(text);
    if (bytes.length > MAX_BYTES) throw new Error('Dữ liệu sao lưu vượt quá giới hạn 5 MB.');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await keyFrom(password, salt, 'encrypt');
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
    return JSON.stringify({ format: FORMAT, version: VERSION, salt: encode(salt),
      iv: encode(iv), ciphertext: encode(new Uint8Array(ciphertext)) });
  }
  async function decrypt({ salt, iv, ciphertext }, password) {
    const key = await keyFrom(password, salt, 'decrypt');
    try {
      return decoder.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext));
    } catch {
      throw new Error('Mật khẩu chưa đúng hoặc tệp sao lưu đã bị thay đổi.');
    }
  }
  return { MAX_BYTES, MAX_FILE_BYTES, supported, readEnvelope, encrypt, decrypt };
})();
