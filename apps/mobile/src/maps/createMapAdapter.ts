import type { MapAdapter, MapMarker, MapPolyline } from '@veloway/domain';
import type { RefObject } from 'react';
import type { NaverMapSurfaceRef } from './NaverMapSurface';

type SetValue<T> = (value: T[]) => void;

export function createMapAdapter(
  ref: RefObject<NaverMapSurfaceRef | null>,
  setMarkers: SetValue<MapMarker>,
  setPolylines: SetValue<MapPolyline>,
  subscribe: (listener: Parameters<MapAdapter['subscribeToMapPress']>[0]) => () => void,
): MapAdapter {
  return {
    moveCamera(options) {
      ref.current?.moveCamera(options);
    },
    setMarkers,
    setPolylines,
    async getCurrentLocation() {
      if (!ref.current) throw new Error('지도가 아직 준비되지 않았습니다.');
      return ref.current.getCurrentLocation();
    },
    subscribeToMapPress: subscribe,
  };
}
