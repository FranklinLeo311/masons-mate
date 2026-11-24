/* Mason's Mate - database objects (PostgreSQL, schema brisk).
   Safe to run more than once: every object is created only when it is missing. Nothing outside schema brisk is touched
   except the helper function public.sysutcdatetime().
   All lengths are stored in millimetres, volumes in cubic metres, weights in kilograms. The UI converts to imperial.
   Flag columns (is_*) are SMALLINT 0/1; the API turns them into true/false. */
CREATE SCHEMA IF NOT EXISTS brisk;

CREATE OR REPLACE FUNCTION public.sysutcdatetime() RETURNS timestamp
LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'utc') $$;

/* ---------------------------------------------------------------- users, settings, pick lists */
CREATE TABLE IF NOT EXISTS brisk.users (
    id             SERIAL PRIMARY KEY,
    email          VARCHAR(200) NOT NULL CONSTRAINT uq_brisk_users_email UNIQUE,
    full_name      VARCHAR(200) NOT NULL,
    password_hash  VARCHAR(100) NOT NULL,
    role           VARCHAR(30)  NOT NULL,          -- admin | estimator | viewer
    is_active      SMALLINT NOT NULL DEFAULT 1,
    last_login_at  TIMESTAMP NULL,
    created_at     TIMESTAMP NOT NULL DEFAULT sysutcdatetime()
);
/* Business-editable settings (Settings screen). Secrets stay in environment variables. */
CREATE TABLE IF NOT EXISTS brisk.app_settings (
    setting_key    VARCHAR(100) NOT NULL PRIMARY KEY,
    setting_value  TEXT NULL,
    category       VARCHAR(50)  NOT NULL,
    label          VARCHAR(200) NOT NULL,
    data_type      VARCHAR(20)  NOT NULL DEFAULT 'text',   -- text | number | boolean | select
    options        VARCHAR(500) NULL,                      -- comma list for data_type = select
    description    VARCHAR(500) NULL,
    sort_order     INT NOT NULL DEFAULT 0,
    updated_at     TIMESTAMP NOT NULL DEFAULT sysutcdatetime()
);
/* Generic pick lists: project_status, estimate_status, bond_pattern, paver_pattern, opening_type, wall_kind, concrete_shape */
CREATE TABLE IF NOT EXISTS brisk.lookups (
    id           SERIAL PRIMARY KEY,
    lookup_type  VARCHAR(60)  NOT NULL,
    code         VARCHAR(100) NOT NULL,
    name         VARCHAR(200) NOT NULL,
    value_number DECIMAL(18,4) NULL,               -- e.g. waste % of a paver pattern
    color        VARCHAR(20)  NULL,                -- status tag colour
    sort_order   INT NOT NULL DEFAULT 0,
    is_active    SMALLINT NOT NULL DEFAULT 1,
    CONSTRAINT uq_brisk_lookups UNIQUE (lookup_type, code)
);

/* ---------------------------------------------------------------- catalog */
/* Bricks, blocks and pavers. Masons add their own sizes here (is_system = 0). */
CREATE TABLE IF NOT EXISTS brisk.unit_types (
    id              SERIAL PRIMARY KEY,
    code            VARCHAR(60)  NOT NULL CONSTRAINT uq_brisk_unit_types_code UNIQUE,
    name            VARCHAR(200) NOT NULL,
    category        VARCHAR(20)  NOT NULL,          -- brick | block | paver
    region          VARCHAR(40)  NULL,              -- US | UK/EU | India | Custom
    length_mm       DECIMAL(9,2) NOT NULL,
    height_mm       DECIMAL(9,2) NOT NULL,          -- for pavers: width
    depth_mm        DECIMAL(9,2) NOT NULL,          -- bed depth (pavers: thickness)
    joint_mm        DECIMAL(9,2) NOT NULL DEFAULT 10,
    core_void_pct   DECIMAL(5,2) NOT NULL DEFAULT 0,   -- hollow block cores (grout fill)
    weight_kg       DECIMAL(9,3) NULL,
    color_hex       VARCHAR(9)   NOT NULL DEFAULT '#A9472E',   -- face colour in the 3D view
    price_each      DECIMAL(12,4) NOT NULL DEFAULT 0,
    units_per_day   INT NULL,                       -- mason productivity; NULL = setting labor.<category>_per_day
    is_system       SMALLINT NOT NULL DEFAULT 0,
    is_active       SMALLINT NOT NULL DEFAULT 1,
    sort_order      INT NOT NULL DEFAULT 100,
    created_by      INT NULL,
    created_at      TIMESTAMP NOT NULL DEFAULT sysutcdatetime(),
    updated_at      TIMESTAMP NOT NULL DEFAULT sysutcdatetime()
);
/* Mortar types with ASTM C270 cement : lime : sand proportions by volume */
CREATE TABLE IF NOT EXISTS brisk.mortar_types (
    code            VARCHAR(10)  NOT NULL PRIMARY KEY,   -- M | S | N | O
    cement_parts    DECIMAL(6,3) NOT NULL,
    lime_parts      DECIMAL(6,3) NOT NULL,
    sand_parts      DECIMAL(6,3) NOT NULL,
    strength_psi    INT NOT NULL,
    strength_mpa    DECIMAL(6,2) NOT NULL,
    use_text        VARCHAR(500) NOT NULL,
    sort_order      INT NOT NULL DEFAULT 0,
    is_active       SMALLINT NOT NULL DEFAULT 1
);
/* Price book: every non-unit material and labour item. unit_code is the unit the price is quoted in;
   take-off quantities (SI) are converted into it (see app/common/units.py). */
