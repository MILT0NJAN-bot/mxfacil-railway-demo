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
