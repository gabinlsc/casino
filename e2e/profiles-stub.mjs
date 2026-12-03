// Service de profils glsc.fr factice pour les tests de bout en bout : même contrat que POST /identify du vrai
// service (portfolio, deploy/games/profiles/server.mjs). Un cookie glsc_sid « e2e-<pid>-<nom> » vaut ce profil ;
// le pseudo « Reserve… » appartient à un profil (refusé aux invités).
import { createServer } from 'node:http';

const SID = /^glsc_sid=e2e_([0-9a-f]{16})_([A-Za-z0-9]{1,16})$/;

createServer((req, res) => {
  if (req.method !== 'POST' || req.url !== '/identify') {
    res.writeHead(404).end();
    return;
  }
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    let out;
    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- champs vérifiés juste en dessous
      const parsed = /** @type {{ cookie?: unknown, name?: unknown }} */ (JSON.parse(body));
      const cookie = typeof parsed.cookie === 'string' ? parsed.cookie : '';
      const name = typeof parsed.name === 'string' ? parsed.name : '';
      const m = SID.exec(cookie);
      out = m
        ? { pid: m[1], name: m[2] }
        : { pid: null, guestNameOk: !name.toLowerCase().startsWith('reserve') };
    } catch {
      res.writeHead(400).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
  });
}).listen(Number(process.env.STUB_PORT ?? 3399), '127.0.0.1');
