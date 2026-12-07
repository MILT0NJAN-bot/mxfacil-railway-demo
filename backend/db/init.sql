-- =========================================
-- Schema completo mxfacil (incluye todas las migraciones)
-- =========================================

CREATE DATABASE IF NOT EXISTS mxfacil
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE mxfacil;

-- 1️⃣ USUARIOS Y DIRECCIONES
CREATE TABLE usuario (
  clave_literal TINYINT(1) NOT NULL DEFAULT 1,
  id             INT AUTO_INCREMENT PRIMARY KEY,
  nombre         VARCHAR(120)  NOT NULL,
  email          VARCHAR(180)  NOT NULL UNIQUE,
  email_hash     CHAR(64)      DEFAULT NULL,
  password_hash  VARCHAR(255)  DEFAULT NULL,
  telefono       VARCHAR(30),
  rol            ENUM('cliente','admin','vendedor') NOT NULL DEFAULT 'cliente',
  mfa_secret     TEXT          DEFAULT NULL,
  mfa_enabled    TINYINT(1)    NOT NULL DEFAULT 0,
  google_id      VARCHAR(255)  DEFAULT NULL UNIQUE,
  creado_en      TIMESTAMP     DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE INDEX idx_usuario_google_id ON usuario(google_id);

CREATE TABLE oauth_intercambio (
  codigo_hash CHAR(64) CHARACTER SET ascii PRIMARY KEY,
  usuario_id INT NOT NULL,
  reto CHAR(64) CHARACTER SET ascii NOT NULL,
  intentos TINYINT UNSIGNED NOT NULL DEFAULT 0,
  vence DATETIME NOT NULL,
  INDEX idx_oauth_vence (vence),
  FOREIGN KEY (usuario_id) REFERENCES usuario(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE direccion (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  usuario_id  INT NOT NULL,
  linea1      VARCHAR(160) NOT NULL,
  ciudad      VARCHAR(80)  NOT NULL,
  estado      VARCHAR(80)  NOT NULL,
  cp          VARCHAR(12)  NOT NULL,
  pais        VARCHAR(60)  NOT NULL DEFAULT 'México',
  es_principal TINYINT(1)  DEFAULT 0,
  FOREIGN KEY (usuario_id) REFERENCES usuario(id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

-- 2️⃣ PROVEEDORES Y CATÁLOGO DE PRODUCTOS
CREATE TABLE proveedor (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  usuario_id      INT UNIQUE,
  nombre          VARCHAR(150) NOT NULL,
  tipo            ENUM('local','dropshipping') DEFAULT 'local',
  contacto_email  VARCHAR(150),
  telefono        VARCHAR(30),
  rfc             VARCHAR(13)  DEFAULT NULL,
  verificado      ENUM('pendiente','aprobado','rechazado') NOT NULL DEFAULT 'pendiente',
  verificado_en   DATETIME     DEFAULT NULL,
  verificado_por  INT          DEFAULT NULL,
  motivo_rechazo  TEXT         DEFAULT NULL,
  FOREIGN KEY (usuario_id)     REFERENCES usuario(id) ON DELETE SET NULL  ON UPDATE CASCADE,
  FOREIGN KEY (verificado_por) REFERENCES usuario(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE categoria (
  id     INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL UNIQUE,
  tipo   ENUM('perecedero','no_perecedero') NOT NULL DEFAULT 'perecedero',
  en_catalogo TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB;

INSERT INTO categoria (nombre, tipo) VALUES
  ('Frutas y verduras',  'perecedero'),
  ('Granos y legumbres', 'no_perecedero'),
  ('Semillas',           'no_perecedero');

CREATE TABLE producto (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  proveedor_id INT NOT NULL,
  categoria_id INT NOT NULL,
  nombre       VARCHAR(150) NOT NULL,
  descripcion  TEXT,
  precio       DECIMAL(10,2) NOT NULL,
  presentacion VARCHAR(100)  DEFAULT NULL,
  activo       TINYINT(1)    DEFAULT 1,
  image_url    VARCHAR(500)  DEFAULT NULL,
  FOREIGN KEY (proveedor_id) REFERENCES proveedor(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY (categoria_id) REFERENCES categoria(id)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE inventario (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  producto_id INT NOT NULL UNIQUE,
  stock       INT NOT NULL DEFAULT 0,
  FOREIGN KEY (producto_id) REFERENCES producto(id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

-- 3️⃣ PEDIDOS + DETALLE
CREATE TABLE pedido (
  recibido_cliente_en DATETIME(3) DEFAULT NULL,
  id           INT AUTO_INCREMENT PRIMARY KEY,
  usuario_id   INT NOT NULL,
  direccion_id INT NOT NULL,
  fecha        DATETIME DEFAULT CURRENT_TIMESTAMP,
  estado       ENUM('esperando_pago','pendiente','en_proceso','enviado','entregado','cancelado') DEFAULT 'pendiente',
  total        DECIMAL(12,2) NOT NULL,
  subtotal     DECIMAL(12,2) NOT NULL DEFAULT 0,
  iva          DECIMAL(12,2) NOT NULL DEFAULT 0,
  comision     DECIMAL(12,2) NOT NULL DEFAULT 0,
  stock_reservado TINYINT(1) NOT NULL DEFAULT 0,
  reserva_vence_en DATETIME DEFAULT NULL,
  checkout_segundos INT UNSIGNED DEFAULT NULL,
  costo_variable DECIMAL(12,2) DEFAULT NULL,
  CONSTRAINT chk_pedido_costo_variable CHECK (costo_variable >= 0),
  KEY idx_reserva_vence (reserva_vence_en, id),
  KEY idx_pedido_fecha (fecha, id),
  direccion_entrega JSON DEFAULT NULL,
  clave_checkout VARCHAR(64) DEFAULT NULL,
  solicitud_hash CHAR(64) DEFAULT NULL,
  UNIQUE KEY uq_pedido_checkout (usuario_id, clave_checkout),
  FOREIGN KEY (usuario_id)   REFERENCES usuario(id)   ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY (direccion_id) REFERENCES direccion(id) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE pedido_item (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  pedido_id       INT NOT NULL,
  producto_id     INT NOT NULL,
  cantidad        INT NOT NULL,
  precio_unitario DECIMAL(12,2) NOT NULL,
  precio_base_unitario DECIMAL(12,2) DEFAULT NULL,
  proveedor_id INT DEFAULT NULL,
  iva_linea DECIMAL(12,2) DEFAULT NULL,
  FOREIGN KEY (proveedor_id) REFERENCES proveedor(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY (pedido_id)   REFERENCES pedido(id)   ON DELETE CASCADE   ON UPDATE CASCADE,
  FOREIGN KEY (producto_id) REFERENCES producto(id) ON DELETE RESTRICT  ON UPDATE CASCADE
) ENGINE=InnoDB;

-- 4️⃣ PAGOS Y ENVÍOS
CREATE TABLE pago (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  pedido_id  INT NOT NULL UNIQUE,
  metodo     ENUM('tarjeta','paypal','mercadopago','transferencia','contra_entrega','plataforma') NOT NULL,
  monto      DECIMAL(12,2) NOT NULL,
  estado     ENUM('pendiente','aprobado','rechazado','reembolsado') DEFAULT 'pendiente',
  referencia VARCHAR(100),
  referencia_reembolso VARCHAR(100) DEFAULT NULL,
  captura_solicitada TINYINT(1) NOT NULL DEFAULT 0,
  fecha      DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (pedido_id) REFERENCES pedido(id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS cotizacion_castores (
  id INT AUTO_INCREMENT PRIMARY KEY,
  comprador_id INT NOT NULL,
  metodo_pago ENUM('tarjeta','paypal','mercadopago','transferencia') NOT NULL,
  proveedor_id INT NOT NULL,
  direccion_id INT NOT NULL,
  solicitud CHAR(64) CHARACTER SET ascii UNIQUE,
  productos JSON NOT NULL,
  destino VARCHAR(180) NOT NULL,
  cp_destino CHAR(5) NOT NULL,
  comision_estimada DECIMAL(12,2) NOT NULL,
  valor_mercancia DECIMAL(12,2) NOT NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cp_origen CHAR(5) DEFAULT NULL,
  referencia VARCHAR(100) DEFAULT NULL,
  fuente ENUM('cotizador','envia','sandbox') DEFAULT NULL,
  embalaje JSON DEFAULT NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 0,
  servicio VARCHAR(100) DEFAULT NULL,
  vigencia DATE DEFAULT NULL,
  flete DECIMAL(12,2) DEFAULT NULL,
  otros_costos_estimados DECIMAL(12,2) DEFAULT NULL,
  motivo_rechazo VARCHAR(200) DEFAULT NULL,
  pedido_id INT DEFAULT NULL UNIQUE,
  transportista ENUM('Castores','FedEx','DHL','Flete externo') DEFAULT 'Castores',
  perecedero BOOLEAN NOT NULL DEFAULT FALSE,
  guia VARCHAR(40) DEFAULT NULL,
  rastreo_url VARCHAR(2048) DEFAULT NULL,
  guia_paqueteria VARCHAR(40) GENERATED ALWAYS AS (CASE WHEN transportista <> 'Flete externo' THEN guia END) VIRTUAL,
  UNIQUE KEY uq_transportista_guia (transportista,guia_paqueteria),
  canal_guia ENUM('castores','envia','sandbox','directo') DEFAULT NULL,
  costo_flete_real DECIMAL(12,2) DEFAULT NULL,
  recibido_por VARCHAR(100) DEFAULT NULL,
  acuse VARCHAR(150) DEFAULT NULL,
  confirmacion ENUM('comprador','administracion') DEFAULT NULL,
  confirmado_por INT DEFAULT NULL,
  incidencia VARCHAR(240) DEFAULT NULL,
  KEY idx_castores_proveedor (proveedor_id,pedido_id,id),
  FOREIGN KEY (comprador_id) REFERENCES usuario(id),
  FOREIGN KEY (confirmado_por) REFERENCES usuario(id) ON DELETE SET NULL,
  FOREIGN KEY (proveedor_id) REFERENCES proveedor(id),
  FOREIGN KEY (pedido_id) REFERENCES pedido(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS flete_domicilio (
  cotizacion_id INT PRIMARY KEY,
  estimado DECIMAL(12,2) DEFAULT NULL,
  fuente_estimado ENUM('historial','referencia') DEFAULT NULL,
  autorizado_hasta DECIMAL(12,2) DEFAULT NULL,
  importe_destino DECIMAL(12,2) DEFAULT NULL,
  FOREIGN KEY (cotizacion_id) REFERENCES cotizacion_castores(id)
) ENGINE=InnoDB;

CREATE TABLE envio (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  pedido_id       INT NOT NULL UNIQUE,
  transportista   VARCHAR(80),
  guia            VARCHAR(100),
  estado          ENUM('preparando','en_transito','entregado','incidencia') DEFAULT 'preparando',
  fecha_envio     DATETIME,
  fecha_entrega   DATETIME,
  FOREIGN KEY (pedido_id) REFERENCES pedido(id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

-- Aplicar una vez sobre la base existente. No modifica pedidos ni usuarios.
CREATE TABLE IF NOT EXISTS membresia (
  proveedor_id INT PRIMARY KEY,
  vence_en DATETIME(3) NOT NULL,
  FOREIGN KEY (proveedor_id) REFERENCES proveedor(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS membresia_compra (
  id CHAR(36) PRIMARY KEY,
  proveedor_id INT NOT NULL,
  monto_centavos INT NOT NULL,
  referencia VARCHAR(100) UNIQUE,
  estado ENUM('pendiente','aprobado') NOT NULL DEFAULT 'pendiente',
  creado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  aprobado_en DATETIME(3),
  vence_en DATETIME(3),
  INDEX idx_membresia_proveedor (proveedor_id, estado),
  FOREIGN KEY (proveedor_id) REFERENCES proveedor(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS membresia_evento (
  producto_id INT NOT NULL,
  sesion CHAR(36) NOT NULL,
  dia DATE NOT NULL,
  tipo ENUM('impresion','carrito') NOT NULL,
  PRIMARY KEY (producto_id, sesion, dia, tipo),
  FOREIGN KEY (producto_id) REFERENCES producto(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Reseñas por artículo de una compra pagada y entregada.
CREATE TABLE IF NOT EXISTS resena (
  id INT AUTO_INCREMENT PRIMARY KEY,
  pedido_item_id INT NOT NULL UNIQUE,
  producto_id INT NOT NULL,
  proveedor_id INT NOT NULL,
  calidad TINYINT UNSIGNED NOT NULL,
  servicio TINYINT UNSIGNED NOT NULL,
  comentario VARCHAR(1000) NOT NULL DEFAULT '',
  creado_en DATETIME(3) NOT NULL,
  CONSTRAINT chk_resena_calidad CHECK (calidad BETWEEN 1 AND 5),
  CONSTRAINT chk_resena_servicio CHECK (servicio BETWEEN 1 AND 5),
  INDEX idx_resena_producto (producto_id, id),
  INDEX idx_resena_proveedor (proveedor_id),
  FOREIGN KEY (pedido_item_id) REFERENCES pedido_item(id) ON DELETE RESTRICT,
  FOREIGN KEY (producto_id) REFERENCES producto(id) ON DELETE RESTRICT,
  FOREIGN KEY (proveedor_id) REFERENCES proveedor(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- Facturacion: migration 015
-- Aditiva y repetible: no rellena RFC, impuestos, certificados ni facturas históricas.
CREATE TABLE IF NOT EXISTS fiscal_emisor (
  id INT AUTO_INCREMENT PRIMARY KEY,
  proveedor_id INT NULL,
  clase ENUM('proveedor','plataforma') NOT NULL,
  rfc VARCHAR(13) NOT NULL,
  nombre VARCHAR(254) NOT NULL,
  regimen CHAR(3) NOT NULL,
  cp CHAR(5) NOT NULL,
  serie VARCHAR(20) NOT NULL,
  siguiente_folio INT UNSIGNED NOT NULL DEFAULT 1,
  entorno ENUM('test','live') NOT NULL DEFAULT 'test',
  organizacion VARCHAR(80) NOT NULL,
  secreto_ref VARCHAR(80) NOT NULL,
  habilitado BOOLEAN NOT NULL DEFAULT FALSE,
  revisado_por INT NOT NULL,
  actualizado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  ambito VARCHAR(80) GENERATED ALWAYS AS (CONCAT(clase,':',COALESCE(proveedor_id,0),':',entorno)) STORED,
  UNIQUE KEY uq_emisor_ambito (ambito),
  UNIQUE KEY uq_emisor_rfc_entorno (rfc,entorno),
  UNIQUE KEY uq_emisor_organizacion (organizacion,entorno),
  FOREIGN KEY (proveedor_id) REFERENCES proveedor(id) ON DELETE RESTRICT,
  FOREIGN KEY (revisado_por) REFERENCES usuario(id) ON DELETE RESTRICT,
  CHECK ((clase='proveedor' AND proveedor_id IS NOT NULL) OR (clase='plataforma' AND proveedor_id IS NULL))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS fiscal_perfil (
  usuario_id INT PRIMARY KEY,
  datos_cifrados MEDIUMTEXT NOT NULL,
  actualizado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (usuario_id) REFERENCES usuario(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS fiscal_producto (
  producto_id INT PRIMARY KEY,
  clave_producto CHAR(8) NOT NULL,
  clave_unidad VARCHAR(5) NOT NULL,
  tratamiento ENUM('IVA16','IVA0','EXENTO','NO_OBJETO') NOT NULL,
  revisado_por INT NOT NULL,
  actualizado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (producto_id) REFERENCES producto(id) ON DELETE RESTRICT,
  FOREIGN KEY (revisado_por) REFERENCES usuario(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS fiscal_partida_pedido (
  pedido_item_id INT PRIMARY KEY,
  clasificacion JSON NOT NULL,
  FOREIGN KEY (pedido_item_id) REFERENCES pedido_item(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS fiscal_factura (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  emisor_id INT NOT NULL,
  usuario_id INT NOT NULL,
  pedido_id INT NOT NULL,
  tipo ENUM('I','E','P') NOT NULL,
  origen ENUM('mercancia','comision','devolucion','pago','sustitucion') NOT NULL,
  origen_clave VARCHAR(150) NOT NULL,
  padre_id CHAR(36) CHARACTER SET ascii NULL,
  serie VARCHAR(20) NOT NULL,
  folio INT UNSIGNED NOT NULL,
  entorno ENUM('test','live') NOT NULL,
  organizacion VARCHAR(80) NOT NULL,
  secreto_ref VARCHAR(80) NOT NULL,
  estado ENUM('preparacion','pendiente','verificacion','timbrada','prueba','cancelacion_pendiente','cancelada','error') NOT NULL DEFAULT 'preparacion',
  metodo ENUM('PUE','PPD') NULL,
  total DECIMAL(16,2) NOT NULL,
  snapshot_cifrado MEDIUMTEXT NOT NULL,
  solicitud_hash CHAR(64) NOT NULL,
  pac_id VARCHAR(80) NULL,
  uuid CHAR(36) CHARACTER SET ascii NULL,
  timbrado_en VARCHAR(40) NULL,
  cancelacion_estado VARCHAR(20) NULL,
  error_codigo VARCHAR(80) NULL,
  intentos INT UNSIGNED NOT NULL DEFAULT 0,
  siguiente_consulta DATETIME(3) NULL,
  bloqueo_hasta DATETIME(3) NULL,
  bloqueo_token CHAR(36) CHARACTER SET ascii NULL,
  enviado_en DATETIME(3) NULL,
  creado_por INT NOT NULL,
  creado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  actualizado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_fiscal_origen (emisor_id,entorno,origen_clave),
  UNIQUE KEY uq_fiscal_folio (emisor_id,serie,folio),
  UNIQUE KEY uq_fiscal_uuid (uuid,entorno),
  UNIQUE KEY uq_fiscal_pac (organizacion,entorno,pac_id),
  KEY idx_fiscal_usuario (usuario_id,creado_en),
  KEY idx_fiscal_pedido (pedido_id),
  KEY idx_fiscal_worker (estado,siguiente_consulta,bloqueo_hasta),
  FOREIGN KEY (emisor_id) REFERENCES fiscal_emisor(id) ON DELETE RESTRICT,
  FOREIGN KEY (usuario_id) REFERENCES usuario(id) ON DELETE RESTRICT,
  FOREIGN KEY (pedido_id) REFERENCES pedido(id) ON DELETE RESTRICT,
  FOREIGN KEY (padre_id) REFERENCES fiscal_factura(id) ON DELETE RESTRICT,
  FOREIGN KEY (creado_por) REFERENCES usuario(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- Snapshot completo cifra conceptos, impuestos, relaciones y receptor. No duplica PII en índices.
CREATE TABLE IF NOT EXISTS fiscal_archivo (
  factura_id CHAR(36) CHARACTER SET ascii NOT NULL,
  formato ENUM('xml','pdf','acuse') NOT NULL,
  contenido_cifrado MEDIUMTEXT NOT NULL,
  sha256 CHAR(64) NOT NULL,
  creado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (factura_id,formato),
  FOREIGN KEY (factura_id) REFERENCES fiscal_factura(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS fiscal_evento (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  factura_id CHAR(36) CHARACTER SET ascii NULL,
  actor_id INT NULL,
  accion VARCHAR(50) NOT NULL,
  estado VARCHAR(30) NULL,
  codigo VARCHAR(80) NULL,
  datos_cifrados MEDIUMTEXT NULL,
  creado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_fiscal_historial (factura_id,id),
  FOREIGN KEY (factura_id) REFERENCES fiscal_factura(id) ON DELETE RESTRICT,
  FOREIGN KEY (actor_id) REFERENCES usuario(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS fiscal_cobro (
  id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  factura_id CHAR(36) CHARACTER SET ascii NOT NULL,
  complemento_id CHAR(36) CHARACTER SET ascii NULL UNIQUE,
  referencia_hash CHAR(64) NOT NULL,
  referencia_cifrada TEXT NOT NULL,
  monto DECIMAL(16,2) NOT NULL,
  forma CHAR(2) NOT NULL,
  fecha VARCHAR(40) NOT NULL,
  parcialidad INT UNSIGNED NOT NULL,
  saldo_anterior DECIMAL(16,2) NOT NULL,
  registrado_por INT NOT NULL,
  UNIQUE KEY uq_cobro_referencia (factura_id,referencia_hash),
  UNIQUE KEY uq_cobro_parcialidad (factura_id,parcialidad),
  FOREIGN KEY (factura_id) REFERENCES fiscal_factura(id) ON DELETE RESTRICT,
  FOREIGN KEY (complemento_id) REFERENCES fiscal_factura(id) ON DELETE RESTRICT,
  FOREIGN KEY (registrado_por) REFERENCES usuario(id) ON DELETE RESTRICT,
  CHECK (monto>0 AND monto<=saldo_anterior)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS fiscal_cancelacion (
  factura_id CHAR(36) CHARACTER SET ascii PRIMARY KEY,
  motivo CHAR(2) NOT NULL,
  sustituto_id CHAR(36) CHARACTER SET ascii NULL,
  evidencia_cifrada TEXT NOT NULL,
  solicitado_por INT NOT NULL,
  solicitado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (factura_id) REFERENCES fiscal_factura(id) ON DELETE RESTRICT,
  FOREIGN KEY (sustituto_id) REFERENCES fiscal_factura(id) ON DELETE RESTRICT,
  FOREIGN KEY (solicitado_por) REFERENCES usuario(id) ON DELETE RESTRICT
) ENGINE=InnoDB;
