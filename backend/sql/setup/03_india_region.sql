/* Mason's Mate - India / Tamil Nadu region (added 2026-11-26). Safe to run more than once.

   - New tables: concrete grades (IS 456 nominal mixes), labour register (workers, daily attendance, payments).
   - New settings: region & units, GST, Indian building practice, house-cost thumb rules, labour.
   - India becomes the default: a seeded US value is switched to the Indian one ONLY while it still holds the original
     seed value, so anything a user already changed on the Settings / Bricks & Prices screens is left alone.
   - Tamil Nadu bricks, blocks, AAC and pavers, cement : sand mortars, and an Indian price book in rupees (approximate
     2026 Tamil Nadu rates - edit them on Bricks & Prices).
   Select options are written "value|Label" so the Settings screen can show friendly names. */

/* ---------------------------------------------------------------- tables */
CREATE TABLE IF NOT EXISTS brisk.concrete_grades (
    code            VARCHAR(10)  NOT NULL PRIMARY KEY,      -- M5, M7.5, M10, M15, M20, M25
    cement_parts    DECIMAL(6,3) NOT NULL,
    sand_parts      DECIMAL(6,3) NOT NULL,
    aggregate_parts DECIMAL(6,3) NOT NULL,
    water_cement    DECIMAL(5,3) NOT NULL DEFAULT 0.5,
    strength_mpa    DECIMAL(6,2) NOT NULL,
    use_text        VARCHAR(500) NOT NULL,
    sort_order      INT NOT NULL DEFAULT 0,
    is_active       SMALLINT NOT NULL DEFAULT 1
);

