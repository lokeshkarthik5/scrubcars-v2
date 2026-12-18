import { useMemo } from 'react';
import { Polyline } from 'react-native-maps';

import { groundCurve, liftedCurve } from '@/lib/map-3d';
import type { LatLng } from '@/lib/map-view';

const toCoord = (point: LatLng) => ({ latitude: point.lat, longitude: point.lng });

/**
 * The route from the customer to the chosen garage (§4; apps/users/components/map/
 * route-arc.tsx): an arc lifting off the map, its red shadow left on the ground under
 * it. The web projects a screen overlay on every move; react-native-maps draws lines
 * natively, under the pins and fixed to the streets, so the arc is worked out once in
 * map coordinates (lib/map-3d liftedCurve) and the map keeps it in place.
 *
 * Choosing a garage shows the whole route at once (1.0.1, D-31). It used to grow out in
 * four steps, which on every switch read as the line flashing. It takes no taps.
 */
export function RouteArc({ from, to, pxPerLng }: { from?: LatLng; to?: LatLng | null; pxPerLng: number }) {
  const fromLat = from?.lat;
  const fromLng = from?.lng;
  const toLat = to?.lat;
  const toLng = to?.lng;

  const route = useMemo(() => {
    if (fromLat === undefined || fromLng === undefined || toLat === undefined || toLng === undefined) return null;
    const ground = groundCurve({ lat: fromLat, lng: fromLng }, { lat: toLat, lng: toLng });
    return { ground, air: liftedCurve(ground, pxPerLng) };
    // The scale is read when the garage is chosen, not on every zoom.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromLat, fromLng, toLat, toLng]);

  if (!route) return null;
  const ground = route.ground.map(toCoord);
  const air = route.air.map(toCoord);
  return (
    <>
      {/* The shadow on the ground: a soft wide red, then its core. */}
      <Polyline coordinates={ground} strokeColor="rgba(228,0,43,0.2)" strokeWidth={8} lineCap="round" zIndex={1} />
      <Polyline coordinates={ground} strokeColor="rgba(228,0,43,0.62)" strokeWidth={3.4} lineCap="round" zIndex={2} />
      {/* The arc: a red glow under a pale line. */}
      <Polyline coordinates={air} strokeColor="rgba(228,0,43,0.5)" strokeWidth={6} lineCap="round" zIndex={3} />
      <Polyline coordinates={air} strokeColor="rgba(255,255,255,0.55)" strokeWidth={2.2} lineCap="round" zIndex={4} />
    </>
  );
}
