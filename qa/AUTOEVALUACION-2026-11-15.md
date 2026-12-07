# Autoevaluación de Comercio Fácil México

**Desafío Inversionista TIC · Corte: 15 de noviembre de 2026, México**

Evaluación basada en la consigna compartida, el código local, la documentación y las pruebas ejecutadas durante esta revisión. La versión de referencia es el commit `b1147e2`. No se proporcionaron la rúbrica detallada, los formatos completos «99 Bitácora del Director de TIC» y «999 Reporte Ejecutivo», las otras empresas participantes ni sus precios de inversión.

## Dictamen

**Comercio Fácil México cuenta con evidencia suficiente para presentarse como un prototipo académico funcional. Su viabilidad comercial está parcialmente sustentada y todavía no está demostrada con operación real.**

La propuesta conecta proveedores de productos agrícolas al mayoreo con pequeños comercios. El proyecto implementa catálogo, cuentas por rol, productos, inventario, pedidos, pagos, seguimiento de envíos, reseñas y membresía Pro. Las pruebas actuales respaldan comportamientos concretos, incluyendo permisos, reservas de inventario, reintentos de compra y conciliación de pagos simulados.

La principal brecha para defender una inversión es demostrar quién lo usaría, qué mejora frente al proceso actual y cuánto deja cada operación después de todos sus costos. La documentación del piloto reconoce que todavía se requieren participantes y actividad real. Los términos de uso identifican expresamente el entorno como una demostración académica.

Esto permite una presentación sustentada en evidencias, aunque no acredita todavía rentabilidad, escala comercial ni el cumplimiento completo de los entregables individuales del desafío. La consigna no exige explícitamente que el proyecto ya tenga ventas reales; su ausencia limita la solidez de la tesis de inversión y debe explicarse.

## Correspondencia con lo que pide la actividad

Los estados siguientes son un diagnóstico cualitativo; no constituyen una calificación oficial.

| Lo solicitado | Estado al corte | Sustento y trabajo pendiente |
|---|---|---|
| Identificar evidencias y distinguir una solución funcional de una promesa | Hay evidencia técnica | Código, pruebas y recorridos históricos documentados. Mostrar un pedido y su movimiento de inventario durante la exposición. |
| Valorar tecnología | Sustentado para el prototipo | Interfaz React, API Express y base MySQL; controles por rol y pruebas automatizadas. Falta acreditar comportamiento bajo carga y operación del entorno de despliegue. |
| Valorar viabilidad | Parcial | Existe un flujo implementado y un modelo de ingresos planteado. No se encontró en los materiales revisados un piloto comercial concluido, costos completos ni punto de equilibrio sustentado. |
| Identificar oportunidades | Parcial | Especialización agrícola, gestión para proveedores, trazabilidad y métricas. Falta comprobar necesidad, disposición a pagar y ventaja frente a las alternativas que ya usan los comercios. |
| Identificar riesgos | Sustentado, con pendientes | Se documentan riesgos de pagos, reservas, logística y costos. Es necesario presentarlos con su impacto, responsable y medida de control. |
| Defender cada inversión o rechazo | Pendiente del ejercicio | La defensa requiere comparar las otras empresas y relacionar cada decisión con evidencias, riesgos y alternativas. Esta autoevaluación aporta un diagnóstico del propio proyecto. |
| Preparar la «99 Bitácora del Director de TIC» | No acreditado con lo revisado | No se recibió el formato ni una bitácora completada de todas las presentaciones. Los documentos de pruebas no demuestran por sí solos este requisito. |
| Entregar el «999 Reporte Ejecutivo» | No acreditado con lo revisado | Falta el reporte de la cartera elegida, sus montos y sus justificaciones conforme al formato del docente. |
| Distribuir $100,000 ficticios sin invertir en la propia empresa | Por realizar o comprobar | Registrar las inversiones en las otras empresas y verificar que sumen $100,000. No asignar capital propio a Comercio Fácil México. |
| Registrar antes de conocer precios finales y respetar el cierre | Por realizar o comprobar | Conservar el registro y su fecha. No modificar la distribución después del cierre. |

**El 60 % evalúa el rendimiento de las decisiones de inversión del participante, considerando sus oportunidades disponibles; el 40 % evalúa la calidad de su justificación.** Estos porcentajes no equivalen a «60 % de programación y 40 % de documentación del proyecto». No se puede calcular la calificación, el rendimiento relativo ni el ranking con la información disponible; falta también el método exacto de normalización del docente.

## Evidencia técnica comprobada hoy

