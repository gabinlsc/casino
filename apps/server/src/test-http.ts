import type { FastifyInstance, LightMyRequestResponse } from 'fastify';

/** Petit client HTTP de test : garde les cookies comme un navigateur (une instance = un navigateur). */
export class TestClient {
  readonly cookies = new Map<string, string>();
  constructor(
    private readonly app: FastifyInstance,
    readonly ip = '203.0.113.10',
  ) {}

  async call(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    payload?: unknown,
    headers: Record<string, string> = {},
  ): Promise<LightMyRequestResponse> {
    const cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await this.app.inject({
      method,
      url,
      remoteAddress: this.ip,
      headers: { ...(cookie ? { cookie } : {}), ...headers },
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
    for (const c of res.cookies) {
      if (c.value === '' || (c.expires && c.expires.getTime() < Date.now()))
        this.cookies.delete(c.name);
      else this.cookies.set(c.name, c.value);
    }
    return res;
  }

  get = (url: string) => this.call('GET', url);
  post = (url: string, payload: unknown = {}) => this.call('POST', url, payload);
  put = (url: string, payload: unknown = {}) => this.call('PUT', url, payload);
  patch = (url: string, payload: unknown = {}) => this.call('PATCH', url, payload);
  del = (url: string, payload: unknown = {}) => this.call('DELETE', url, payload);

  /** Entre en invité (majorité déclarée). */
  async guest(name?: string): Promise<{ id: string; name: string }> {
    const res = await this.post('/api/auth/guest', { adult: true, ...(name ? { name } : {}) });
    if (res.statusCode !== 201 && res.statusCode !== 200)
      throw new Error(`invité refusé : ${res.statusCode} ${res.body}`);
    return res.json<{ user: { id: string; name: string } }>().user;
  }
}

/** Faux service de profils glsc.fr (POST /identify) : cookie « sid-<pid> » = profil <pid>, nommé `names[pid]`. */
export function fakeProfiles(names: Record<string, string>, reserved: string[] = []): typeof fetch {
  const impl = (_url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(init?.body as string) as { cookie: string; name: string };
    const m = /^glsc_sid=sid-([0-9a-f]{16})-x{4,}$/.exec(body.cookie);
    const name = m ? names[m[1]!] : undefined;
    return Promise.resolve(
      name
        ? Response.json({ pid: m![1], name })
        : Response.json({ pid: null, guestNameOk: !reserved.includes(body.name.toLowerCase()) }),
    );
  };
  return impl;
}

/** Cookie glsc_sid valide pour fakeProfiles (format accepté par le client du service de profils). */
export const glscSid = (pid: string): string => `sid-${pid}-xxxxxxxx`;
