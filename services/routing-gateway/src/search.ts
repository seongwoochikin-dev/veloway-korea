import type { PlaceSearchResult } from '@veloway/domain';
import { createHash } from 'node:crypto';

export interface SearchProvider {
  search(query: string, signal?: AbortSignal): Promise<PlaceSearchResult[]>;
}

interface NaverAddress {
  roadAddress?: string;
  jibunAddress?: string;
  englishAddress?: string;
  x?: string;
  y?: string;
}

interface NaverGeocodingResponse {
  addresses?: NaverAddress[];
}

export class NaverGeocodingProvider implements SearchProvider {
  constructor(
    private readonly endpoint: string,
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly request: typeof fetch = fetch,
  ) {}

  async search(query: string, signal?: AbortSignal): Promise<PlaceSearchResult[]> {
    const url = new URL(this.endpoint);
    url.searchParams.set('query', query);
    url.searchParams.set('count', '10');
    const response = await this.request(url, {
      headers: {
        'x-ncp-apigw-api-key-id': this.clientId,
        'x-ncp-apigw-api-key': this.clientSecret,
        accept: 'application/json',
      },
      signal,
    });
    if (!response.ok) throw new Error(`Naver geocoding failed (${response.status})`);
    const body = (await response.json()) as NaverGeocodingResponse;
    return (body.addresses ?? []).flatMap((address) => {
      const longitude = Number(address.x);
      const latitude = Number(address.y);
      if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return [];
      const title = address.roadAddress || address.jibunAddress || address.englishAddress || query;
      return [{
        id: createHash('sha256').update(`${longitude}:${latitude}:${title}`).digest('hex').slice(0, 16),
        title,
        subtitle: address.jibunAddress && address.jibunAddress !== title ? address.jibunAddress : '',
        coordinate: { latitude, longitude },
      }];
    });
  }
}