| Comprobación ejecutada | Resultado |
|---|---|
| `npm.cmd --prefix backend test` | 53 de 53 pruebas aprobadas. MySQL local aislado en el puerto 3318, bases aleatorias y datos ficticios. |
| `npm.cmd --prefix frontend test -- --maxWorkers=2` | 81 de 81 pruebas aprobadas en 17 archivos. |
| `npm.cmd --prefix frontend run lint` | Terminó sin errores, código de salida 0. |
| `npm.cmd --prefix frontend run build` | Compilación completada, código de salida 0. |

La primera ejecución del frontend con el paralelismo predeterminado quedó incompleta: aprobó nueve pruebas y reportó 15 errores de inicio de procesos por tiempo de espera. La repetición con dos procesos completó toda la suite sin errores. No fue necesario modificar el código de la aplicación.

Las pruebas respaldan especialmente:

- **Compra e inventario:** importes calculados por el servidor, protección de la última unidad, reposiciones concurrentes, reservas y prevención de pedidos duplicados al reintentar.
- **Separación de usuarios:** controles para clientes, vendedores y administradores; restricciones sobre productos, pedidos y domicilios ajenos.
- **Pagos y estados:** comprobación de referencias, importes, monedas y firmas; tratamiento de pagos pendientes, cobros tardíos, cancelaciones y reembolsos mediante escenarios simulados.
- **Logística:** registro del flete, autorización del comprador, guía y recepción; escenarios de Castores, FedEx y DHL. Esto no demuestra un convenio comercial ni una entrega física real.
- **Reseñas y Pro:** reseñas vinculadas a compras que cumplen los requisitos y activación, vencimiento y renovación de la membresía de prueba.
- **Medición:** tiempos de compra, recurrencia, comisiones y costos del piloto; un costo desconocido no se convierte automáticamente en cero.

**Alcance de la evidencia:** las pasarelas y servicios externos se simulan en las suites. Los resultados no certifican seguridad integral, disponibilidad pública, capacidad bajo carga ni rentabilidad. En esta revisión no se repitió un recorrido completo en navegador ni se hicieron cobros, envíos o accesos externos reales. Las capturas y recorridos de `qa/AUDITORIA.md` y `qa/LOGISTICA.md` son antecedentes, no pruebas nuevas de esta fecha.

## Evaluación del modelo de ingresos

El código añade un 2 % al precio base del proveedor, con redondeo por unidad. También implementa una membresía Pro de 30 días, con precio predeterminado configurable de **$199 MXN** y pago único de prueba, sin renovación automática. La membresía exige Stripe de prueba y rechaza confirmaciones de pagos en modo real.

El siguiente ejemplo reproduce la regla del prototipo y los datos ficticios documentados; no representa una venta real ni una recomendación fiscal:

| Concepto | Importe |
|---|---:|
| Mercancía a precio base | $350.00 |
| Comisión de la plataforma | $7.00 |
| Subtotal | $357.00 |
| IVA calculado por el prototipo | $57.12 |
| Total de mercancía mostrado al comprador | $414.12 |
| Costo variable ficticio del ejemplo | $2.50 |
| Margen de contribución del ejemplo | $4.50 |

La plataforma no gana $414.12 por esa compra. En este ejemplo obtiene $7 de comisión antes de sus costos; con $2.50 de costo variable quedan $4.50 antes de costos fijos. Con costos variables mayores a $7, esa operación tendría contribución negativa. El flete de los nuevos pedidos a domicilio se registra por separado y se paga directamente al transportista.

Para defender sostenibilidad faltan importes comprobables de cobro por pasarela, soporte, incidencias, devoluciones, infraestructura, mantenimiento y captación de clientes, así como definir qué parte asume cada costo. También falta validar que los proveedores pagarían Pro y renovarían. El piloto mide parte de estos conceptos, pero tener el instrumento de medición no equivale a contar con resultados.

## Riesgos y prioridades

| Prioridad | Brecha o riesgo | Acción y evidencia de cierre |
|---|---|---|
| Alta | Demanda y ventaja competitiva sin validar | Entrevistar proveedores y comercios, observar su proceso habitual y comparar tiempo, errores y disposición a usar la plataforma. Conservar respuestas y resultados, sin inventar testimonios. |
| Alta | Margen insuficiente por operación | Completar costos por pedido y costos fijos; presentar escenarios con supuestos explícitos y calcular el volumen necesario para cubrirlos. |
| Alta | Integraciones externas verificadas solo parcialmente | Cerrar recorridos completos en entornos sandbox de los métodos que se mostrarán, incluyendo notificación y conciliación. Documentar qué parte sigue simulada. |
| Alta | Operación logística y perecederos | Confirmar aceptación de producto, empaque, ruta, servicio, tiempos y responsabilidades con el transportista antes de un piloto operativo real. El registro de una guía de prueba no acredita cadena de frío. |
| Alta para uso real | Documentos y reglas comerciales todavía de demostración | Completar responsable y canal de privacidad, políticas operativas y definición fiscal antes de operar con datos y transacciones reales. El propio proyecto declara estos pendientes. |
| Media | Información del proyecto desactualizada | Alinear README, presentación y demostración. El README describe React 18 y el vendedor como ampliación futura, aunque las dependencias y funciones actuales ya cambiaron. |
| Media | Preparación operativa no acreditada | Documentar despliegue, monitoreo, respaldo y restauración; comprobar el recorrido completo en el entorno que se usará para presentar. No se verificó todo esto en esta revisión. |

