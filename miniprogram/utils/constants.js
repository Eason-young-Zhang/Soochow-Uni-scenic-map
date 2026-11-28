const CAMPUS_CENTER = {
  longitude: 120.6418,
  latitude: 31.3032
};

const DEFAULT_SCALE = 16;

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, index) => ({
  value: index + 1,
  label: `${index + 1}月`
}));

const FALLBACK_FLOWER_TYPES = [
  { typeKey: "sakura", label: "樱花", color: "#ec6a98" },
  { typeKey: "magnolia", label: "玉兰", color: "#9a7de7" },
  { typeKey: "begonia", label: "海棠", color: "#e95f6c" },
  { typeKey: "rape", label: "油菜花", color: "#e2b531" },
  { typeKey: "peach", label: "桃花", color: "#f08a8f" },
  { typeKey: "plum", label: "梅花", color: "#b4628f" },
  { typeKey: "camellia", label: "山茶", color: "#d84f5f" },
  { typeKey: "lotus", label: "荷花", color: "#e28cb3" },
  { typeKey: "osmanthus", label: "桂花", color: "#d29b2d" },
  { typeKey: "other", label: "其它", color: "#6f7f8d" }
];

module.exports = {
  CAMPUS_CENTER,
  DEFAULT_SCALE,
  FALLBACK_FLOWER_TYPES,
  MONTH_OPTIONS
};
