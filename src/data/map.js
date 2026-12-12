export const columns = {
  coast: 48,
  east: 68,
  grove: 35,
  middle: 55,
  terminal: 57,
  west: 29,
};

// Exchange lies directly on the Grove–WTC diagonal.
const exchangeRow =
  6 + (columns.middle - columns.grove) / (columns.east - columns.grove);

export const layout = [
  ["NWK", 0, "west"],
  ["33S", 0, "east"],
  ["HAR", 1.25, "west"],
  ["23S", 1, "east"],
  ["14S", 2, "east"],
  ["HOB", 2.9, "terminal"],
  ["09S", 3, "east"],
  ["JSQ", 4, "west"],
  ["CHR", 4, "east"],
  ["NEW", 5, "coast"],
  ["GRV", 6, "grove"],
  ["EXP", exchangeRow, "middle"],
  ["WTC", 7, "east"],
];
