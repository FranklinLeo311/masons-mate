/* Mason's Mate - seed data (PostgreSQL, schema brisk). Safe to run more than once: rows are only added when missing,
   so values edited on the Settings screen are never overwritten. */
/* ---------------------------------------------------------------- settings */
INSERT INTO brisk.app_settings (setting_key, setting_value, category, label, data_type, options, description, sort_order)
SELECT v.setting_key, v.setting_value, v.category, v.label, v.data_type, v.options, v.description, v.sort_order
FROM (VALUES
  ('company.name',                    'Your Masonry Co.', 'company',  'Business name',                 'text',    NULL, 'Printed on estimates', 10),
  ('company.phone',                   '',                 'company',  'Phone',                         'text',    NULL, NULL, 20),
  ('company.email',                   '',                 'company',  'E-mail',                        'text',    NULL, NULL, 30),
  ('company.address',                 '',                 'company',  'Address',                       'text',    NULL, NULL, 40),
  ('display.default_units',           'imperial',         'display',  'Default unit system',           'select',  'imperial,metric', 'Each user can switch in the header; this is the starting choice', 10),
  ('estimate.currency',               '$',                'estimate', 'Currency symbol',               'text',    NULL, NULL, 10),
  ('estimate.markup_pct',             '15',               'estimate', 'Default overhead & profit %',   'number',  NULL, NULL, 20),
  ('estimate.tax_pct',                '0',                'estimate', 'Default tax %',                 'number',  NULL, NULL, 30),
  ('estimate.valid_days',             '30',               'estimate', 'Quote valid for (days)',        'number',  NULL, NULL, 40),
  ('estimate.number_prefix',          'EST-',             'estimate', 'Estimate number prefix',        'text',    NULL, NULL, 50),
  ('estimate.notes',                  'Price valid 30 days. Excludes permits, excavation and haul-off unless listed.', 'estimate', 'Default notes', 'text', NULL, NULL, 60),
  ('takeoff.unit_waste_pct',          '5',                'takeoff',  'Brick / block waste %',         'number',  NULL, NULL, 10),
  ('takeoff.mortar_waste_pct',        '25',               'takeoff',  'Mortar waste %',                'number',  NULL, 'Field use usually runs 25-50% above joint geometry', 20),
  ('takeoff.mortar_type',             'S',                'takeoff',  'Default mortar type',           'select',  'M,S,N,O', NULL, 30),
  ('takeoff.concrete_waste_pct',      '10',               'takeoff',  'Concrete waste %',              'number',  NULL, NULL, 40),
  ('labor.brick_per_day',             '500',              'labor',    'Bricks laid per mason-day',     'number',  NULL, NULL, 10),
  ('labor.block_per_day',             '150',              'labor',    'Blocks laid per mason-day',     'number',  NULL, NULL, 20),
  ('labor.paver_m2_per_day',          '9.3',              'labor',    'Pavers laid per mason-day (m²)', 'number', NULL, '9.3 m² = 100 sq ft', 30),
  ('design.footing_width_mm',         '450',              'design',   'Footing width (mm)',            'number',  NULL, 'Used for the footing under exterior and garden walls', 10),
  ('design.footing_depth_mm',         '250',              'design',   'Footing depth (mm)',            'number',  NULL, NULL, 20),
  ('design.slab_thickness_mm',        '100',              'design',   'Floor slab thickness (mm)',     'number',  NULL, NULL, 30),
  ('design.lintel_bearing_mm',        '200',              'design',   'Lintel bearing each side (mm)', 'number',  NULL, NULL, 40),
  ('design.tie_area_m2',              '0.248',            'design',   'Wall area per veneer tie (m²)', 'number',  NULL, '0.248 m² = 2.67 sq ft (TMS 402)', 50),
  ('design.joint_reinf_spacing_mm',   '406',              'design',   'Joint reinforcement every (mm)', 'number', NULL, '406 mm = 16 in vertical', 60),
  ('density.concrete_kg_m3',          '2200',             'density',  'Placed concrete (kg/m³)',       'number',  NULL, 'Bag yield = bag kg / this', 10),
  ('density.mortar_kg_m3',            '2000',             'density',  'Mortar (kg/m³)',                'number',  NULL, NULL, 20),
  ('density.sand_t_m3',               '1.6',              'density',  'Masonry / bedding sand (t/m³)', 'number',  NULL, NULL, 30),
  ('density.aggregate_t_m3',          '1.68',             'density',  'Crushed aggregate base (t/m³)', 'number',  NULL, NULL, 40),
  ('density.portland_kg_m3',          '1506',             'density',  'Portland cement bulk (kg/m³)',  'number',  NULL, '94 lb per cu ft', 50),
  ('density.lime_kg_m3',              '640',              'density',  'Hydrated lime bulk (kg/m³)',    'number',  NULL, '40 lb per cu ft', 60),
  ('density.masonry_cement_kg_m3',    '1121',             'density',  'Masonry cement bulk (kg/m³)',   'number',  NULL, '70 lb per cu ft', 70),
  ('concrete.truck_threshold_m3',     '0.75',             'concrete', 'Suggest ready-mix above (m³)',  'number',  NULL, NULL, 10),
  ('pavers.base_compaction_pct',      '15',               'pavers',   'Base compaction allowance %',   'number',  NULL, NULL, 10),
  ('pavers.polysand_coverage_m2',     '4.6',              'pavers',   'Joint sand coverage per bag (m²)', 'number', NULL, NULL, 20)
) v(setting_key, setting_value, category, label, data_type, options, description, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM brisk.app_settings s WHERE s.setting_key = v.setting_key);
/* ---------------------------------------------------------------- pick lists */
INSERT INTO brisk.lookups (lookup_type, code, name, value_number, color, sort_order)
SELECT v.lookup_type, v.code, v.name, v.value_number::numeric, v.color, v.sort_order
FROM (VALUES
  ('project_status', 'lead',        'Lead',         NULL, 'default',  10),
  ('project_status', 'quoted',      'Quoted',       NULL, 'blue',     20),
  ('project_status', 'won',         'Won',          NULL, 'green',    30),
  ('project_status', 'in_progress', 'In progress',  NULL, 'gold',     40),
  ('project_status', 'completed',   'Completed',    NULL, 'cyan',     50),
  ('project_status', 'lost',        'Lost',         NULL, 'red',      60),
  ('estimate_status', 'draft',      'Draft',        NULL, 'default',  10),
  ('estimate_status', 'sent',       'Sent',         NULL, 'blue',     20),
  ('estimate_status', 'accepted',   'Accepted',     NULL, 'green',    30),
  ('estimate_status', 'declined',   'Declined',     NULL, 'red',      40),
  ('bond_pattern', 'running',  'Running (stretcher) bond', NULL, NULL, 10),
  ('bond_pattern', 'stack',    'Stack bond',               NULL, NULL, 20),
  ('bond_pattern', 'english',  'English bond',             NULL, NULL, 30),
  ('bond_pattern', 'flemish',  'Flemish bond',             NULL, NULL, 40),
  ('bond_pattern', 'common',   'Common (American) bond',   NULL, NULL, 50),
  ('paver_pattern', 'running',      'Running bond / stack', 5,  NULL, 10),
  ('paver_pattern', 'basket',       'Basket weave',         7,  NULL, 20),
  ('paver_pattern', 'herring90',    '90° herringbone',      10, NULL, 30),
  ('paver_pattern', 'herring45',    '45° herringbone',      15, NULL, 40),
  ('paver_pattern', 'random',       'Random / ashlar',      10, NULL, 50),
  ('paver_pattern', 'circle',       'Circle kit / fan',     15, NULL, 60),
  ('opening_type', 'door',     'Door',            NULL, NULL, 10),
  ('opening_type', 'window',   'Window',          NULL, NULL, 20),
  ('opening_type', 'gate',     'Gate / gap',      NULL, NULL, 30),
  ('opening_type', 'arch',     'Arched opening',  NULL, NULL, 40),
  ('wall_kind', 'exterior',  'Exterior wall',   NULL, NULL, 10),
  ('wall_kind', 'interior',  'Interior wall',   NULL, NULL, 20),
  ('wall_kind', 'garden',    'Garden / boundary wall', NULL, NULL, 30),
  ('wall_kind', 'retaining', 'Retaining wall',  NULL, NULL, 40),
  ('concrete_shape', 'slab',    'Slab / pad',              NULL, NULL, 10),
  ('concrete_shape', 'footing', 'Strip footing',           NULL, NULL, 20),
  ('concrete_shape', 'column',  'Round pier / sono tube',  NULL, NULL, 30),
  ('concrete_shape', 'stairs',  'Solid steps',             NULL, NULL, 40)
) v(lookup_type, code, name, value_number, color, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM brisk.lookups l WHERE l.lookup_type = v.lookup_type AND l.code = v.code);
/* ---------------------------------------------------------------- bricks, blocks, pavers (mm) */
INSERT INTO brisk.unit_types (code, name, category, region, length_mm, height_mm, depth_mm, joint_mm, core_void_pct, weight_kg, color_hex, price_each, is_system, sort_order)
SELECT v.code, v.name, v.category, v.region, v.length_mm, v.height_mm, v.depth_mm, v.joint_mm, v.core_void_pct, v.weight_kg::numeric, v.color_hex, v.price_each, 1, v.sort_order
FROM (VALUES
  ('modular',   'Modular brick',            'brick', 'US',     193.7,  57.2,  92.1,  9.5,  0,  1.9,  '#A9472E', 0.75, 10),
  ('engineer',  'Engineer modular brick',   'brick', 'US',     193.7,  71.4,  92.1,  9.5,  0,  2.3,  '#9C4A33', 0.85, 20),
  ('queen',     'Queen brick',              'brick', 'US',     193.7,  69.9,  76.2,  9.5,  0,  1.9,  '#B5643F', 0.70, 30),
  ('king',      'King brick',               'brick', 'US',     244.5,  66.7,  76.2,  9.5,  0,  2.4,  '#8F3F2B', 0.85, 40),
  ('utility',   'Utility brick',            'brick', 'US',     295.3,  92.1,  92.1,  9.5,  0,  4.1,  '#A35239', 1.25, 50),
  ('uk',        'UK / EU standard brick',   'brick', 'UK/EU',  215.0,  65.0, 102.5, 10.0,  0,  2.3,  '#B0583A', 0.80, 60),
  ('in-modular','Indian modular brick',     'brick', 'India',  190.0,  90.0,  90.0, 10.0,  0,  3.0,  '#B4532F', 0.12, 70),
  ('in-trad',   'Indian conventional brick','brick', 'India',  230.0,  75.0, 110.0, 10.0,  0,  3.2,  '#A84B2C', 0.10, 80),
  ('cmu4',      '4" CMU block',             'block', 'US',     397.0, 194.0,  92.0,  9.5,  0,  12.7, '#9A9E9B', 1.85, 110),
  ('cmu6',      '6" CMU block',             'block', 'US',     397.0, 194.0, 143.0,  9.5, 45,  14.5, '#9A9E9B', 2.25, 120),
  ('cmu8',      '8" CMU block',             'block', 'US',     397.0, 194.0, 194.0,  9.5, 48,  17.2, '#9A9E9B', 2.60, 130),
  ('cmu12',     '12" CMU block',            'block', 'US',     397.0, 194.0, 295.0,  9.5, 50,  23.6, '#9A9E9B', 3.90, 140),
  ('eu-block',  'Concrete block 440 × 215', 'block', 'UK/EU',  440.0, 215.0, 100.0, 10.0,  0,  18.0, '#A2A39E', 2.20, 150),
  ('paver-holland', 'Holland paver 4 × 8 in', 'paver', 'US',   198.0,  98.0,  60.0,  2.0,  0,  2.6,  '#9B4A36', 0.55, 210),
  ('paver-6x9', 'Paver 6 × 9 in',           'paver', 'US',     229.0, 152.0,  60.0,  2.0,  0,  4.5,  '#8E8A80', 0.95, 220),
  ('paver-12',  'Slab 12 × 12 in',          'paver', 'US',     305.0, 305.0,  50.0,  3.0,  0,  10.5, '#B9B3A6', 2.40, 230),
  ('paver-24',  'Slab 24 × 24 in',          'paver', 'US',     610.0, 610.0,  50.0,  3.0,  0,  42.0, '#C2BCAE', 9.00, 240),
  ('paver-200', 'Paver 200 × 100 mm',       'paver', 'UK/EU',  200.0, 100.0,  60.0,  2.0,  0,  2.7,  '#8F4535', 0.50, 250),
  ('paver-600', 'Slab 600 × 600 mm',        'paver', 'UK/EU',  600.0, 600.0,  40.0,  3.0,  0,  32.0, '#BDB7AA', 8.50, 260)
) v(code, name, category, region, length_mm, height_mm, depth_mm, joint_mm, core_void_pct, weight_kg, color_hex, price_each, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM brisk.unit_types u WHERE u.code = v.code);
/* ---------------------------------------------------------------- mortar types (ASTM C270 proportion spec) */
INSERT INTO brisk.mortar_types (code, cement_parts, lime_parts, sand_parts, strength_psi, strength_mpa, use_text, sort_order)
SELECT v.code, v.cement_parts, v.lime_parts, v.sand_parts, v.strength_psi, v.strength_mpa, v.use_text, v.sort_order
FROM (VALUES
  ('M', 1, 0.25, 3.75, 2500, 17.2, 'Below grade and heavy loads: foundations, retaining walls, manholes, sewers.', 10),
  ('S', 1, 0.50, 4.50, 1800, 12.4, 'Structural and reinforced masonry, below grade, high wind or seismic zones, pavers on mortar.', 20),
  ('N', 1, 1.00, 6.00,  750,  5.2, 'General purpose above grade: veneer, exterior and interior walls, chimneys, parapets.', 30),
  ('O', 1, 2.00, 9.00,  350,  2.4, 'Interior non-load-bearing walls and repointing soft or historic brick.', 40)
) v(code, cement_parts, lime_parts, sand_parts, strength_psi, strength_mpa, use_text, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM brisk.mortar_types m WHERE m.code = v.code);
/* ---------------------------------------------------------------- price book */
INSERT INTO brisk.materials (code, name, category, unit_code, price, bag_kg, piece_mm, sort_order)
SELECT v.code, v.name, v.category, v.unit_code, v.price, v.bag_kg::numeric, v.piece_mm::numeric, v.sort_order
FROM (VALUES
  ('premix_mortar',   'Mortar pre-mix, 80 lb bag',          'mortar',    'bag', 9.50,   36.29, NULL,   10),
  ('masonry_cement',  'Masonry cement, 70 lb bag',          'mortar',    'bag', 15.00,  31.75, NULL,   20),
  ('portland',        'Portland cement, 94 lb bag',         'mortar',    'bag', 16.00,  42.64, NULL,   30),
  ('hydrated_lime',   'Hydrated lime, 50 lb bag',           'mortar',    'bag', 14.00,  22.68, NULL,   40),
  ('masonry_sand',    'Masonry sand',                       'aggregate', 'ton', 45.00,  NULL,  NULL,   50),
  ('grout',           'Core-fill grout (ready-mix)',        'concrete',  'yd3', 185.00, NULL,  NULL,   60),
  ('veneer_tie',      'Corrugated veneer tie',              'accessory', 'ea',  0.30,   NULL,  NULL,   70),
  ('joint_reinf',     'Ladder joint reinforcement, 10 ft',  'steel',     'ea',  6.50,   NULL,  3048,   80),
  ('lintel',          'Steel angle lintel',                 'steel',     'ft',  9.00,   NULL,  NULL,   90),
  ('concrete_bag',    'Concrete mix, 80 lb bag',            'concrete',  'bag', 6.75,   36.29, NULL,  100),
  ('readymix',        'Ready-mix concrete',                 'concrete',  'yd3', 175.00, NULL,  NULL,  110),
  ('rebar',           'Rebar #4, 20 ft stick',              'steel',     'ea',  14.00,  NULL,  6096,  120),
  ('rebar_chair',     'Rebar chair',                        'accessory', 'ea',  0.35,   NULL,  NULL,  130),
  ('gravel_base',     'Crushed aggregate base',             'aggregate', 'ton', 38.00,  NULL,  NULL,  140),
  ('bedding_sand',    'Bedding sand',                       'aggregate', 'ton', 42.00,  NULL,  NULL,  150),
  ('edge_restraint',  'Paver edge restraint',               'paving',    'ft',  3.20,   NULL,  NULL,  160),
  ('geotextile',      'Geotextile fabric',                  'paving',    'ft2', 0.30,   NULL,  NULL,  170),
  ('polymeric_sand',  'Polymeric joint sand, 50 lb bag',    'paving',    'bag', 32.00,  22.68, NULL,  180),
  ('mason_day',       'Mason labor',                        'labor',     'day', 420.00, NULL,  NULL,  200),
  ('tender_day',      'Mason tender / laborer',             'labor',     'day', 240.00, NULL,  NULL,  210),
  ('labor_hr',        'Labor (hourly)',                     'labor',     'hr',  55.00,  NULL,  NULL,  220)
) v(code, name, category, unit_code, price, bag_kg, piece_mm, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM brisk.materials m WHERE m.code = v.code);
/* ---------------------------------------------------------------- design templates (generated by scripts/build_templates.py) */
INSERT INTO brisk.design_templates (code, name, description, design_json, sort_order)
SELECT v.code, v.name, v.description, v.design_json, v.sort_order FROM (VALUES
  ('blank', 'Blank plan', 'Start from an empty grid.', '{"version":1,"settings":{"default_height_mm":2438.4,"default_unit_code":"modular","default_bond":"running","default_wythes":1,"grid_mm":101.6,"snap_to_module":true,"show_roof":false,"roof_pitch_deg":30,"show_slab":false},"walls":[],"openings":[],"labels":[]}', 0),
  ('starter-home', 'Starter home 40 × 30 ft', 'Brick veneer house shell with block partitions, 3 rooms, door and windows.', '{"version":1,"settings":{"default_height_mm":2438.4,"default_unit_code":"modular","default_bond":"running","default_wythes":1,"grid_mm":101.6,"snap_to_module":true,"show_roof":true,"roof_pitch_deg":30,"show_slab":true},"walls":[{"id":"w1","x1":0.0,"y1":0.0,"x2":12192.0,"y2":0.0,"height_mm":2438.4,"unit_code":"modular","wythes":1,"bond":"running","kind":"exterior"},{"id":"w2","x1":12192.0,"y1":0.0,"x2":12192.0,"y2":9144.0,"height_mm":2438.4,"unit_code":"modular","wythes":1,"bond":"running","kind":"exterior"},{"id":"w3","x1":12192.0,"y1":9144.0,"x2":0.0,"y2":9144.0,"height_mm":2438.4,"unit_code":"modular","wythes":1,"bond":"running","kind":"exterior"},{"id":"w4","x1":0.0,"y1":9144.0,"x2":0.0,"y2":0.0,"height_mm":2438.4,"unit_code":"modular","wythes":1,"bond":"running","kind":"exterior"},{"id":"w5","x1":6096.0,"y1":0.0,"x2":6096.0,"y2":5486.4,"height_mm":2438.4,"unit_code":"cmu4","wythes":1,"bond":"running","kind":"interior"},{"id":"w6","x1":6096.0,"y1":5486.4,"x2":12192.0,"y2":5486.4,"height_mm":2438.4,"unit_code":"cmu4","wythes":1,"bond":"running","kind":"interior"}],"openings":[{"id":"o1","wall_id":"w1","type":"window","offset_mm":1524.0,"width_mm":1219.2,"height_mm":1219.2,"sill_mm":1016.0},{"id":"o2","wall_id":"w1","type":"window","offset_mm":8534.4,"width_mm":1219.2,"height_mm":1219.2,"sill_mm":1016.0},{"id":"o3","wall_id":"w2","type":"window","offset_mm":2133.6,"width_mm":1219.2,"height_mm":1219.2,"sill_mm":1016.0},{"id":"o4","wall_id":"w3","type":"door","offset_mm":5486.4,"width_mm":914.4,"height_mm":2032.0,"sill_mm":0.0},{"id":"o5","wall_id":"w3","type":"window","offset_mm":1524.0,"width_mm":1828.8,"height_mm":1219.2,"sill_mm":1016.0},{"id":"o6","wall_id":"w3","type":"window","offset_mm":8839.2,"width_mm":1219.2,"height_mm":1219.2,"sill_mm":1016.0},{"id":"o7","wall_id":"w4","type":"window","offset_mm":3657.6,"width_mm":1219.2,"height_mm":1219.2,"sill_mm":1016.0},{"id":"o8","wall_id":"w5","type":"door","offset_mm":3962.4,"width_mm":812.8,"height_mm":2032.0,"sill_mm":0.0},{"id":"o9","wall_id":"w6","type":"door","offset_mm":914.4,"width_mm":812.8,"height_mm":2032.0,"sill_mm":0.0}],"labels":[{"id":"l1","text":"Bedroom","x":9144.0,"y":2743.2},{"id":"l2","text":"Kitchen / Dining","x":9144.0,"y":7315.2},{"id":"l3","text":"Living","x":3048.0,"y":4572.0}]}', 10),
  ('garage', 'Block garage 20 × 24 ft', '8 in CMU garage with an overhead door, man door and window.', '{"version":1,"settings":{"default_height_mm":2844.8,"default_unit_code":"cmu8","default_bond":"running","default_wythes":1,"grid_mm":101.6,"snap_to_module":true,"show_roof":true,"roof_pitch_deg":30,"show_slab":true},"walls":[{"id":"w1","x1":0.0,"y1":0.0,"x2":6096.0,"y2":0.0,"height_mm":2844.8,"unit_code":"cmu8","wythes":1,"bond":"running","kind":"exterior"},{"id":"w2","x1":6096.0,"y1":0.0,"x2":6096.0,"y2":7315.2,"height_mm":2844.8,"unit_code":"cmu8","wythes":1,"bond":"running","kind":"exterior"},{"id":"w3","x1":6096.0,"y1":7315.2,"x2":0.0,"y2":7315.2,"height_mm":2844.8,"unit_code":"cmu8","wythes":1,"bond":"running","kind":"exterior"},{"id":"w4","x1":0.0,"y1":7315.2,"x2":0.0,"y2":0.0,"height_mm":2844.8,"unit_code":"cmu8","wythes":1,"bond":"running","kind":"exterior"}],"openings":[{"id":"o1","wall_id":"w3","type":"door","offset_mm":609.6,"width_mm":4876.8,"height_mm":2133.6,"sill_mm":0.0},{"id":"o2","wall_id":"w4","type":"door","offset_mm":1219.2,"width_mm":914.4,"height_mm":2032.0,"sill_mm":0.0},{"id":"o3","wall_id":"w2","type":"window","offset_mm":3048.0,"width_mm":1219.2,"height_mm":1016.0,"sill_mm":1219.2}],"labels":[{"id":"l1","text":"Garage","x":3048.0,"y":3657.6}]}', 20),
  ('garden-wall', 'Garden wall 20 ft', 'Double-wythe brick garden wall in English bond, 4 ft high.', '{"version":1,"settings":{"default_height_mm":1219.2,"default_unit_code":"modular","default_bond":"running","default_wythes":1,"grid_mm":101.6,"snap_to_module":true,"show_roof":false,"roof_pitch_deg":30,"show_slab":false},"walls":[{"id":"w1","x1":0.0,"y1":0.0,"x2":6096.0,"y2":0.0,"height_mm":1219.2,"unit_code":"modular","wythes":2,"bond":"english","kind":"garden"}],"openings":[],"labels":[]}', 30),
  ('boundary-gate', 'Boundary wall with gate', 'U-shaped 6 ft block boundary wall with a 6 ft gate.', '{"version":1,"settings":{"default_height_mm":1828.8,"default_unit_code":"cmu8","default_bond":"running","default_wythes":1,"grid_mm":101.6,"snap_to_module":true,"show_roof":false,"roof_pitch_deg":30,"show_slab":false},"walls":[{"id":"w1","x1":0.0,"y1":0.0,"x2":9144.0,"y2":0.0,"height_mm":1828.8,"unit_code":"cmu8","wythes":1,"bond":"running","kind":"garden"},{"id":"w2","x1":9144.0,"y1":0.0,"x2":9144.0,"y2":6096.0,"height_mm":1828.8,"unit_code":"cmu8","wythes":1,"bond":"running","kind":"garden"},{"id":"w3","x1":0.0,"y1":6096.0,"x2":0.0,"y2":0.0,"height_mm":1828.8,"unit_code":"cmu8","wythes":1,"bond":"running","kind":"garden"}],"openings":[{"id":"o1","wall_id":"w1","type":"gate","offset_mm":3657.6,"width_mm":1828.8,"height_mm":1828.8,"sill_mm":0.0}],"labels":[{"id":"l1","text":"Yard","x":4572.0,"y":3048.0}]}', 40)
) v(code, name, description, design_json, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM brisk.design_templates t WHERE t.code = v.code);
/* ---------------------------------------------------------------- roofs and floors (added 2026-11-01) */
INSERT INTO brisk.lookups (lookup_type, code, name, value_number, color, sort_order)
SELECT v.lookup_type, v.code, v.name, v.value_number::numeric, v.color, v.sort_order
FROM (VALUES
  ('roof_type', 'gable', 'Gable roof',              NULL, NULL, 10),
  ('roof_type', 'hip',   'Hip roof',                NULL, NULL, 20),
  ('roof_type', 'shed',  'Shed (single slope)',     NULL, NULL, 30),
  ('roof_type', 'flat',  'Flat concrete roof slab', NULL, NULL, 40),
  ('roof_type', 'none',  'No roof (walls only)',    NULL, NULL, 50),
  ('roof_covering', 'roof_shingles',      'Asphalt shingles', NULL, '#3d3f42', 10),
  ('roof_covering', 'roof_clay_tile',     'Clay tiles',       NULL, '#b5562f', 20),
  ('roof_covering', 'roof_concrete_tile', 'Concrete tiles',   NULL, '#7b7d80', 30),
  ('roof_covering', 'roof_metal',         'Standing-seam metal', NULL, '#5d6f7e', 40)
) v(lookup_type, code, name, value_number, color, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM brisk.lookups l WHERE l.lookup_type = v.lookup_type AND l.code = v.code);
INSERT INTO brisk.materials (code, name, category, unit_code, price, bag_kg, piece_mm, sort_order)
SELECT v.code, v.name, v.category, v.unit_code, v.price, NULL, NULL, v.sort_order
FROM (VALUES
  ('roof_shingles',      'Asphalt shingles (installed)',    'roofing', 'ft2', 1.25, 300),
  ('roof_clay_tile',     'Clay roof tiles (installed)',     'roofing', 'ft2', 4.50, 310),
  ('roof_concrete_tile', 'Concrete roof tiles (installed)', 'roofing', 'ft2', 2.40, 320),
  ('roof_metal',         'Standing-seam metal (installed)', 'roofing', 'ft2', 3.20, 330),
  ('roof_underlay',      'Roof underlayment',               'roofing', 'ft2', 0.18, 340),
  ('drip_edge',          'Drip edge (eaves and rakes)',     'roofing', 'ft',  1.10, 350),
  ('ridge_cap',          'Ridge / hip cap',                 'roofing', 'ft',  3.50, 360)
) v(code, name, category, unit_code, price, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM brisk.materials m WHERE m.code = v.code);
INSERT INTO brisk.app_settings (setting_key, setting_value, category, label, data_type, options, description, sort_order)
SELECT v.setting_key, v.setting_value, v.category, v.label, v.data_type, NULL, v.description, v.sort_order
FROM (VALUES
  ('design.roof_waste_pct',      '10',  'design', 'Roof covering waste %',          'number', 'Cuts at hips, valleys and edges', 70),
  ('design.upper_slab_mm',       '150', 'design', 'Upper floor slab thickness (mm)', 'number', 'Default for new floors', 80),
  ('design.roof_overhang_mm',    '450', 'design', 'Roof overhang (mm)',             'number', 'Default for new designs', 90)
) v(setting_key, setting_value, category, label, data_type, description, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM brisk.app_settings s WHERE s.setting_key = v.setting_key);
/* ---------------------------------------------------------------- room presets (generated by scripts/build_room_presets.py) */
INSERT INTO brisk.room_presets (code, name, category, width_mm, depth_mm, wall_kind, door_json, windows_json, sort_order)
SELECT v.code, v.name, v.category, v.width_mm, v.depth_mm, v.wall_kind, v.door_json, v.windows_json, v.sort_order FROM (VALUES
  ('bedroom', 'Bedroom', 'sleeping', 3657.6, 3657.6, 'interior', '{"side":"bottom","offset_mm":304.8,"width_mm":812.8,"height_mm":2032.0}', '[{"side":"top","offset_mm":1219.2,"width_mm":1219.2,"height_mm":1219.2,"sill_mm":1016.0}]', 10),
  ('master-bedroom', 'Master bedroom', 'sleeping', 4267.2, 4876.8, 'interior', '{"side":"bottom","offset_mm":304.8,"width_mm":812.8,"height_mm":2032.0}', '[{"side":"top","offset_mm":812.8,"width_mm":1219.2,"height_mm":1219.2,"sill_mm":1016.0},{"side":"right","offset_mm":1828.8,"width_mm":1219.2,"height_mm":1219.2,"sill_mm":1016.0}]', 20),
  ('kids-bedroom', 'Kids bedroom', 'sleeping', 3048.0, 3352.8, 'interior', '{"side":"bottom","offset_mm":304.8,"width_mm":812.8,"height_mm":2032.0}', '[{"side":"top","offset_mm":914.4,"width_mm":1219.2,"height_mm":1219.2,"sill_mm":1016.0}]', 30),
  ('washroom', 'Bathroom / washroom', 'bathroom', 2438.4, 3048.0, 'interior', '{"side":"bottom","offset_mm":304.8,"width_mm":762.0,"height_mm":2032.0}', '[{"side":"top","offset_mm":914.4,"width_mm":609.6,"height_mm":609.6,"sill_mm":1625.6}]', 40),
  ('ensuite', 'En-suite bath', 'bathroom', 1828.8, 2438.4, 'interior', '{"side":"bottom","offset_mm":304.8,"width_mm":711.2,"height_mm":2032.0}', '[{"side":"top","offset_mm":609.6,"width_mm":609.6,"height_mm":609.6,"sill_mm":1625.6}]', 50),
  ('wc', 'Toilet / WC', 'bathroom', 1524.0, 2438.4, 'interior', '{"side":"bottom","offset_mm":406.4,"width_mm":711.2,"height_mm":2032.0}', '[{"side":"top","offset_mm":508.0,"width_mm":508.0,"height_mm":609.6,"sill_mm":1625.6}]', 60),
  ('living', 'Living room', 'living', 4876.8, 6096.0, 'interior', '{"side":"bottom","offset_mm":2032.0,"width_mm":914.4,"height_mm":2032.0}', '[{"side":"top","offset_mm":1219.2,"width_mm":2438.4,"height_mm":1219.2,"sill_mm":1016.0},{"side":"right","offset_mm":2438.4,"width_mm":1219.2,"height_mm":1219.2,"sill_mm":1016.0}]', 70),
  ('dining', 'Dining room', 'living', 3657.6, 3657.6, 'interior', '{"side":"bottom","offset_mm":1219.2,"width_mm":1219.2,"height_mm":2032.0}', '[{"side":"top","offset_mm":1219.2,"width_mm":1219.2,"height_mm":1219.2,"sill_mm":1016.0}]', 80),
  ('study', 'Home office / study', 'living', 3048.0, 3048.0, 'interior', '{"side":"bottom","offset_mm":304.8,"width_mm":812.8,"height_mm":2032.0}', '[{"side":"top","offset_mm":914.4,"width_mm":1219.2,"height_mm":1219.2,"sill_mm":1016.0}]', 90),
  ('kitchen', 'Kitchen', 'kitchen', 3657.6, 4267.2, 'interior', '{"side":"bottom","offset_mm":304.8,"width_mm":914.4,"height_mm":2032.0}', '[{"side":"top","offset_mm":1219.2,"width_mm":1219.2,"height_mm":1016.0,"sill_mm":1219.2}]', 100),
  ('pantry', 'Pantry', 'kitchen', 1524.0, 1828.8, 'interior', '{"side":"bottom","offset_mm":304.8,"width_mm":711.2,"height_mm":2032.0}', '[]', 110),
  ('laundry', 'Laundry / utility', 'service', 1828.8, 2438.4, 'interior', '{"side":"bottom","offset_mm":304.8,"width_mm":812.8,"height_mm":2032.0}', '[{"side":"top","offset_mm":609.6,"width_mm":609.6,"height_mm":609.6,"sill_mm":1625.6}]', 120),
  ('closet', 'Walk-in closet', 'service', 1828.8, 1828.8, 'interior', '{"side":"bottom","offset_mm":304.8,"width_mm":711.2,"height_mm":2032.0}', '[]', 130),
  ('stair-hall', 'Stair hall', 'service', 1219.2, 3657.6, 'interior', '{"side":"bottom","offset_mm":101.6,"width_mm":1016.0,"height_mm":2032.0}', '[]', 140),
  ('garage-single', 'Single garage', 'outdoor', 3657.6, 6705.6, 'exterior', '{"side":"bottom","offset_mm":406.4,"width_mm":2844.8,"height_mm":2235.2}', '[{"side":"right","offset_mm":3048.0,"width_mm":1016.0,"height_mm":1016.0,"sill_mm":1219.2}]', 150),
  ('porch', 'Covered porch (low wall)', 'outdoor', 3657.6, 1828.8, 'garden', '{"side":"bottom","offset_mm":1219.2,"width_mm":1219.2,"height_mm":914.4}', '[]', 160)
) v(code, name, category, width_mm, depth_mm, wall_kind, door_json, windows_json, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM brisk.room_presets r WHERE r.code = v.code);