CREATE TABLE IF NOT EXISTS brisk.materials (
    id          SERIAL PRIMARY KEY,
    code        VARCHAR(60)  NOT NULL CONSTRAINT uq_brisk_materials_code UNIQUE,
    name        VARCHAR(200) NOT NULL,
    category    VARCHAR(40)  NOT NULL,              -- mortar | concrete | steel | aggregate | accessory | paving | labor
    unit_code   VARCHAR(10)  NOT NULL,              -- ea | bag | m3 | yd3 | t | ton | m | ft | m2 | ft2 | day | hr
    price       DECIMAL(12,4) NOT NULL DEFAULT 0,
    bag_kg      DECIMAL(9,3) NULL,                  -- bag weight for bagged products (yield maths)
    piece_mm    DECIMAL(9,1) NULL,                  -- stock length for products sold by the piece (rebar, ladder wire)
    is_active   SMALLINT NOT NULL DEFAULT 1,
    sort_order  INT NOT NULL DEFAULT 100,
    updated_at  TIMESTAMP NOT NULL DEFAULT sysutcdatetime()
);

/* ---------------------------------------------------------------- jobs */
CREATE TABLE IF NOT EXISTS brisk.projects (
    id             SERIAL PRIMARY KEY,
    public_id      VARCHAR(36) NOT NULL DEFAULT gen_random_uuid()::text CONSTRAINT uq_brisk_projects_public UNIQUE,
    name           VARCHAR(200) NOT NULL,
    client_name    VARCHAR(200) NULL,
    client_phone   VARCHAR(50)  NULL,
    client_email   VARCHAR(200) NULL,
    site_address   VARCHAR(400) NULL,
    status_code    VARCHAR(40)  NOT NULL DEFAULT 'lead',
    start_date     DATE NULL,
    notes          TEXT NULL,
    created_by     INT NULL,
    created_at     TIMESTAMP NOT NULL DEFAULT sysutcdatetime(),
    updated_at     TIMESTAMP NOT NULL DEFAULT sysutcdatetime(),
    is_archived    SMALLINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_brisk_projects_status ON brisk.projects (is_archived, status_code, updated_at DESC);
/* Saved calculator runs (inputs + the results the server computed) */
CREATE TABLE IF NOT EXISTS brisk.takeoffs (
    id            SERIAL PRIMARY KEY,
    public_id     VARCHAR(36) NOT NULL DEFAULT gen_random_uuid()::text CONSTRAINT uq_brisk_takeoffs_public UNIQUE,
    project_id    INT NULL CONSTRAINT fk_brisk_takeoffs_project REFERENCES brisk.projects(id),
    tool          VARCHAR(30)  NOT NULL,           -- wall | concrete | mortar | coursing | pavers
    title         VARCHAR(200) NOT NULL,
    inputs_json   TEXT NOT NULL,
    results_json  TEXT NOT NULL,
    created_by    INT NULL,
    created_at    TIMESTAMP NOT NULL DEFAULT sysutcdatetime(),
    is_archived   SMALLINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_brisk_takeoffs_project ON brisk.takeoffs (project_id, is_archived, created_at DESC);
/* Home / wall designs drawn in the plan editor (walls, openings, labels as JSON, all in mm) */
CREATE TABLE IF NOT EXISTS brisk.home_designs (
    id            SERIAL PRIMARY KEY,
    public_id     VARCHAR(36) NOT NULL DEFAULT gen_random_uuid()::text CONSTRAINT uq_brisk_designs_public UNIQUE,
    project_id    INT NULL CONSTRAINT fk_brisk_designs_project REFERENCES brisk.projects(id),
    name          VARCHAR(200) NOT NULL,
    design_json   TEXT NOT NULL,
    wall_count    INT NOT NULL DEFAULT 0,
    unit_count    INT NOT NULL DEFAULT 0,          -- bricks/blocks to order at last save
    created_by    INT NULL,
    created_at    TIMESTAMP NOT NULL DEFAULT sysutcdatetime(),
    updated_at    TIMESTAMP NOT NULL DEFAULT sysutcdatetime(),
    is_archived   SMALLINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_brisk_designs_project ON brisk.home_designs (is_archived, project_id, updated_at DESC);
/* Starter designs offered by "New design" */
CREATE TABLE IF NOT EXISTS brisk.design_templates (
    code         VARCHAR(60)  NOT NULL PRIMARY KEY,
    name         VARCHAR(200) NOT NULL,
    description  VARCHAR(500) NULL,
    design_json  TEXT NOT NULL,
    sort_order   INT NOT NULL DEFAULT 0,
    is_active    SMALLINT NOT NULL DEFAULT 1
);
/* Ready-made rooms for the designer's room library: a rectangle with its door and windows (sizes in mm).
   door_json = {"side","offset_mm","width_mm","height_mm"}; windows_json = [{"side","offset_mm","width_mm","height_mm","sill_mm"}] */
CREATE TABLE IF NOT EXISTS brisk.room_presets (
    code          VARCHAR(60)  NOT NULL PRIMARY KEY,
    name          VARCHAR(200) NOT NULL,
    category      VARCHAR(40)  NOT NULL,           -- sleeping | bathroom | living | kitchen | service | outdoor
    width_mm      DECIMAL(9,1) NOT NULL,
    depth_mm      DECIMAL(9,1) NOT NULL,
    wall_kind     VARCHAR(20)  NOT NULL DEFAULT 'interior',
    door_json     VARCHAR(400) NULL,
    windows_json  VARCHAR(2000) NOT NULL DEFAULT '[]',
    sort_order    INT NOT NULL DEFAULT 0,
    is_active     SMALLINT NOT NULL DEFAULT 1
);

/* ---------------------------------------------------------------- estimates */
CREATE TABLE IF NOT EXISTS brisk.estimates (
    id               SERIAL PRIMARY KEY,
    public_id        VARCHAR(36) NOT NULL DEFAULT gen_random_uuid()::text CONSTRAINT uq_brisk_estimates_public UNIQUE,
    estimate_number  VARCHAR(30)  NOT NULL CONSTRAINT uq_brisk_estimates_number UNIQUE,
    project_id       INT NULL CONSTRAINT fk_brisk_estimates_project REFERENCES brisk.projects(id),
    title            VARCHAR(200) NOT NULL,
    client_name      VARCHAR(200) NULL,
    estimate_date    DATE NOT NULL DEFAULT CAST(sysutcdatetime() AS DATE),
    valid_until      DATE NULL,
    currency         VARCHAR(5)   NOT NULL DEFAULT '$',
    markup_pct       DECIMAL(7,3) NOT NULL DEFAULT 0,
    tax_pct          DECIMAL(7,3) NOT NULL DEFAULT 0,
    status_code      VARCHAR(40)  NOT NULL DEFAULT 'draft',
    notes            TEXT NULL,
    total_amount     DECIMAL(14,2) NOT NULL DEFAULT 0,   -- cached grand total for lists
    created_by       INT NULL,
    created_at       TIMESTAMP NOT NULL DEFAULT sysutcdatetime(),
    updated_at       TIMESTAMP NOT NULL DEFAULT sysutcdatetime(),
    is_archived      SMALLINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_brisk_estimates_project ON brisk.estimates (is_archived, project_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS brisk.estimate_lines (
    id             SERIAL PRIMARY KEY,
    estimate_id    INT NOT NULL CONSTRAINT fk_brisk_lines_estimate REFERENCES brisk.estimates(id),
    sort_order     INT NOT NULL DEFAULT 0,
    item_code      VARCHAR(60)  NULL,              -- materials.code or unit_types.code; NULL for typed lines
    description    VARCHAR(400) NOT NULL,
    quantity       DECIMAL(14,3) NOT NULL DEFAULT 0,
    unit_code      VARCHAR(10)  NOT NULL DEFAULT 'ea',
    unit_price     DECIMAL(12,4) NOT NULL DEFAULT 0,
    source         VARCHAR(30)  NOT NULL DEFAULT 'manual',   -- manual | wall | concrete | pavers | design
    is_active      SMALLINT NOT NULL DEFAULT 1,
    created_at     TIMESTAMP NOT NULL DEFAULT sysutcdatetime()
);
CREATE INDEX IF NOT EXISTS ix_brisk_lines_estimate ON brisk.estimate_lines (estimate_id, is_active, sort_order);

/* ---------------------------------------------------------------- audit */
CREATE TABLE IF NOT EXISTS brisk.audit_log (
    id           BIGSERIAL PRIMARY KEY,
    user_id      INT NULL,
    action       VARCHAR(60)  NOT NULL,
    entity       VARCHAR(60)  NULL,
    entity_id    VARCHAR(60)  NULL,
    detail_json  TEXT NULL,
    created_at   TIMESTAMP NOT NULL DEFAULT sysutcdatetime()
);
