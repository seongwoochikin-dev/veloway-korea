import cors from '@fastify/cors';
import { placeSearchResponseSchema, routeRequestSchema, routeResponseSchema, type RouteCandidate, type RoutingProvider } from '@veloway/domain';
import Fastify, { LogController } from 'fastify';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { GatewayConfig } from './config.js';
import { TtlCache } from './cache.js';
import type { SearchProvider } from './search.js';

class FixedWindowRateLimiter {
  private readonly counters = new Map<string, { count: number; resetAt: number }>();
  private nextSweepAt = 0;

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
  ) {}

  consume(key: string, now = Date.now()): boolean {
    if (now >= this.nextSweepAt || this.counters.size > 10_000) {
      for (const [candidateKey, counter] of this.counters) {
        if (counter.resetAt <= now) this.counters.delete(candidateKey);
      }
      this.nextSweepAt = now + this.windowMs;
    }
    const current = this.counters.get(key);
    if (!current || current.resetAt <= now) {
      this.counters.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    if (current.count >= this.maxRequests) return false;
    current.count += 1;
    return true;
  }
}

export function buildServer(config: GatewayConfig, provider: RoutingProvider, searchProvider?: SearchProvider) {
  const server = Fastify({
    logController: new LogController({ disableRequestLogging: true }),
    logger: config.NODE_ENV === 'test' ? false : {
      redact: ['req.headers.authorization'],
      serializers: {
        req(request) {
          return { method: request.method, route: request.routeOptions?.url ?? 'unmatched' };
        },
      },
    },
  });
  const cache = new TtlCache<RouteCandidate[]>(5 * 60 * 1000);
  const rateLimiter = new FixedWindowRateLimiter(30, 60_000);
  const origins = new Set(config.ALLOWED_ORIGINS.split(',').map((origin) => origin.trim()));
  const jwks = config.SUPABASE_JWKS_URL ? createRemoteJWKSet(new URL(config.SUPABASE_JWKS_URL)) : null;

  void server.register(cors, {
    origin: (origin, callback) => callback(null, !origin || origins.has(origin)),
  });
  server.get('/health', async () => ({
    status: 'ok',
    graphVersion: config.GRAPH_VERSION,
    routingProvider: config.ROUTING_PROVIDER,
  }));

  async function verifyRequest(authorization: string | undefined, fallbackKey: string): Promise<string | null> {
    if (!config.AUTH_REQUIRED) return `development:${fallbackKey}`;
    const token = authorization?.replace(/^Bearer\s+/i, '');
    if (!token || !jwks) return null;
    try {
      const { payload } = await jwtVerify(token, jwks, {
        algorithms: ['ES256', 'RS256'],
        issuer: `${config.SUPABASE_URL}/auth/v1`,
        audience: 'authenticated',
      });
      if (payload.role !== 'authenticated' || typeof payload.sub !== 'string') return null;
      return `user:${payload.sub}`;
    } catch {
      return null;
    }
  }

  async function authorize(request: { headers: { authorization?: string }; ip: string }, reply: { code: (status: number) => { send: (body: object) => unknown } }) {
    const identity = await verifyRequest(request.headers.authorization, request.ip);
    if (!identity) {
      reply.code(401).send({ code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' });
      return null;
    }
    if (!rateLimiter.consume(identity)) {
      reply.code(429).send({ code: 'RATE_LIMITED', message: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' });
      return null;
    }
    return identity;
  }

  server.get('/v1/search', async (request, reply) => {
    if (!(await authorize(request, reply))) return;
    if (!searchProvider) return reply.code(501).send({ code: 'SEARCH_NOT_CONFIGURED', message: '장소 검색이 아직 연결되지 않았습니다.' });
    const query = typeof request.query === 'object' && request.query && 'q' in request.query ? String(request.query.q).trim() : '';
    if (query.length < 2 || query.length > 100) return reply.code(400).send({ code: 'INVALID_SEARCH_QUERY', message: '검색어는 2~100자로 입력해 주세요.' });
    try {
      return placeSearchResponseSchema.parse({ results: await searchProvider.search(query, request.signal) });
    } catch (error) {
      request.log.error({ errorMessage: error instanceof Error ? error.message : 'unknown error' }, 'place search failed');
      return reply.code(503).send({ code: 'SEARCH_UNAVAILABLE', message: '장소를 검색하지 못했습니다.' });
    }
  });

  server.post('/v1/routes', async (request, reply) => {
    if (!(await authorize(request, reply))) return;

    const parsed = routeRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ code: 'INVALID_ROUTE_REQUEST', issues: parsed.error.issues });
    }

    const cacheKey = JSON.stringify(parsed.data);
    const cached = cache.get(cacheKey);
    if (cached) return { candidates: cached, cached: true };

    try {
      const candidates = await provider.route(parsed.data, request.signal);
      const response = routeResponseSchema.parse({ candidates });
      cache.set(cacheKey, response.candidates);
      return { ...response, cached: false };
    } catch (error) {
      request.log.error({ errorMessage: error instanceof Error ? error.message : 'unknown error' }, 'route provider failed');
      return reply.code(503).send({
        code: 'ROUTING_UNAVAILABLE',
        message: '경로를 계산하지 못했습니다. 잠시 후 다시 시도해 주세요.',
      });
    }
  });

  return server;
}
