const {test,expect}=require('@playwright/test');
async function login(page,email,target){
  page.on('dialog',dialog=>dialog.accept());
  await page.goto(target);
  await expect(page).toHaveURL(/auth/);
  await page.getByLabel('Correo electrónico',{exact:true}).fill(email);
  await page.getByLabel('Contraseña',{exact:true}).fill('CompraPrueba!2026');
  await page.getByRole('button',{name:'Iniciar sesión',exact:true}).last().click();
  await expect(page.getByRole('heading',{name:'Facturación',exact:true})).toBeVisible();
  await expect(page.getByText('Catálogos consultados:',{exact:false})).toBeVisible();
}
async function emit(page){
  await page.getByRole('button',{name:'Solicitar emisión de prueba',exact:true}).click();
  const detail=page.getByRole('region',{name:'Detalle de factura'});
  await expect(detail.getByText('Prueba · sin validez fiscal',{exact:true})).toBeVisible();
  await expect(detail.getByText('Documento del ambiente de pruebas. No tiene validez fiscal.')).toBeVisible();
  return detail;
}
test('comprador guarda perfil, prepara, emite en test y descarga XML/PDF',async({page})=>{
  await login(page,'cliente@example.test','/mis-facturas?pedido_id=1');
  await page.getByText('Mis datos fiscales',{exact:true}).click();
  await page.getByLabel('Nombre o razón social',{exact:true}).fill('CLIENTE SINTETICO');
  await page.getByRole('button',{name:'Guardar datos fiscales'}).click();
  await expect(page.getByText('Datos guardados.',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Consultar proveedores de mi compra'}).click();
  await page.getByRole('combobox',{name:'Emisor de la factura',exact:true}).selectOption('1');
  await page.getByRole('combobox',{name:'Forma de pago comprobada',exact:true}).selectOption('03');
  await page.getByRole('button',{name:'Preparar factura',exact:true}).click();
  const detail=page.getByRole('region',{name:'Detalle de factura'});
  await expect(detail.getByText('En preparación',{exact:true})).toBeVisible();
  await emit(page);
  await expect(detail.getByText('Operaciones del emisor')).toHaveCount(0);
  for(const format of ['XML','PDF']) {
    const pending=page.waitForEvent('download');
    await detail.getByRole('button',{name:'Descargar '+format,exact:true}).click();
    const file=await pending;expect(file.suggestedFilename()).toMatch(/^PRUEBA-UI-1\.(xml|pdf)$/);
    expect(await file.failure()).toBeNull();
  }
  await expect(page.getByText('¡Bienvenido de vuelta!',{exact:true})).toBeHidden();
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:'../.audit/facturacion-desktop.png',fullPage:true});
});
test('proveedor prepara PPD y complemento con saldo; cancela solo tras confirmación',async({page})=>{
  await login(page,'vendedor@example.test','/vendedor/facturacion?pedido_id=2');
  await page.getByRole('combobox',{name:'Emisor de la factura',exact:true}).selectOption('1');
  await page.getByRole('combobox',{name:'Método de pago',exact:true}).selectOption('PPD');
  await page.getByRole('button',{name:'Preparar factura',exact:true}).click();
  let detail=await emit(page);
  await detail.getByText('Operaciones del emisor',{exact:true}).click();
  await detail.getByRole('combobox',{name:'Operación',exact:true}).selectOption('pagos');
  await detail.getByLabel('Importe recibido').fill('60.00');
  await detail.getByLabel('Referencia del cobro').fill('E2E-PARCIAL-1');
  await detail.getByLabel(/Fecha y hora de cobro/).fill(new Date(Date.now()-60000).toISOString());
  await detail.getByRole('combobox',{name:'Forma de pago del movimiento',exact:true}).selectOption('03');
  await detail.getByRole('button',{name:'Preparar comprobante relacionado'}).click();
  await expect(detail.getByText('Complemento de pago · Pedido #2')).toBeVisible();
  detail=await emit(page);
  await detail.getByText('Operaciones del emisor',{exact:true}).click();
  await detail.getByRole('combobox',{name:'Operación',exact:true}).selectOption('cancelar');
  await detail.getByRole('combobox',{name:'Motivo',exact:true}).selectOption('02');
  await detail.getByLabel('Justificación y referencia de evidencia').fill('Cancelación sintética en prueba de navegador');
  await detail.getByRole('button',{name:'Solicitar cancelación',exact:true}).click();
  await expect(detail.getByText('Cancelada',{exact:true})).toBeVisible();
  await expect(detail.getByRole('button',{name:'Descargar ACUSE'})).toBeVisible();
});
test('vista móvil y aislamiento: otra cuenta no recibe comprobantes ajenos',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await login(page,'otra@example.test','/mis-facturas');
  await expect(page.getByText('No hay comprobantes para estos filtros.')).toBeVisible();
  await page.getByLabel('RFC',{exact:true}).fill('invalido');
  await expect(page.getByText('Revisa el formato de tu RFC.')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await expect(page.getByText('¡Bienvenido de vuelta!',{exact:true})).toBeHidden();
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:'../.audit/facturacion-mobile.png',fullPage:true});
});
