import { useState } from "react";
import { NEARBY_RADII_KM } from "../config";
import type { Position } from "../domain/geo";
import { currentPosition, type LocationError } from "../services/device";
import { fetchNearby, type NearbyResults } from "../wikidata/api";
import { useTask } from "./hooks";

/** Lives above the pages, so that the start page can begin the search and its results survive opening one. */
export function useNearby() {
  const [radius, setRadius] = useState<number>(NEARBY_RADII_KM[0]);
  const [locationError, setLocationError] = useState<LocationError | null>(null);
  const { task, start, reset } = useTask<NearbyResults>();

  const locate = (km: number = NEARBY_RADII_KM[0]) => {
    setRadius(km);
    setLocationError(null);
    void start(async () => {
      let position: Position;
      try {
        position = await currentPosition();
      } catch (reason) {
        setLocationError(reason as LocationError);
        reset();
        return { running: [], venues: [] };
      }
      return fetchNearby(position, km);
    });
  };
  return { task, radius, locationError, locate };
}

export type Nearby = ReturnType<typeof useNearby>;
