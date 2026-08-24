import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65_535).default(4100),
  HOST: z.string().default('0.0.0.0'),
  VALHALLA_URL: z.string().url().default('http://localhost:8002'),
  SUPABASE_JWKS_URL: z.string().url().optional(),
  SUPABASE_URL: z.string().url().optional(),
  AUTH_REQUIRED: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  ALLOWED_ORIGINS: z.string().default('http://localhost:8081'),
  GRAPH_VERSION: z.string().default('local-dev'),
  NAVER_MAPS_CLIENT_ID: z.string().min(1).optional(),
  NAVER_MAPS_CLIENT_SECRET: z.string().min(1).optional(),
  NAVER_GEOCODING_URL: z.string().url().default('https://maps.apigw.ntruss.com/map-geocode/v2/geocode'),
});

export type GatewayConfig = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): GatewayConfig {
  const config = envSchema.parse(env);
  if (config.AUTH_REQUIRED && (!config.SUPABASE_JWKS_URL || !config.SUPABASE_URL)) {
    throw new Error('SUPABASE_URL and SUPABASE_JWKS_URL are required when AUTH_REQUIRED=true');
  }
  return config;
}
