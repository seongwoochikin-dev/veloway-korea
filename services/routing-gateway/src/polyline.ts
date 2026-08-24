import type { Coordinate } from '@veloway/domain';

export function decodePolyline(encoded: string, precision = 6): Coordinate[] {
  const coordinates: Coordinate[] = [];
  const factor = 10 ** precision;
  let index = 0;
  let latitude = 0;
  let longitude = 0;

  while (index < encoded.length) {
    const decodeValue = () => {
      let result = 0;
      let shift = 0;
      let byte: number;
      do {
        const code = encoded.charCodeAt(index) - 63;
        index += 1;
        byte = code;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20 && index <= encoded.length);
      return result & 1 ? ~(result >> 1) : result >> 1;
    };

    latitude += decodeValue();
    longitude += decodeValue();
    coordinates.push({ latitude: latitude / factor, longitude: longitude / factor });
  }

  return coordinates;
}
