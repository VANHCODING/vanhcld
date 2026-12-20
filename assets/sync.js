// Sync only saved business records. Display settings, backup timestamps and
// draft forms are device-local. Every snapshot is validated on both paths.
const VanhSync = (() => {
  'use strict';
  const kinds = ['events', 'transactions', 'budgets', 'recurring'];
  const encode = (value) => new TextEncoder().encode(value);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const records = (state) => Object.fromEntries(kinds.map(k => [k, state[k]]));
  const empty = () => Object.fromEntries(kinds.map(k => [k, []]));
  const count = (state) => kinds.reduce((n, k) => n + state[k].length, 0);

  // Compare against the last acknowledged version, never the device clock.
  // Absence in an acknowledged collection is an explicit deletion.
  function merge(base, local, remote, decisions = new Map()) {
    const result = empty();
    const conflicts = [];
    for (const kind of kinds) {
      const [old, here, there] = [base, local, remote].map(snapshot =>
        new Map(snapshot[kind].map(record => [record.id, record])));
      for (const id of new Set([...there.keys(), ...here.keys()])) {
        const before = old.get(id);
        const left = here.get(id);
        const right = there.get(id);
        let chosen;
        if (same(left, right) || same(left, before)) chosen = right;
        else if (same(right, before)) chosen = left;
        else {
          const name = kind + ':' + id;
          const pair = JSON.stringify([before, left, right]);
          const decision = decisions.get(name);
          if (decision?.pair !== pair) {
            conflicts.push({ name, kind, pair, left, right });
            continue;
          }
          chosen = decision.side === 'local' ? left : right;
        }
        if (chosen) result[kind].push(chosen);
      }
    }
    return { result, conflicts };
  }

  async function credentials(code) {
    if (!globalThis.crypto?.subtle) throw new Error('Cần mở qua HTTPS hoặc localhost để đồng bộ.');
    const parts = code.trim().split('|');
    const [prefix, host, secret] = parts;
    const loopback = host === '127.0.0.1:8787' &&
      ['127.0.0.1', 'localhost'].includes(globalThis.location?.hostname);
    if (parts.length !== 3 || prefix !== 'VF1' ||
        !(loopback || /^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(host)) ||
        !/^[A-Za-z0-9_-]{43}$/.test(secret)) {
      throw new Error('Mã ghép nối không hợp lệ. Hãy dán toàn bộ mã bắt đầu bằng VF1|.');
    }
    const raw = Uint8Array.from(atob(secret.replaceAll('-', '+').replaceAll('_', '/') + '='), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    const hash = await crypto.subtle.digest('SHA-256', encode('VF1-auth:' + secret));
    const token = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
    return { url: (loopback ? 'http://' : 'https://') + host + '/v1/sync', token, key, rev: 0, base: empty() };
  }

  const params = (iv, rev) => ({ name: 'AES-GCM', iv, additionalData: encode('VF1:' + rev) });
  async function seal(key, rev, value) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = encode(JSON.stringify(value));
    const encrypted = await crypto.subtle.encrypt(params(iv, rev), key, plain);
    const packet = new Uint8Array(12 + encrypted.byteLength);
    packet.set(iv);
    packet.set(new Uint8Array(encrypted), 12);
    return packet;
  }
  async function unseal(key, rev, bytes) {
    try {
      const plain = await crypto.subtle.decrypt(params(bytes.slice(0, 12), rev), key, bytes.slice(12));
      const state = JSON.parse(new TextDecoder().decode(plain));
      if (!kinds.every(k => Array.isArray(state[k]))) throw new Error();
      return records(state);
    } catch {
      throw new Error('Không xác minh được bản đồng bộ. Dữ liệu trên máy vẫn được giữ.');
    }
  }

  async function request(session, rev, body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(session.url + '?rev=' + rev, {
        method: body ? 'PUT' : 'GET', body, cache: 'no-store', redirect: 'error',
        credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal,
        headers: { Authorization: 'Bearer ' + session.token },
      });
      if (response.status === 401) throw new Error('Mã ghép nối không đúng hoặc đã bị thu hồi.');
      if (response.status === 413) throw new Error('Bản đồng bộ quá lớn. Hãy kiểm tra dung lượng dữ liệu.');
      if (response.status === 409 && body) return null;
      if (![200, 204].includes(response.status)) throw new Error('Dịch vụ đồng bộ chưa sẵn sàng.');
      const revision = response.headers.get('X-Revision');
      if (!/^\d{1,15}$/.test(revision) || Number(revision) < rev ||
          (body && (response.status !== 204 || Number(revision) !== rev + 1)) ||
          (!body && (response.status === 204) !== (Number(revision) === rev)))
        throw new Error('Phiên bản trên máy chủ không hợp lệ. Đã dừng ghi để bảo vệ dữ liệu.');
      const bytes = response.status === 200 ? new Uint8Array(await response.arrayBuffer()) : null;
      if (bytes && bytes.length > 5 * 1024 * 1024 + 28) throw new Error('Bản đồng bộ vượt giới hạn.');
      return { rev: Number(revision), bytes };
    } catch (error) {
      if (error instanceof TypeError || error.name === 'AbortError')
        throw new Error('Chưa kết nối được. Sẽ tự thử lại khi có mạng.');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async function exchange(session, client, decisions) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const reply = await request(session, session.rev);
      const remote = reply.bytes
        ? client.validate(await unseal(session.key, reply.rev, reply.bytes))
        : session.base;
      const local = client.read(session.base);
      if (!reply.bytes && reply.rev > 0 && same(local, remote)) return { session };
      const { result, conflicts } = merge(session.base, local, remote, decisions);
      if (conflicts.length) return { conflicts };
      const next = client.validate(result);
      let revision = reply.rev;
      if (!revision || !same(next, remote)) {
        const body = await seal(session.key, revision + 1, next);
        if (!same(client.read(session.base), local)) continue;
        const saved = await request(session, revision, body);
        if (!saved) continue; // Someone wrote first. Fetch and merge the newer snapshot.
        revision = saved.rev;
      }
      // A form may have been saved while the upload was in flight.
      if (!same(local, next)) {
        if (!same(client.read(session.base), local)) continue;
        client.apply(next);
      }
      return { session: { ...session, base: next, rev: revision } };
    }
    throw new Error('Dữ liệu vừa thay đổi. Sẽ tự đồng bộ lại.');
  }
  return { records, empty, count, merge, credentials, seal, unseal, exchange };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = VanhSync;
