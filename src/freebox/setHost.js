// -----------------------------------------------------------------------------
// Forced resolution of the name "mafreebox.freebox.fr".
//
// The integration runs in a Docker container managed by Gladys: its
// /etc/hosts cannot be edited (read-only root filesystem, no compose file).
// Instead, the HTTPS agent gets a custom DNS `lookup` that answers the IP
// address typed by the user (config key `freebox_ip`, see `config_schema` of
// gladys-assistant-integration.json) for this single name, and leaves every
// other name to the regular DNS.
//
// Only the TCP destination changes: the URL stays `https://mafreebox.freebox.fr`,
// so the Host header, the SNI and the certificate checks are untouched.
// -----------------------------------------------------------------------------

import dns from 'node:dns';
import { isIP } from 'node:net';

export const FREEBOX_HOSTNAME = 'mafreebox.freebox.fr';

/**
 * Validate the IP address typed by the user.
 * @param {any} value - Raw value of the `freebox_ip` config field.
 * @returns {string|null} The trimmed IPv4/IPv6 address, or null when empty or invalid.
 * @example
 * normalizeFreeboxIp(' 192.168.1.254 '); // '192.168.1.254'
 * normalizeFreeboxIp('mafreebox'); // null
 */
export function normalizeFreeboxIp(value) {
  const ip = typeof value === 'string' ? value.trim() : '';
  return isIP(ip) ? ip : null;
}

/**
 * Build a `lookup` function (the `dns.lookup` signature) that resolves the
 * Freebox name to the given IP, like an /etc/hosts entry would.
 * @param {string} freeboxIp - A valid IPv4/IPv6 address.
 * @returns {Function} A `lookup(hostname, options, callback)` function.
 * @example
 * new https.Agent({ lookup: createFreeboxLookup('192.168.1.254') });
 */
export function createFreeboxLookup(freeboxIp) {
  const family = isIP(freeboxIp);
  return (hostname, options, callback) => {
    if (family && hostname === FREEBOX_HOSTNAME) {
      const done = typeof options === 'function' ? options : callback;
      const wantsAll = typeof options === 'object' && options !== null && options.all;
      return wantsAll
        ? done(null, [{ address: freeboxIp, family }])
        : done(null, freeboxIp, family);
    }
    return dns.lookup(hostname, options, callback);
  };
}
