-- Ejecutar con el cliente mysql sobre la base seleccionada después de 014.
DROP PROCEDURE IF EXISTS migrar_016_flete_externo;
DELIMITER $$
CREATE PROCEDURE migrar_016_flete_externo()
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE()
    AND table_name='cotizacion_castores' AND column_name='rastreo_url') THEN
    ALTER TABLE cotizacion_castores
      MODIFY transportista ENUM('Castores','FedEx','DHL','Flete externo') DEFAULT 'Castores',
      ADD rastreo_url VARCHAR(2048) DEFAULT NULL,
      ADD guia_paqueteria VARCHAR(40) GENERATED ALWAYS AS (CASE WHEN transportista <> 'Flete externo' THEN guia END) VIRTUAL,
      DROP INDEX uq_transportista_guia,
      ADD UNIQUE KEY uq_transportista_guia (transportista,guia_paqueteria);
  END IF;
END$$
DELIMITER ;
CALL migrar_016_flete_externo();
DROP PROCEDURE migrar_016_flete_externo;
