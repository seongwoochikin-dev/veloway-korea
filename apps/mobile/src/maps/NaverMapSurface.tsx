import {
  NaverMapMarkerOverlay,
  NaverMapPathOverlay,
  NaverMapView,
  type NaverMapViewRef,
} from '@mj-studio/react-native-naver-map';
import type { CameraOptions, Coordinate, MapMarker, MapPolyline } from '@veloway/domain';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as Location from 'expo-location';

export type NaverMapSurfaceRef = {
  moveCamera: (options: CameraOptions) => void;
  getCurrentLocation: () => Promise<Coordinate>;
};

type Props = {
  markers: MapMarker[];
  polylines: MapPolyline[];
  onMapPress: (coordinate: Coordinate) => void;
  testID?: string;
};

export const NaverMapSurface = forwardRef<NaverMapSurfaceRef, Props>(function NaverMapSurface(
  { markers, polylines, onMapPress, testID },
  ref,
) {
  const mapRef = useRef<NaverMapViewRef>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!ready || !polylines.length) return;
    let south = Infinity, north = -Infinity, west = Infinity, east = -Infinity;
    for (const line of polylines) {
      for (const point of line.coordinates) {
        south = Math.min(south, point.latitude);
        north = Math.max(north, point.latitude);
        west = Math.min(west, point.longitude);
        east = Math.max(east, point.longitude);
      }
    }
    if (!Number.isFinite(south)) return;
    const latitudePadding = Math.max((north - south) * 0.22, 0.0005);
    const longitudePadding = Math.max((east - west) * 0.12, 0.0005);
    mapRef.current?.animateCameraWithTwoCoords({
      coord1: { latitude: south - latitudePadding, longitude: west - longitudePadding },
      coord2: { latitude: north + latitudePadding, longitude: east + longitudePadding },
      duration: 350,
    });
  }, [polylines, ready]);

  useImperativeHandle(ref, () => ({
    moveCamera(options) {
      mapRef.current?.animateCameraTo({
        ...options.center,
        zoom: options.zoom ?? 15,
        duration: options.animated === false ? 0 : 350,
      });
    },
    async getCurrentLocation() {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) throw new Error('현재 위치 권한이 필요합니다.');
      const location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      return { latitude: location.coords.latitude, longitude: location.coords.longitude };
    },
  }));

  return (
    <View style={StyleSheet.absoluteFill} testID={testID}>
      <NaverMapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialCamera={{ latitude: 37.5665, longitude: 126.978, zoom: 12 }}
        onInitialized={() => setReady(true)}
        isShowLocationButton
        isExtentBoundedInKorea
        layerGroups={{ BUILDING: true, TRAFFIC: false, TRANSIT: false, BICYCLE: true, MOUNTAIN: false, CADASTRAL: false }}
        onTapMap={({ latitude, longitude }) => onMapPress({ latitude, longitude })}
      >
        {markers.map((marker, index) => (
          <NaverMapMarkerOverlay
            key={marker.id}
            latitude={marker.coordinate.latitude}
            longitude={marker.coordinate.longitude}
            width={24}
            height={32}
            caption={{ text: marker.label ?? String(index + 1) }}
          />
        ))}
        {polylines.map((line) => (
          <NaverMapPathOverlay
            key={line.id}
            coords={line.coordinates}
            color={line.color}
            width={line.width}
            outlineWidth={2}
          />
        ))}
      </NaverMapView>
    </View>
  );
});
