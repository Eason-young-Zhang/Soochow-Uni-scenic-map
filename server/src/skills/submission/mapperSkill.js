const { deriveCardUrl, deriveMarkerIconUrl } = require("../../services/imageService");

function mapSubmissionImage(row) {
  const imageUrl = String(row.image_url || "").trim();
  return {
    id: row.id,
    imageUrl,
    thumbnailUrl: row.thumbnail_url || row.card_url || deriveCardUrl(imageUrl) || "",
    markerUrl: row.marker_url || deriveMarkerIconUrl(imageUrl) || "",
    cardUrl: row.card_url || deriveCardUrl(imageUrl) || "",
    isPrimary: Boolean(row.is_primary),
    sortOrder: Number(row.sort_order) || 0,
    originalName: row.original_name || "",
    createdAt: row.created_at || ""
  };
}

function mapSubmission(row) {
  const imageUrl = String(row.image_url || "").trim();
  const gallery = Array.isArray(row.__images) ? row.__images.map(mapSubmissionImage) : [];
  const cover = gallery.find((item) => item.isPrimary) || gallery[0] || null;
  const coverImageUrl = cover ? cover.imageUrl : imageUrl;
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    customType: row.custom_type,
    status: row.status,
    period: row.period,
    locationText: row.location_text,
    note: row.note,
    lng: row.lng,
    lat: row.lat,
    months: JSON.parse(row.months_json || "[]"),
    flowerTags: JSON.parse(row.flower_tags_json || "[]"),
    imageUrl: coverImageUrl,
    coverImageUrl,
    thumbnailUrl: cover ? cover.thumbnailUrl : "",
    markerUrl: cover ? cover.markerUrl : "",
    cardUrl: cover ? cover.cardUrl : (deriveCardUrl(imageUrl) || imageUrl),
    images: gallery,
    imageOriginalName: row.image_original_name,
    locationSource: row.location_source,
    reviewStatus: row.review_status,
    approvedFlowerId: row.approved_flower_id || null,
    deletedAt: row.deleted_at || "",
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at
  };
}

function mapSubmissionLite(row) {
  const item = mapSubmission(row);
  return {
    id: item.id,
    name: item.name,
    type: item.type,
    customType: item.customType,
    status: item.status,
    period: item.period,
    locationText: item.locationText,
    note: item.note,
    lng: item.lng,
    lat: item.lat,
    months: item.months,
    flowerTags: item.flowerTags,
    cardUrl: item.cardUrl,
    imageUrl: item.imageUrl,
    locationSource: item.locationSource,
    reviewStatus: item.reviewStatus,
    approvedFlowerId: item.approvedFlowerId,
    deletedAt: item.deletedAt,
    createdAt: item.createdAt,
    reviewedAt: item.reviewedAt
  };
}

module.exports = {
  mapSubmission,
  mapSubmissionImage,
  mapSubmissionLite
};
