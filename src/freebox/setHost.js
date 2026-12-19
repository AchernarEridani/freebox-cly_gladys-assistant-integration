// ----------------------------------------------------------------------
// Agent to change the resolution of name "mafreebox.freebox.fr"
//
// The FREEBOX_HOST variable take the value of the "freboxIp" parameter
// defined in configuration file "gladys-assistant-integration.json"
// (see section key "freebox_ip" in "config_schema" section).
//
// It forces the application to use the IP address wanted by the user
// and not the default one provided by Free.
// ---------------------------------------------------------------------

import https from 'node:https';
import dns from 'node:dns';

const FREEBOX_HOST = 'mafreebox.freebox.fr';

/**
 * Main javascript function
 */
export function createFreeboxAgent(freeboxIp) {
  return new https.Agent({
    lookup: (hostname, options, callback) => {
      if (hostname === FREEBOX_HOST && freeboxIp) {
        return options.all
          ? callback(null, [{ address: freeboxIp, family: 4 }])
          : callback(null, freeboxIp, 4);
      }
      return dns.lookup(hostname, options, callback);
    },
  });
}
