import { SpatialNavigation } from "@noriginmedia/norigin-spatial-navigation-core";

// Spatial navigation picks the next element by where things are on screen: pressing Down on
// the 3rd card of a row goes to the card right below it, not to the first card of the next
// row. The library does that between siblings, but when the move enters a container (a row,
// a grid, a group of buttons) it hands focus to the container's last focused or first child,
// wherever that is. This makes an arrow move into a container land on its child nearest to
// where focus came from instead.
//
// Containers with a `preferredChildFocusKey` keep it (the nav bar lands on the current
// section, the player on Play), and focus set by the app (setFocus) is unchanged.
//
// It wraps two internal methods of the library (smartNavigate, getNextFocusKey; checked with
// norigin-spatial-navigation-core 4.2.1): recheck this file when upgrading it.

let arrowMove = null; // { direction, fromKey } while an arrow move is being worked out

export function enterContainersAtNearestChild() {
  const service = SpatialNavigation;
  const smartNavigate = service.smartNavigate.bind(service);
  const getNextFocusKey = service.getNextFocusKey.bind(service);

  service.smartNavigate = async (direction, fromParentFocusKey, details) => {
    // The library calls itself again (with a parent key) while bubbling up: same move.
    if (fromParentFocusKey) return smartNavigate(direction, fromParentFocusKey, details);
    arrowMove = { direction, fromKey: service.focusKey };
    try {
      return await smartNavigate(direction, fromParentFocusKey, details);
    } finally {
      arrowMove = null;
    }
  };

  service.getNextFocusKey = async (targetFocusKey) => {
    const target = service.focusableComponents[targetFocusKey];
    const from = arrowMove && service.focusableComponents[arrowMove.fromKey];
    if (from?.layout && target && !target.preferredChildFocusKey) {
      const nearest = await nearestChild(service, targetFocusKey, from.layout, arrowMove.direction);
      if (nearest) return nearest.focusKey;
    }
    return getNextFocusKey(targetFocusKey);
  };
}

// The focusable element inside the container that is nearest to `from`: on the nearest line
// in the direction of the move (the next row when going down), the one most in line with it.
async function nearestChild(service, containerKey, from, direction) {
  const all = Object.values(service.focusableComponents);
  const hasChildren = (key) => all.some((c) => c.parentFocusKey === key);
  const candidates = all.filter(
    (c) => !hasChildren(c.focusKey) && service.isDescendantOf(c.focusKey, containerKey) && service.isParticipatingFocusableComponent(c.focusKey)
  );
  if (candidates.length === 0) return null;
  await Promise.all(candidates.map((c) => service.updateLayout(c.focusKey)));

  const vertical = direction === "up" || direction === "down";
  // How far a box is along the move, and its centre across it.
  const distanceAlong = (box) => {
    if (direction === "down") return box.top - (from.top + from.height);
    if (direction === "up") return from.top - (box.top + box.height);
    if (direction === "right") return box.left - (from.left + from.width);
    return from.left - (box.left + box.width);
  };
  const centreAcross = (box) => (vertical ? box.left + box.width / 2 : box.top + box.height / 2);

  const closestDistance = Math.min(...candidates.map((c) => distanceAlong(c.layout)));
  // The nearest line: boxes starting within half a box of the closest one.
  const lineSlack = (vertical ? from.height : from.width) / 2;
  const onNearestLine = candidates.filter((c) => distanceAlong(c.layout) <= closestDistance + lineSlack);

  const fromCentre = centreAcross(from);
  const offset = (c) => Math.abs(centreAcross(c.layout) - fromCentre);
  return onNearestLine.reduce((best, c) => (offset(c) < offset(best) ? c : best));
}
