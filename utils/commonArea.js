
const COMMON_AREA_KEYWORDS = [
  "common",
  "lobby", "lobbies", "foyer", "entrance","loby", "entrances",
  "corridor", "corridors", "passage", "passages", "walkway",
  "stair", "stairs", "staircase", "staircases",
  "lift", "lifts", "elevator", "elevators",
  "clubhouse", "club house",
  "amenity", "amenities",
  "society office", "security cabin", "guard room",
  "refuge",
  "utility",
  "shaft", "duct",
  "electrical duct", "electrical room",
  "fire duct", "fire room",
  "pump room", "pump house",
];

// Name of the ROOM_TYPE master value every common-area unit type gets.
const COMMON_AREA_ROOM_TYPE = "Common Area";

// Code of the built-in common-area unit type (seeded by migration).
const COMMON_SPACE_CODE = "COMMON_SPACE";

const normalize = (text) => ` ${String(text || "").toLowerCase().replace(/[\s_.\-]+/g, " ").trim()} `;

const isCommonAreaType = ({ code, name } = {}) => {
  const haystacks = [normalize(code), normalize(name)];
  return COMMON_AREA_KEYWORDS.some((word) =>
    haystacks.some((text) => text.includes(` ${word} `)));
};

const commonUnitNoPrefix = (code) => {
  const base = String(code || "COMMON").toUpperCase().replace(/[_.\-]?(SPACE|AREA)S?$/, "") ||
    String(code || "COMMON").toUpperCase();
  return base.slice(0, 14);
};

module.exports = {
  COMMON_AREA_KEYWORDS,
  COMMON_AREA_ROOM_TYPE,
  COMMON_SPACE_CODE,
  isCommonAreaType,
  commonUnitNoPrefix,
};
