export const paqueterias = {
  Castores: {
    envios: 'https://www.castores.com.mx/cotizar-envio.html',
    rastreo: 'https://www.castores.com.mx/',
  },
  FedEx: {
    envios: 'https://www.fedex.com/es-mx/shipping/nacional.html',
    rastreo: 'https://www.fedex.com/es-mx/tracking.html',
  },
  DHL: {
    nombre: 'DHL Reefer Foods',
    envios: 'https://www.dhl.com/mx-es/home.html',
    rastreo: 'https://www.dhl.com/mx-es/home/rastreo.html',
  },
  'Flete externo': {},
};

export const nombrePaqueteria = clave => paqueterias[clave]?.nombre ?? clave;