Antes de la exposición conviene priorizar tres entregables concretos:

1. **Demostración breve:** cliente crea pedido, cambia inventario, vendedor consulta su venta, administración registra el pago de prueba y se muestra el seguimiento. Identificar qué pasos son manuales o simulados.
2. **Una página de negocio:** usuario objetivo, problema observado, valor esperado, comisión, membresía, costo por operación y principales supuestos pendientes.
3. **Un plan de validación:** retomar la propuesta documentada de dos proveedores y cinco tiendas durante dos semanas; definir responsables, métricas y criterio de éxito antes de iniciar. Puede comenzar con pruebas de uso observadas y transacciones ficticias; la operación comercial requiere cerrar sus pendientes específicos.

Para el ejercicio de inversionista, registrar durante cada presentación: empresa, problema, evidencia observada, tecnología, viabilidad, riesgos, duda pendiente, decisión y monto. Adaptar esos campos al formato oficial de la Bitácora y usar los registros para justificar tanto inversiones como rechazos en el Reporte Ejecutivo.

## Texto de autoevaluación para adaptar a la entrega

> Al 15 de noviembre de 2026, evaluamos Comercio Fácil México como un prototipo funcional de intermediación entre proveedores agrícolas y pequeños comercios. Contamos con catálogo, gestión por roles, inventario, pedidos, pagos de prueba, seguimiento de envíos, reseñas y membresía Pro. La revisión actual aprobó 53 pruebas del backend y 81 del frontend, además de la revisión de código y la compilación. Esta evidencia respalda el funcionamiento de los escenarios comprobados.
>
> Nuestras principales fortalezas son la integración del proceso de compra, el control de existencias, la separación de permisos y la trazabilidad de pedidos y cobros. También disponemos de herramientas para registrar costos, tiempos y recurrencia durante un piloto. El modelo plantea ingresos por comisión y membresía; todavía debemos comprobar que estos ingresos cubren los costos y que los usuarios están dispuestos a utilizar y pagar por la solución.
>
> Reconocemos como pendientes la validación con comercios, la comparación con sus alternativas actuales, los costos completos y el cierre de las integraciones y condiciones necesarias para operar comercialmente. Por ello, consideramos que el proyecto tiene bases técnicas para defender una propuesta de validación por etapas. Su presentación debe reconocer estos límites y acompañarse de evidencia y metas medibles.
>
> Frente al Desafío Inversionista TIC, podemos demostrar capacidad de análisis técnico e identificación de riesgos. El cumplimiento total también requiere observar las otras empresas, completar la Bitácora, distribuir los $100,000 ficticios sin invertir en nuestra propia empresa y sustentar las decisiones en el Reporte Ejecutivo. El rendimiento y la calificación final solo podrán evaluarse con los resultados y reglas del ejercicio.

## Fuentes del proyecto

- `README.md`: propósito y alcance declarado; algunas descripciones requieren actualización.
- `frontend/package.json` y `backend/package.json`: tecnologías y comandos actuales.
- `frontend/src/App.jsx`: rutas y separación de funciones por rol.
- `backend/src/controllers/pedido.controller.js` y `backend/src/utils/money.js`: pedido, reservas, reintentos y cálculo de precios.
- `backend/src/controllers/piloto.controller.js` y `qa/PILOTO.md`: indicadores, costos, ejemplo económico y piloto pendiente.
- `backend/src/services/membresia.service.js` y `backend/src/controllers/membresia.controller.js`: precio predeterminado, vigencia y restricción al modo de prueba.
- `qa/LOGISTICA.md`: alcance logístico, pasos manuales y antecedentes de verificación.
- `frontend/src/pages/Terminos.jsx` y `frontend/src/pages/Privacidad.jsx`: alcance académico y pendientes declarados para uso real.
- `backend/test/` y `frontend/src/tests/`: suites ejecutadas en esta revisión.

La falta de evidencia en los materiales revisados no demuestra que no exista trabajo adicional fuera del repositorio. Esta evaluación debe actualizarse si el equipo aporta entrevistas, resultados de pilotos, costos u otros entregables verificables.
