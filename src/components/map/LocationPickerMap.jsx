import { FoodBridgeMap } from './FoodBridgeMap';

/**
 * LocationPickerMap — Interactive location picker wrapper backed by FoodBridgeMap.
 */
export function LocationPickerMap({
  latitude,
  longitude,
  address = '',
  onChange,
  onAddressChange = null,
  heightClass = 'h-60',
  enableSearch = true,
  enableCurrentLocation = true,
  enableNearbyPlaces = true,
  searchPlaceholder,
}) {
  return (
    <FoodBridgeMap
      mode="picker"
      latitude={latitude}
      longitude={longitude}
      address={address}
      heightClass={heightClass}
      enableSearch={enableSearch}
      enableCurrentLocation={enableCurrentLocation}
      enableNearbyPlaces={enableNearbyPlaces}
      searchPlaceholder={searchPlaceholder}
      onLocationChange={(lat, lng, meta) => onChange?.(lat, lng, meta)}
      onAddressChange={onAddressChange}
    />
  );
}
