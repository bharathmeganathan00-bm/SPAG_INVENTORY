export const VENDOR_PRODUCT_CATEGORY_GROUPS = [
  {
    name: 'Filters & Cartridges',
    categories: [
      'Sediment Filter', 'Spun Filter (PP)', 'Pre-Carbon Filter', 'Activated Carbon Filter',
      'CTO Carbon Filter', 'GAC Carbon Filter', 'Inline Carbon Filter', 'Post Carbon Filter',
      'UF Filter', 'UV Filter', 'Alkaline Filter', 'Mineral Filter', 'TDS Controller',
      'Antiscalant Filter', 'Iron Removal Filter', 'Ceramic Filter',
    ],
  },
  {
    name: 'RO Membranes',
    categories: [
      '50 GPD Membrane', '75 GPD Membrane', '80 GPD Membrane', '100 GPD Membrane',
      '150 GPD Membrane', '200 GPD Membrane', '300 GPD Membrane', '400 GPD Membrane',
      'Commercial RO Membrane', 'Industrial RO Membrane',
    ],
  },
  {
    name: 'RO Cabinets & Body Parts',
    categories: [
      'RO Cabinet', 'Front Cabinet', 'Back Cabinet', 'Side Panel', 'Top Cover',
      'Bottom Cover', 'Filter Housing', 'Membrane Housing', 'Transparent Housing',
      'White Housing', 'Stainless Steel Body', 'Wall Mount Stand', 'Cabinet Clips',
      'Cabinet Screws',
    ],
  },
  {
    name: 'RO Pumps & Motors',
    categories: [
      'Booster Pump', 'RO Pump 75 GPD', 'RO Pump 100 GPD', 'RO Pump 150 GPD',
      'High Pressure Pump', 'Low Pressure Pump', 'Commercial RO Pump',
      'Industrial RO Motor', 'Pump Head', 'Pump Diaphragm', 'Pump Connector',
    ],
  },
]

export function getVendorProductCategoryGroups(products = []) {
  const knownCategories = new Set([
    ...VENDOR_PRODUCT_CATEGORY_GROUPS.flatMap(group => group.categories),
    'Combo Set',
  ])
  const otherCategories = [...new Set(products
    .map(product => product.category)
    .filter(category => category && !knownCategories.has(category)))]
    .sort((left, right) => left.localeCompare(right))

  return [
    ...VENDOR_PRODUCT_CATEGORY_GROUPS,
    { name: 'Combo Sets', isCombo: true, categories: [] },
    ...(otherCategories.length ? [{ name: 'Other categories', categories: otherCategories }] : []),
  ]
}

export function findVendorProductCategoryGroup(groups, category) {
  return groups.find(group => group.isCombo ? category === 'Combo Set' : group.categories.includes(category))
}
