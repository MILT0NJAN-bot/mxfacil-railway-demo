import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {render,screen,within,fireEvent} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import Facturacion from '../pages/Facturacion';
import {http} from '../utils/api';
vi.mock('../utils/api',()=>({http:vi.fn(),httpDownload:vi.fn()}));
const profile={rfc:'CCC010101CCC',nombre:'RECEPTOR DE PRUEBA',regimen:'601',cp:'72000',uso:'G01',email:''};
const catalog={as_of:'2026-11-16',regimes:{'601':{label:'General',legal:true}},uses:{G01:{label:'Mercancías',regimes:['601']}},payment_forms:{'03':'Transferencia','99':'Por definir'}};
let invoice;
function page(){render(<MemoryRouter><Facturacion token="synthetic" user={{id:1,rol:'cliente'}}/></MemoryRouter>);}
beforeEach(()=>{
  invoice={id:'00000000-0000-4000-8000-000000000001',serie:'TEST',folio:1,pedido_id:1,tipo:'I',estado:'preparacion',entorno:'test',total:'116.00',subtotal:'100.00',descuento:'0.00',
    receptor:profile,uso:'G01',metodo:'PUE',forma:'03',emisor_nombre:'EMISOR DE PRUEBA',conceptos:[],impuestos:[],relaciones:[],historial:[],archivos:[],puede_gestionar:false,uuid:null};
  vi.spyOn(window,'confirm').mockReturnValue(true);
  http.mockImplementation(async(path,options={})=>{
    if(path==='/facturacion/catalogos')return catalog;
    if(path==='/facturacion/perfil')return profile;
    if(path==='/facturacion/emisores')return [];
    if(path.startsWith('/facturacion/facturas?'))return [invoice];
    if(options.method==='POST')return {...invoice,estado:'verificacion',error_codigo:'PAC_NETWORK_UNCERTAIN'};
    return invoice;
  });
});
afterEach(()=>vi.restoreAllMocks());
it('una respuesta incierta muestra verificación y no ofrece archivos ni afirma timbrado',async()=>{
  page();fireEvent.click(await screen.findByRole('button',{name:'Ver TEST 1'}));
  const detail=await screen.findByRole('region',{name:'Detalle de factura'});
  fireEvent.click(within(detail).getByRole('button',{name:'Solicitar emisión de prueba'}));
  expect(await within(detail).findByText('Pendiente de verificación',{exact:true})).toBeInTheDocument();
  expect(within(detail).queryByRole('button',{name:/Descargar/})).not.toBeInTheDocument();
  expect(within(detail).queryByText('Timbrada',{exact:true})).not.toBeInTheDocument();
  expect(within(detail).queryByText('Operaciones del emisor',{exact:true})).not.toBeInTheDocument();
});
it('un fallo inicial comunica el error y permite recuperar la carga',async()=>{
  http.mockRejectedValueOnce(new Error('Facturación requiere aplicar la migración 015'));
  page();expect(await screen.findByRole('alert')).toHaveTextContent('migración 015');
  fireEvent.click(screen.getByRole('button',{name:'Cargar facturación'}));
  expect(await screen.findByRole('button',{name:'Ver TEST 1'})).toBeInTheDocument();
});
it('el REP distingue el total cero del dinero recibido y muestra saldo y parcialidad',async()=>{
  invoice={...invoice,tipo:'P',estado:'prueba',total:'0.00',metodo:null,uso:'CP01',pago:{amount:'60.00',balance:'116.00',installment:1,reference:'REFERENCIA-TEST',date:'2026-11-16T08:00:00Z'}};
  page();fireEvent.click(await screen.findByRole('button',{name:'Ver TEST 1'}));
  const detail=await screen.findByRole('region',{name:'Detalle de factura'});
  expect(within(detail).getByText(/Pago recibido:/)).toHaveTextContent('$60.00');
  expect(within(detail).getByText(/Parcialidad 1/)).toHaveTextContent('Saldo restante $56.00');
  expect(within(detail).getByText(/El total del CFDI de pago es cero/)).toBeInTheDocument();
});
