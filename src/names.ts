/** One name per founder. A family keeps its founder's name. */
export const FAMILY_NAMES = `
Fern Sorrel Juniper Bramble Sedge Tansy Yarrow Clover Hazel Rowan Alder Willow
Thistle Nettle Teasel Burdock Campion Comfrey Bracken Elder Foxglove Gorse Heather Iris
Ivy Jasmine Larch Linden Mallow Marram Mint Mugwort Myrtle Oak Olive Osier
Oxlip Pansy Parsley Poppy Primrose Privet Quince Rue Rush Sage Samphire Sloe
Speedwell Spruce Squill Sumac Tamarisk Thyme Vetch Viola Woad Woodruff Wormwood Yew
Aster Basil Bay Betony Borage Briar Cedar Chicory Dill Fennel Flax Lupin
`.trim().split(/\s+/);

export const familyName = (founderId: number): string =>
  FAMILY_NAMES[(founderId - 1) % FAMILY_NAMES.length];

/** The founder carries the bare name. Descendants add their own ID. */
export const creatureName = (c: { id: number; founderId: number }): string =>
  c.id === c.founderId ? familyName(c.founderId) : `${familyName(c.founderId)} ${c.id}`;