/* Labour register: the people on site, their daily wage, attendance per day and money paid (advances / wages). */
CREATE TABLE IF NOT EXISTS brisk.workers (
    id            SERIAL PRIMARY KEY,
    public_id     VARCHAR(36) NOT NULL DEFAULT gen_random_uuid()::text CONSTRAINT uq_brisk_workers_public UNIQUE,
    full_name     VARCHAR(200) NOT NULL,
    phone         VARCHAR(50)  NULL,
    role_code     VARCHAR(60)  NOT NULL DEFAULT 'helper',      -- lookups worker_role
    daily_wage    DECIMAL(12,2) NOT NULL DEFAULT 0,
    project_id    INT NULL CONSTRAINT fk_brisk_workers_project REFERENCES brisk.projects(id),   -- usual site
    notes         VARCHAR(1000) NULL,
    is_active     SMALLINT NOT NULL DEFAULT 1,
    created_by    INT NULL,
    created_at    TIMESTAMP NOT NULL DEFAULT sysutcdatetime(),
    updated_at    TIMESTAMP NOT NULL DEFAULT sysutcdatetime(),
    is_archived   SMALLINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_brisk_workers_active ON brisk.workers (is_archived, is_active, full_name);
CREATE TABLE IF NOT EXISTS brisk.attendance (
    id            SERIAL PRIMARY KEY,
    worker_id     INT NOT NULL CONSTRAINT fk_brisk_attendance_worker REFERENCES brisk.workers(id),
    work_date     DATE NOT NULL,
    project_id    INT NULL CONSTRAINT fk_brisk_attendance_project REFERENCES brisk.projects(id),
    status_code   VARCHAR(10)  NOT NULL DEFAULT 'present',     -- present | half | absent
    ot_hours      DECIMAL(5,2) NOT NULL DEFAULT 0,
    daily_wage    DECIMAL(12,2) NOT NULL DEFAULT 0,            -- wage on that day (a later raise does not rewrite history)
    wage_amount   DECIMAL(12,2) NOT NULL DEFAULT 0,            -- earned that day incl. overtime
    note          VARCHAR(400) NULL,
    updated_by    INT NULL,
    updated_at    TIMESTAMP NOT NULL DEFAULT sysutcdatetime(),
    CONSTRAINT uq_brisk_attendance UNIQUE (worker_id, work_date)
);
CREATE INDEX IF NOT EXISTS ix_brisk_attendance_date ON brisk.attendance (work_date, project_id);
CREATE TABLE IF NOT EXISTS brisk.worker_payments (
    id            SERIAL PRIMARY KEY,
    public_id     VARCHAR(36) NOT NULL DEFAULT gen_random_uuid()::text CONSTRAINT uq_brisk_payments_public UNIQUE,
    worker_id     INT NOT NULL CONSTRAINT fk_brisk_payments_worker REFERENCES brisk.workers(id),
    pay_date      DATE NOT NULL,
    amount        DECIMAL(12,2) NOT NULL,
    kind          VARCHAR(20)  NOT NULL DEFAULT 'advance',     -- advance | wage | bonus
    note          VARCHAR(400) NULL,
    created_by    INT NULL,
    created_at    TIMESTAMP NOT NULL DEFAULT sysutcdatetime(),
    is_archived   SMALLINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_brisk_payments_worker ON brisk.worker_payments (worker_id, is_archived, pay_date);

/* ---------------------------------------------------------------- concrete grades (IS 456 nominal mixes) */
INSERT INTO brisk.concrete_grades (code, cement_parts, sand_parts, aggregate_parts, water_cement, strength_mpa, use_text, sort_order)
SELECT v.code, v.c, v.s, v.a, v.w, v.mpa, v.use_text, v.sort_order
FROM (VALUES
  ('M5',   1, 5,   10, 0.60,  5, 'Lean concrete / levelling course under footings.', 10),
  ('M7.5', 1, 4,    8, 0.60,  7.5, 'PCC bed under footings and floors (40 mm jelly).', 20),
  ('M10',  1, 3,    6, 0.55, 10, 'PCC for flooring base, sill and coping concrete.', 30),
  ('M15',  1, 2,    4, 0.50, 15, 'Plinth beams, small footings, pathways and sunshades in mild exposure.', 40),
  ('M20',  1, 1.5,  3, 0.50, 20, 'RCC: footings, columns, beams, lintels and roof slabs of houses (IS 456 minimum for RCC).', 50),
  ('M25',  1, 1,    2, 0.45, 25, 'RCC in severe exposure, water tanks and sumps, heavier framed buildings.', 60)
) v(code, c, s, a, w, mpa, use_text, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM brisk.concrete_grades g WHERE g.code = v.code);

/* ---------------------------------------------------------------- new settings */
INSERT INTO brisk.app_settings (setting_key, setting_value, category, label, data_type, options, description, sort_order)
SELECT v.setting_key, v.setting_value, v.category, v.label, v.data_type, v.options, v.description, v.sort_order
FROM (VALUES
  ('region.country',          'India',      'region', 'Country',                    'text',   NULL, 'Printed on estimates', 10),
  ('region.state',            'Tamil Nadu', 'region', 'State',                      'text',   NULL, NULL, 20),
  ('region.city',             'Chennai',    'region', 'City / district',            'text',   NULL, 'Used in house-cost estimates and quotes', 30),
  ('region.timezone',        'Asia/Kolkata', 'region', 'Time zone',                'select', 'Asia/Kolkata|India (IST),Asia/Dubai|Gulf (GST),Europe/London|UK,America/New_York|US Eastern,America/Chicago|US Central,America/Los_Angeles|US Pacific', 'Decides "today" for attendance and the dashboard', 35),
  ('region.locale',           'en-IN',      'region', 'Number style',               'select', 'en-IN|Indian (1,23,456.00),en-US|International (123,456.00),en-GB|UK (123,456.00)', 'Lakh / crore grouping for India', 40),
  ('region.currency_code',    'INR',        'region', 'Currency',                   'select', 'INR|Indian rupee (₹),USD|US dollar ($),GBP|British pound (£),EUR|Euro (€),AED|UAE dirham (AED)', 'Amount in words on quotes uses rupees / paise for INR', 50),
  ('region.date_format',      'DD-MM-YYYY', 'region', 'Date format',                'select', 'DD-MM-YYYY|26-11-2026,DD/MM/YYYY|26/11/2026,MM/DD/YYYY|11/26/2026,YYYY-MM-DD|2026-11-26', NULL, 60),
  ('region.practice',         'india',      'region', 'Building practice',          'select', 'india|Indian (cement : sand mortar, IS 456 grades, TMT steel by kg),us|US (ASTM C270 M/S/N/O mortar, CMU, premix bags)', 'Decides which mortar, concrete and steel maths the calculators use', 70),
  ('region.catalog_region',   'India',      'region', 'Bricks & blocks to offer',   'select', 'India|India only,US|USA only,UK/EU|UK & Europe only,All|All regions', 'Pickers show this region first; masons'' own sizes are always shown', 80),
  ('units.short_length',      'in',         'units',  'Small sizes (bricks, joints, thickness)', 'select', 'in|Inches (9" brick, 3/8" joint),mm|Millimetres (230 mm brick, 10 mm joint)', 'When lengths are in feet', 10),
  ('units.volume',            'cft',        'units',  'Volume',                     'select', 'cft|Cubic feet (cft),yd3|Cubic yards (cu yd),m3|Cubic metres (m³)', 'Concrete, mortar, sand and jelly', 20),
  ('units.bulk_lot',          'unit',       'units',  'Sand & jelly sold by',       'select', 'unit|Unit = 100 cft (Tamil Nadu lorry),brass|Brass = 100 cft,none|Show cft only', 'Shown next to sand and aggregate quantities', 30),
  ('units.mass',              'kg',         'units',  'Weight',                     'select', 'kg|Kilograms & tonnes,lb|Pounds & US tons', NULL, 40),
  ('units.temperature',       'C',          'units',  'Temperature',                'select', 'C|Celsius (°C),F|Fahrenheit (°F)', NULL, 50),
  ('company.gstin',           '',           'company', 'GSTIN',                     'text',   NULL, 'Printed on estimates when filled', 25),
  ('estimate.tax_label',      'GST',        'estimate', 'Tax name',                 'text',   NULL, 'GST, VAT, Sales tax...', 25),
  ('takeoff.default_unit',    'tn-chamber', 'takeoff', 'Default brick / block (code)', 'text', NULL, 'Code from Bricks & Prices, used by new calculators', 5),
  ('takeoff.mortar_dry_factor', '1.33',     'takeoff', 'Mortar dry-volume factor',  'number', NULL, 'Indian practice: wet mortar x 1.33 = dry materials', 50),
  ('takeoff.curing_days',     '7',          'takeoff', 'Curing days (brickwork)',   'number', NULL, 'Shown with the laying-weather advice', 60),
  ('concrete.default_grade',  'M20',        'concrete', 'Default concrete grade',   'select', 'M5|M5,M7.5|M7.5,M10|M10,M15|M15,M20|M20,M25|M25', NULL, 20),
  ('concrete.dry_factor',     '1.54',       'concrete', 'Concrete dry-volume factor', 'number', NULL, 'Wet concrete x 1.54 = dry cement, sand and jelly', 30),
  ('concrete.cement_kg_m3',   '1440',       'concrete', 'Cement bulk density (kg/m³)', 'number', NULL, '1 bag of 50 kg = 0.0347 m³ = 1.23 cft', 40),
  ('concrete.curing_days',    '10',         'concrete', 'Curing days (concrete)',   'number', NULL, 'IS 456: 7 days OPC, 10 days PPC / hot weather', 50),
  ('plaster.dry_factor',      '1.27',       'plaster', 'Plaster dry-volume factor', 'number', NULL, NULL, 10),
  ('plaster.waste_pct',       '10',         'plaster', 'Plaster waste %',           'number', NULL, 'Rebound and uneven walls', 20),
  ('plaster.internal_mm',     '12',         'plaster', 'Internal plaster thickness (mm)', 'number', NULL, NULL, 30),
  ('plaster.external_mm',     '20',         'plaster', 'External plaster thickness (mm)', 'number', NULL, NULL, 40),
  ('plaster.ceiling_mm',      '6',          'plaster', 'Ceiling plaster thickness (mm)', 'number', NULL, NULL, 50),
  ('finish.tile_waste_pct',   '8',          'finish', 'Tile waste %',               'number', NULL, 'Cutting and breakage', 10),
  ('finish.tile_bed_mm',      '20',         'finish', 'Tile mortar bed (mm)',       'number', NULL, '0 when tiles are fixed with adhesive', 20),
  ('finish.paint_coverage_m2_l', '9.3',     'finish', 'Paint coverage per coat (m² per litre)', 'number', NULL, '9.3 m² = 100 sq ft per litre', 30),
  ('finish.primer_coverage_m2_l', '9.3',    'finish', 'Primer coverage (m² per litre)', 'number', NULL, NULL, 40),
  ('finish.putty_kg_m2',      '1.1',        'finish', 'Wall putty, 2 coats (kg per m²)', 'number', NULL, 'About 1 kg per 10 sq ft', 50),
  ('costing.rate_basic',      '2000',       'costing', 'Basic finish (per sq ft)',  'number', NULL, 'Built-up area rate incl. labour and materials', 10),
  ('costing.rate_standard',   '2400',       'costing', 'Standard finish (per sq ft)', 'number', NULL, NULL, 20),
  ('costing.rate_premium',    '3000',       'costing', 'Premium finish (per sq ft)', 'number', NULL, NULL, 30),
  ('costing.labour_pct',      '30',         'costing', 'Labour share of the total %', 'number', NULL, 'The rest is split over materials (pick list Cost split)', 40),
  ('costing.porch_rate_pct',  '60',         'costing', 'Car porch / sit-out rate %', 'number', NULL, 'Open covered areas are charged at this % of the rate', 50),
  ('costing.cement_bags_sqft', '0.4',       'costing', 'Cement bags per sq ft',     'number', NULL, 'Thumb rule for a framed / load-bearing house', 60),
  ('costing.sand_cft_sqft',   '1.8',        'costing', 'Sand cft per sq ft',        'number', NULL, NULL, 70),
  ('costing.jelly_cft_sqft',  '1.35',       'costing', 'Jelly (aggregate) cft per sq ft', 'number', NULL, NULL, 80),
  ('costing.steel_kg_sqft',   '4',          'costing', 'Steel kg per sq ft',        'number', NULL, NULL, 90),
  ('costing.bricks_sqft',     '8',          'costing', 'Bricks per sq ft',          'number', NULL, NULL, 100),
  ('costing.paint_l_sqft',    '0.18',       'costing', 'Paint litres per sq ft',    'number', NULL, NULL, 110),
  ('costing.tiles_sqft_sqft', '1.3',        'costing', 'Tiles sq ft per sq ft',     'number', NULL, NULL, 120),
  ('costing.compound_wall_rft', '1800',     'costing', 'Compound wall (per running ft)', 'number', NULL, '5 ft high brick wall with footing and plaster', 130),
  ('costing.sump_per_litre',  '12',         'costing', 'Sump (per litre)',          'number', NULL, NULL, 140),
  ('costing.septic_lumpsum',  '75000',      'costing', 'Septic tank (lump sum)',    'number', NULL, NULL, 150),
  ('costing.loan_rate_pct',   '8.5',        'costing', 'Home-loan interest % (EMI)', 'number', NULL, NULL, 160),
  ('labor.helpers_per_mason',  '1.5',        'labor',  'Helpers (chithal) per mason', 'number', NULL, 'Indian practice prices helper-days next to mason-days', 15),
  ('design.rebar_dia_mm',     '10',         'design', 'Slab / footing bar diameter (mm)', 'number', NULL, 'TMT steel weight = d² / 162 kg per metre', 100),
  ('labour.hours_per_day',    '8',          'labour', 'Working hours per day',      'number', NULL, 'Overtime per hour = daily wage / this', 10),
  ('labour.ot_multiplier',    '1',          'labour', 'Overtime rate (x hourly)',   'number', NULL, NULL, 20),
  ('labour.pay_day',          'Saturday',   'labour', 'Weekly pay day',             'select', 'Saturday|Saturday,Sunday|Sunday,Friday|Friday,Monday|Monday', 'The wage week ends on this day', 30)
) v(setting_key, setting_value, category, label, data_type, options, description, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM brisk.app_settings s WHERE s.setting_key = v.setting_key);

/* friendlier labels / options for existing settings (structure only, never the value) */
UPDATE brisk.app_settings SET category = 'units', label = 'Default length unit', sort_order = 5,
       options = 'imperial|Feet & inches (ft),metric|Metres (m)', description = 'Each user can switch in the header; feet & inches is usual on Indian sites'
 WHERE setting_key = 'display.default_units';
UPDATE brisk.app_settings SET label = 'Currency symbol', description = '₹, $, £ ... shown before amounts' WHERE setting_key = 'estimate.currency';
UPDATE brisk.app_settings SET label = 'Default tax %', description = 'GST on construction works contracts is usually 18%' WHERE setting_key = 'estimate.tax_pct';
UPDATE brisk.app_settings SET data_type = 'select', options = '1:3|1:3 cement mortar,1:4|1:4 cement mortar,1:5|1:5 cement mortar,1:6|1:6 cement mortar,M|Type M (US),S|Type S (US),N|Type N (US),O|Type O (US)'
 WHERE setting_key = 'takeoff.mortar_type';
UPDATE brisk.app_settings SET label = 'Bricks laid per mason-day' WHERE setting_key = 'labor.brick_per_day';
UPDATE brisk.app_settings SET label = 'Pavers laid per mason-day (m²)', description = '18.6 m² = 200 sq ft' WHERE setting_key = 'labor.paver_m2_per_day';

/* India defaults - only where the value is still the original US seed value */
UPDATE brisk.app_settings SET setting_value = v.india_value, updated_at = sysutcdatetime()
FROM (VALUES
  ('estimate.currency',         '$',   '₹'),
  ('estimate.tax_pct',          '0',   '18'),
  ('estimate.notes',            'Price valid 30 days. Excludes permits, excavation and haul-off unless listed.',
                                'Rates valid for 30 days. GST extra as applicable. Excludes plan approval, EB and water connection, and compound wall unless listed.'),
  ('takeoff.mortar_type',       'S',   '1:6'),
  ('takeoff.mortar_waste_pct',  '25',  '20'),
  ('labor.brick_per_day',       '500', '800'),
  ('labor.block_per_day',       '150', '120'),
  ('labor.paver_m2_per_day',    '9.3', '18.6'),
  ('design.footing_width_mm',   '450', '750'),
  ('design.footing_depth_mm',   '250', '300'),
  ('design.slab_thickness_mm',  '100', '125'),
  ('design.lintel_bearing_mm',  '200', '150'),
  ('design.upper_slab_mm',      '150', '125'),
  ('design.roof_overhang_mm',   '450', '600'),
  ('density.portland_kg_m3',    '1506', '1440'),
  ('concrete.truck_threshold_m3', '0.75', '3')
) v(setting_key, us_value, india_value)
WHERE brisk.app_settings.setting_key = v.setting_key AND brisk.app_settings.setting_value = v.us_value;

/* ---------------------------------------------------------------- pick lists */
INSERT INTO brisk.lookups (lookup_type, code, name, value_number, color, sort_order)
SELECT v.lookup_type, v.code, v.name, v.value_number::numeric, v.color, v.sort_order
FROM (VALUES
  ('worker_role', 'mason',      'Mason (Kothanar)',     NULL, 'volcano', 10),
  ('worker_role', 'helper',     'Helper (Chithal)',     NULL, 'blue',    20),
  ('worker_role', 'bar_bender', 'Bar bender',           NULL, 'purple',  30),
  ('worker_role', 'carpenter',  'Carpenter / shuttering', NULL, 'gold',  40),
  ('worker_role', 'tile_layer', 'Tile layer',           NULL, 'cyan',    50),
  ('worker_role', 'painter',    'Painter',              NULL, 'green',   60),
  ('worker_role', 'electrician', 'Electrician',         NULL, 'orange',  70),
  ('worker_role', 'plumber',    'Plumber',              NULL, 'geekblue', 80),
  ('cost_split', 'cement',     'Cement',               16.4, NULL,  10),
  ('cost_split', 'sand',       'Sand (M-sand / P-sand)', 12.3, NULL, 20),
  ('cost_split', 'aggregate',  'Jelly (aggregate)',     7.4, NULL,  30),
  ('cost_split', 'steel',      'Steel (TMT)',          24.6, NULL,  40),
  ('cost_split', 'bricks',     'Bricks / blocks',       4.4, NULL,  50),
  ('cost_split', 'tiles',      'Flooring & tiles',      8.0, NULL,  60),
  ('cost_split', 'paint',      'Paint',                 4.1, NULL,  70),
  ('cost_split', 'doors',      'Doors',                 3.4, NULL,  80),
  ('cost_split', 'windows',    'Windows',               3.0, NULL,  90),
  ('cost_split', 'electrical', 'Electrical',            6.8, NULL, 100),
  ('cost_split', 'plumbing',   'Plumbing',              5.5, NULL, 110),
  ('cost_split', 'sanitary',   'Sanitary fittings',     4.1, NULL, 120),
  ('payment_stage', 'advance',    'Agreement & advance',                       10, NULL, 10),
  ('payment_stage', 'foundation', 'Foundation & plinth beam',                  15, NULL, 20),
  ('payment_stage', 'lintel',     'Walls up to lintel',                        15, NULL, 30),
  ('payment_stage', 'roof',       'Roof slab casting',                         20, NULL, 40),
  ('payment_stage', 'plaster',    'Brickwork above lintel & plastering',       15, NULL, 50),
  ('payment_stage', 'flooring',   'Flooring & tiling',                         10, NULL, 60),
  ('payment_stage', 'fittings',   'Doors, windows, electrical & plumbing',     10, NULL, 70),
  ('payment_stage', 'handover',   'Painting & handover',                        5, NULL, 80),
  ('concrete_shape', 'box',       'Column / beam / pad (rectangular)',       NULL, NULL, 25)
) v(lookup_type, code, name, value_number, color, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM brisk.lookups l WHERE l.lookup_type = v.lookup_type AND l.code = v.code);

/* ---------------------------------------------------------------- Tamil Nadu bricks, blocks, AAC and pavers (mm, ₹ each) */
INSERT INTO brisk.unit_types (code, name, category, region, length_mm, height_mm, depth_mm, joint_mm, core_void_pct, weight_kg, color_hex, price_each, is_system, sort_order)
SELECT v.code, v.name, v.category, v.region, v.length_mm, v.height_mm, v.depth_mm, v.joint_mm, v.core_void_pct, v.weight_kg::numeric, v.color_hex, v.price_each, 1, v.sort_order
FROM (VALUES
  ('tn-chamber',   'Chamber brick 9 × 4 × 3 in (country red brick)', 'brick', 'India', 228.6,  76.2, 101.6, 10,  0,  3.0,  '#B5532E', 10.00,  1),
  ('tn-wirecut',   'Wire-cut brick 9 × 4½ × 3 in',          'brick', 'India', 228.6,  76.2, 114.3, 10,  0,  3.2,  '#A8462A', 12.50,  2),
  ('tn-flyash',    'Fly ash brick 230 × 110 × 75 mm',       'brick', 'India', 230.0,  75.0, 110.0, 10,  0,  2.6,  '#8E8C86', 7.50,   3),
  ('tn-solid4',    'Solid concrete block 4 in (16 × 8 × 4)', 'block', 'India', 406.4, 203.2, 101.6, 10,  0,  14.0, '#9C9E99', 34.00,  4),
  ('tn-solid6',    'Solid concrete block 6 in (16 × 8 × 6)', 'block', 'India', 406.4, 203.2, 152.4, 10,  0,  21.0, '#9C9E99', 44.00,  5),
  ('tn-solid8',    'Solid concrete block 8 in (16 × 8 × 8)', 'block', 'India', 406.4, 203.2, 203.2, 10,  0,  28.0, '#9C9E99', 56.00,  6),
  ('tn-hollow6',   'Hollow concrete block 6 in',            'block', 'India', 406.4, 203.2, 152.4, 10, 40,  13.5, '#A3A59F', 40.00,  7),
  ('tn-hollow8',   'Hollow concrete block 8 in',            'block', 'India', 406.4, 203.2, 203.2, 10, 45,  17.0, '#A3A59F', 50.00,  8),
  ('tn-aac4',      'AAC block 600 × 200 × 100 mm',          'block', 'India', 600.0, 200.0, 100.0, 10,  0,  7.8,  '#E3E1DA', 56.00,  9),
  ('tn-aac6',      'AAC block 600 × 200 × 150 mm',          'block', 'India', 600.0, 200.0, 150.0, 10,  0,  11.7, '#E3E1DA', 82.00, 11),
  ('tn-aac8',      'AAC block 600 × 200 × 200 mm',          'block', 'India', 600.0, 200.0, 200.0, 10,  0,  15.6, '#E3E1DA', 108.00, 12),
  ('tn-paver-zig', 'Zig-zag interlocking paver 60 mm',      'paver', 'India', 225.0, 112.5,  60.0,  3,  0,  3.4,  '#9A4B3A', 12.00, 201),
  ('tn-paver-i',   'I-shape (dumbbell) paver 60 mm',        'paver', 'India', 200.0, 165.0,  60.0,  3,  0,  3.8,  '#7E7B74', 14.00, 202),
  ('tn-paver-rect','Rectangular paver 200 × 100 × 60 mm',   'paver', 'India', 200.0, 100.0,  60.0,  3,  0,  2.7,  '#A65B40', 9.00,  203)
) v(code, name, category, region, length_mm, height_mm, depth_mm, joint_mm, core_void_pct, weight_kg, color_hex, price_each, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM brisk.unit_types u WHERE u.code = v.code);
/* the two Indian bricks from the first seed were priced in dollars */
UPDATE brisk.unit_types SET price_each = 9.00,  updated_at = sysutcdatetime() WHERE code = 'in-modular' AND price_each = 0.12;
UPDATE brisk.unit_types SET price_each = 11.00, updated_at = sysutcdatetime() WHERE code = 'in-trad'    AND price_each = 0.10;

/* ---------------------------------------------------------------- cement : sand mortars (IS 2250 / IS 1905 practice) */
INSERT INTO brisk.mortar_types (code, cement_parts, lime_parts, sand_parts, strength_psi, strength_mpa, use_text, sort_order)
SELECT v.code, v.c, 0, v.s, v.psi, v.mpa, v.use_text, v.sort_order
FROM (VALUES
  ('1:3', 1, 3, 1450, 10.0, 'Rich mix: ceiling plaster, waterproof plaster, pointing, sumps and water tanks.', 1),
  ('1:4', 1, 4, 1090,  7.5, 'External plaster, load-bearing brickwork below plinth, bathroom walls.', 2),
  ('1:5', 1, 5,  725,  5.0, 'Brickwork for load-bearing walls, compound walls.', 3),
  ('1:6', 1, 6,  435,  3.0, 'General 9" and 4½" brickwork above plinth, internal plaster. The usual site mix in Tamil Nadu.', 4)
) v(code, c, s, psi, mpa, use_text, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM brisk.mortar_types m WHERE m.code = v.code);

/* ---------------------------------------------------------------- price book in rupees */
/* existing items: switched to the Indian product only while they still carry the original US seed price and unit */
UPDATE brisk.materials SET name = v.name, unit_code = v.unit_code, price = v.price, bag_kg = v.bag_kg::numeric, piece_mm = v.piece_mm::numeric,
       updated_at = sysutcdatetime()
FROM (VALUES
  ('portland',      'bag', 16.00,  'Cement OPC 53 / PPC, 50 kg bag',          'bag',  410.00, 50,   NULL),
  ('masonry_sand',  'ton', 45.00,  'M-sand (manufactured sand)',              'unit', 5200.00, NULL, NULL),
  ('readymix',      'yd3', 175.00, 'Ready-mix concrete (RMC) M20',            'm3',   5600.00, NULL, NULL),
  ('rebar',         'ea',  14.00,  'TMT bar Fe 500D (by weight)',             'kg',   68.00,  NULL, 12000),
  ('lintel',        'ft',  9.00,   'RCC lintel with sunshade (per rft)',      'ft',   450.00, NULL, NULL),
  ('gravel_base',   'ton', 38.00,  'Gravel / GSB sub-base',                   'unit', 3600.00, NULL, NULL),
  ('bedding_sand',  'ton', 42.00,  'Quarry dust (paver bedding)',             'unit', 3000.00, NULL, NULL),
  ('edge_restraint','ft',  3.20,   'Kerb stone (paver edging)',               'ft',   85.00,  NULL, NULL),
  ('mason_day',     'day', 420.00, 'Mason (Kothanar)',                        'day',  1100.00, NULL, NULL),
  ('tender_day',    'day', 240.00, 'Helper (Chithal)',                        'day',  750.00, NULL, NULL),
  ('labor_hr',      'hr',  55.00,  'Labour (hourly)',                         'hr',   140.00, NULL, NULL)
) v(code, us_unit, us_price, name, unit_code, price, bag_kg, piece_mm)
WHERE brisk.materials.code = v.code AND brisk.materials.unit_code = v.us_unit AND brisk.materials.price = v.us_price;

INSERT INTO brisk.materials (code, name, category, unit_code, price, bag_kg, piece_mm, sort_order)
SELECT v.code, v.name, v.category, v.unit_code, v.price, v.bag_kg::numeric, v.piece_mm::numeric, v.sort_order
FROM (VALUES
  ('plaster_sand',    'P-sand (plastering sand)',            'aggregate', 'unit', 6200.00, NULL, NULL, 52),
  ('jelly_20',        'Blue metal jelly 20 mm',              'aggregate', 'unit', 4400.00, NULL, NULL, 54),
  ('jelly_40',        'Blue metal jelly 40 mm (PCC)',        'aggregate', 'unit', 3900.00, NULL, NULL, 56),
  ('binding_wire',    'Binding wire',                        'steel',     'kg',   85.00,   NULL, NULL, 125),
  ('cover_block',     'Cover blocks',                        'accessory', 'ea',   4.00,    NULL, NULL, 135),
  ('floor_tile',      'Vitrified floor tiles 2 × 2 ft',      'finish',    'ft2',  60.00,   NULL, NULL, 400),
  ('wall_tile',       'Ceramic wall tiles',                  'finish',    'ft2',  45.00,   NULL, NULL, 405),
  ('tile_labour',     'Tile laying labour',                  'labor',     'ft2',  28.00,   NULL, NULL, 410),
  ('plaster_labour',  'Plastering labour',                   'labor',     'ft2',  22.00,   NULL, NULL, 415),
  ('paint_emulsion',  'Emulsion paint',                      'finish',    'l',    260.00,  NULL, NULL, 420),
  ('paint_primer',    'Primer',                              'finish',    'l',    180.00,  NULL, NULL, 425),
  ('wall_putty',      'Wall putty',                          'finish',    'kg',   28.00,   NULL, NULL, 430),
  ('painting_labour', 'Painting labour (putty, primer, 2 coats)', 'labor', 'ft2', 14.00,   NULL, NULL, 435),
  ('curing_water',    'Water tanker for curing (12,000 L)',  'accessory', 'ea',   1400.00, NULL, NULL, 440)
) v(code, name, category, unit_code, price, bag_kg, piece_mm, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM brisk.materials m WHERE m.code = v.code);

/* ---------------------------------------------------------------- Tamil Nadu design templates (generated by scripts/build_india_templates.py) */
INSERT INTO brisk.design_templates (code, name, description, design_json, sort_order)
SELECT v.code, v.name, v.description, v.design_json, v.sort_order FROM (VALUES
  ('tn-1bhk', 'Tamil Nadu 1BHK house 24 × 26 ft', '9 in chamber-brick outer walls, 4½ in partitions: hall, bedroom with attached toilet, kitchen; RCC flat roof.', '{"version":2,"settings":{"default_height_mm":3017.0,"default_unit_code":"tn-chamber","default_bond":"english","default_wythes":2,"grid_mm":76.2,"snap_to_module":true,"show_slab":true},"floors":[{"id":"f1","name":"Ground floor","height_mm":3017.0,"slab_mm":125}],"roof":{"type":"flat","pitch_deg":0,"overhang_mm":600,"covering_code":null,"ridge_axis":"auto","slab_mm":125},"walls":[{"id":"w1","x1":0.0,"y1":0.0,"x2":7315.2,"y2":0.0,"height_mm":3017.0,"unit_code":"tn-chamber","wythes":2,"bond":"english","kind":"exterior","floor_id":"f1"},{"id":"w2","x1":7315.2,"y1":0.0,"x2":7315.2,"y2":7924.8,"height_mm":3017.0,"unit_code":"tn-chamber","wythes":2,"bond":"english","kind":"exterior","floor_id":"f1"},{"id":"w3","x1":7315.2,"y1":7924.8,"x2":0.0,"y2":7924.8,"height_mm":3017.0,"unit_code":"tn-chamber","wythes":2,"bond":"english","kind":"exterior","floor_id":"f1"},{"id":"w4","x1":0.0,"y1":7924.8,"x2":0.0,"y2":0.0,"height_mm":3017.0,"unit_code":"tn-chamber","wythes":2,"bond":"english","kind":"exterior","floor_id":"f1"},{"id":"w5","x1":0.0,"y1":3657.6,"x2":7315.2,"y2":3657.6,"height_mm":3017.0,"unit_code":"tn-chamber","wythes":1,"bond":"running","kind":"interior","floor_id":"f1"},{"id":"w6","x1":3657.6,"y1":3657.6,"x2":3657.6,"y2":7924.8,"height_mm":3017.0,"unit_code":"tn-chamber","wythes":1,"bond":"running","kind":"interior","floor_id":"f1"},{"id":"w7","x1":3657.6,"y1":6096.0,"x2":7315.2,"y2":6096.0,"height_mm":3017.0,"unit_code":"tn-chamber","wythes":1,"bond":"running","kind":"interior","floor_id":"f1"}],"openings":[{"id":"o1","wall_id":"w1","type":"door","offset_mm":914.4,"width_mm":1066.8,"height_mm":2155.0,"sill_mm":0.0},{"id":"o2","wall_id":"w1","type":"window","offset_mm":3048.0,"width_mm":1524.0,"height_mm":1206.8,"sill_mm":948.2},{"id":"o3","wall_id":"w1","type":"window","offset_mm":5486.4,"width_mm":1219.2,"height_mm":1206.8,"sill_mm":948.2},{"id":"o4","wall_id":"w5","type":"door","offset_mm":1524.0,"width_mm":914.4,"height_mm":2155.0,"sill_mm":0.0},{"id":"o5","wall_id":"w5","type":"door","offset_mm":4572.0,"width_mm":914.4,"height_mm":2155.0,"sill_mm":0.0},{"id":"o6","wall_id":"w6","type":"door","offset_mm":3048.0,"width_mm":762.0,"height_mm":2155.0,"sill_mm":0.0},{"id":"o7","wall_id":"w4","type":"window","offset_mm":1524.0,"width_mm":1219.2,"height_mm":1206.8,"sill_mm":948.2},{"id":"o8","wall_id":"w3","type":"window","offset_mm":5181.6,"width_mm":1219.2,"height_mm":1206.8,"sill_mm":948.2},{"id":"o9","wall_id":"w2","type":"window","offset_mm":4267.2,"width_mm":1219.2,"height_mm":1120.6,"sill_mm":1034.4},{"id":"o10","wall_id":"w3","type":"window","offset_mm":914.4,"width_mm":609.6,"height_mm":517.2,"sill_mm":1637.8}],"labels":[{"id":"l1","text":"Hall","x":3657.6,"y":1828.8,"floor_id":"f1"},{"id":"l2","text":"Bedroom","x":1828.8,"y":5791.2,"floor_id":"f1"},{"id":"l3","text":"Kitchen","x":5486.4,"y":4876.8,"floor_id":"f1"},{"id":"l4","text":"Toilet","x":5486.4,"y":7010.4,"floor_id":"f1"}]}', 1),
  ('tn-compound', 'Compound wall, 30 × 40 ft plot', '9 in brick compound wall about 5 ft 8 in high with a 10 ft car gate and a 3½ ft wicket gate.', '{"version":2,"settings":{"default_height_mm":1724.0,"default_unit_code":"tn-chamber","default_bond":"english","default_wythes":2,"grid_mm":76.2,"snap_to_module":true,"show_slab":true},"floors":[{"id":"f1","name":"Ground floor","height_mm":1724.0,"slab_mm":125}],"roof":{"type":"none"},"walls":[{"id":"w1","x1":0.0,"y1":0.0,"x2":9144.0,"y2":0.0,"height_mm":1724.0,"unit_code":"tn-chamber","wythes":2,"bond":"english","kind":"garden","floor_id":"f1"},{"id":"w2","x1":9144.0,"y1":0.0,"x2":9144.0,"y2":12192.0,"height_mm":1724.0,"unit_code":"tn-chamber","wythes":2,"bond":"english","kind":"garden","floor_id":"f1"},{"id":"w3","x1":9144.0,"y1":12192.0,"x2":0.0,"y2":12192.0,"height_mm":1724.0,"unit_code":"tn-chamber","wythes":2,"bond":"english","kind":"garden","floor_id":"f1"},{"id":"w4","x1":0.0,"y1":12192.0,"x2":0.0,"y2":0.0,"height_mm":1724.0,"unit_code":"tn-chamber","wythes":2,"bond":"english","kind":"garden","floor_id":"f1"}],"openings":[{"id":"o1","wall_id":"w1","type":"gate","offset_mm":3352.8,"width_mm":3048.0,"height_mm":1676.4,"sill_mm":0.0},{"id":"o2","wall_id":"w1","type":"gate","offset_mm":7315.2,"width_mm":1066.8,"height_mm":1676.4,"sill_mm":0.0}],"labels":[{"id":"l1","text":"30 × 40 plot","x":4572.0,"y":6096.0,"floor_id":"f1"}]}', 2)
) v(code, name, description, design_json, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM brisk.design_templates t WHERE t.code = v.code);
