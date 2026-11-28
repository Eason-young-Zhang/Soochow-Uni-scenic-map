function buildMarkerCallout(flower, active) {
  return {
    content: `${flower.name}\n${flower.locationText}`,
    color: active ? "#7d3d53" : "#5d514a",
    fontSize: 12,
    borderRadius: 8,
    bgColor: "#fffaf5",
    padding: 8,
    display: active ? "ALWAYS" : "BYCLICK",
    textAlign: "center"
  };
}

function flowerToMarker(flower, options) {
  const activeId = options && options.activeId;
  const active = Number(activeId) === Number(flower.id);
  return {
    id: Number(flower.id),
    rawFlowerId: Number(flower.id),
    latitude: Number(flower.latitude),
    longitude: Number(flower.longitude),
    title: flower.name,
    iconPath: "/assets/flower-marker.png",
    width: active ? 34 : 28,
    height: active ? 34 : 28,
    zIndex: active ? 20 : 10,
    callout: buildMarkerCallout(flower, active)
  };
}

function flowersToMarkers(flowers, options) {
  return (Array.isArray(flowers) ? flowers : []).map((flower) => flowerToMarker(flower, options));
}

module.exports = {
  flowerToMarker,
  flowersToMarkers
};
