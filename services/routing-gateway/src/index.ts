import { loadConfig } from './config.js';
import { buildServer } from './server.js';
import { MockRoutingProvider } from './mock.js';
import { ValhallaProvider } from './valhalla.js';
import { NaverGeocodingProvider } from './search.js';

const config = loadConfig();
const provider = config.ROUTING_PROVIDER === 'mock'
  ? new MockRoutingProvider(config.GRAPH_VERSION)
  : new ValhallaProvider(config.VALHALLA_URL, config.GRAPH_VERSION);
const searchProvider = config.NAVER_MAPS_CLIENT_ID && config.NAVER_MAPS_CLIENT_SECRET
  ? new NaverGeocodingProvider(config.NAVER_GEOCODING_URL, config.NAVER_MAPS_CLIENT_ID, config.NAVER_MAPS_CLIENT_SECRET)
  : undefined;
const server = buildServer(config, provider, searchProvider);

await server.listen({ host: config.HOST, port: config.PORT });
