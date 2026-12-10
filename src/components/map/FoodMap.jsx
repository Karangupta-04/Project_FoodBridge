import { FoodBridgeMap } from './FoodBridgeMap';

/**
 * FoodMap — Display and route wrapper backed by the shared FoodBridgeMap component.
 */
export function FoodMap({
  listings = [],
  userLocation = null,
  routePair = null,
  heightClass = 'h-[420px]',
  onSelectListing = null,
  enableSearch = false,
  enableCurrentLocation = false,
  highlightedListingId = null,
  focusCoordinates = null,
  onCurrentLocation = null,
  onSearchAreaSelect = null,
}) {
  return (
    <FoodBridgeMap
      mode={routePair ? 'route' : 'browse'}
      listings={listings}
      userLocation={userLocation}
      routePair={routePair}
      heightClass={heightClass}
      onSelectListing={onSelectListing}
      enableSearch={enableSearch}
      enableCurrentLocation={enableCurrentLocation}
      highlightedListingId={highlightedListingId}
      focusCoordinates={focusCoordinates}
      onCurrentLocation={onCurrentLocation}
      onSearchAreaSelect={onSearchAreaSelect}
    />
  );
}
