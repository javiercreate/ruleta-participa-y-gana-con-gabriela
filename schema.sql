-- Esquema de la base D1 de Gana con Gabriela.
-- La app también crea estas tablas, siembra los 1000 números y los premios
-- iniciales automáticamente en el primer arranque, así que aplicar este
-- archivo es opcional.

CREATE TABLE IF NOT EXISTS config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS prizes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN (
    'numero_gratis','numero_extra','descuento_numero',
    'producto_ropa','producto_cuidado','credito_hogar',
    'ronda','nada'
  )),
  peso REAL NOT NULL DEFAULT 0,
  tope_diario INTEGER,
  activo INTEGER NOT NULL DEFAULT 1,
  orden INTEGER NOT NULL DEFAULT 0,
  actualizado_en TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS participants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  telefono TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  creado_en TEXT NOT NULL,
  ultima_visita TEXT NOT NULL,
  giros_disponibles INTEGER NOT NULL DEFAULT 0,
  giros_totales INTEGER NOT NULL DEFAULT 0,
  premios_ganados INTEGER NOT NULL DEFAULT 0,
  premio_bueno_en TEXT
);

CREATE TABLE IF NOT EXISTS numbers (
  numero INTEGER PRIMARY KEY,
  estado TEXT NOT NULL DEFAULT 'libre' CHECK (estado IN ('libre','apartado','vendido')),
  participant_id INTEGER,
  nombre TEXT NOT NULL DEFAULT '',
  telefono TEXT NOT NULL DEFAULT '',
  apartado_en TEXT,
  expira_en TEXT,
  vendido_en TEXT,
  origen TEXT NOT NULL DEFAULT 'app'
);

CREATE TABLE IF NOT EXISTS spins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  participant_id INTEGER NOT NULL,
  dia TEXT NOT NULL,
  prize_id INTEGER,
  prize_nombre TEXT NOT NULL,
  prize_tipo TEXT NOT NULL,
  otorgado INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_spins_dia ON spins (dia);
CREATE INDEX IF NOT EXISTS idx_spins_participant ON spins (participant_id);
CREATE INDEX IF NOT EXISTS idx_numbers_estado ON numbers (estado);
CREATE INDEX IF NOT EXISTS idx_numbers_participant ON numbers (participant_id);
