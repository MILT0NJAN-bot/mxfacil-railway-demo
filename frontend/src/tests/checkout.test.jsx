import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { cartKey, cartTotals, gross, mergeCart, publicPrice, readCart, refreshCart } from '../utils/cart';
import PaymentReturn from '../pages/PaymentReturn';
import { http } from '../utils/api';

vi.mock('../utils/api', () => ({http:vi.fn()}));
afterEach(() => {localStorage.clear();vi.clearAllMocks();});

describe('Carrito y regreso de una pasarela', () => {
  it('concilia impuestos mixtos y redondea separadamente las ventas de cada emisor',()=>{
    const rows=[
      {id:1,precio:102,qty:1,proveedor_id:1,fiscal_pricing:true,fiscal_tratamiento:'IVA16',fiscal_iva:16},
      {id:2,precio:0.3,qty:10,proveedor_id:2,fiscal_pricing:true,fiscal_tratamiento:'IVA0',fiscal_iva:0},
      {id:3,precio:357,qty:1,proveedor_id:1,fiscal_pricing:true,fiscal_tratamiento:'EXENTO',fiscal_iva:0},
    ];
    expect(cartTotals(rows)).toEqual({subtotal:462,iva:16.32,total:478.32,lines:{1:118.32,2:3,3:357}});
    const tiny=[1,2].map(id=>({id,precio:0.03,qty:1,proveedor_id:id,fiscal_pricing:true,fiscal_tratamiento:'IVA16',fiscal_iva:16}));
    expect(cartTotals(tiny).iva).toBe(0);
  });
  it('redondea a centavos los precios y calcula el IVA sobre el subtotal del pedido', () => {
    const price = publicPrice(0.29);
    expect(price).toBe(0.30);
    expect(gross(price)).toBe(0.35);
    const totals = cartTotals([{id:1,precio:price,qty:2},{id:2,precio:publicPrice(100),qty:1}]);
    expect(totals.subtotal).toBe(102.60);
    expect(totals.iva).toBe(16.42);
    expect(totals.total).toBe(119.02);
    expect(totals.lines).toEqual({1:0.7,2:118.32});
  });
  it('recupera cantidades por cliente, aplica stock actual y retira artículos desactivados', () => {
    const cart = [{id:1,qty:4,stock:5,precio:102},{id:2,qty:1,stock:3,precio:1}];
    localStorage.setItem(cartKey({id:9}),JSON.stringify(cart));
    expect(readCart({id:10})).toEqual([]);
    expect(readCart(null)).toEqual([]);
    const merged = mergeCart(readCart({id:9}),[{id:1,qty:2,stock:5,precio:102}]);
    expect(merged[0].qty).toBe(5);
    expect(refreshCart(merged,[{id:1,stock:2,precio:50}])).toEqual([{id:1,stock:2,precio:51,qty:2}]);
  });
  it('asigna el centavo de IVA por producto independientemente de su orden en el carrito', () => {
    const cart = [{id:2, precio:0.03, qty:1}, {id:1, precio:0.03, qty:1}];
    const totals = cartTotals(cart);
    expect(totals).toEqual({subtotal:0.06, iva:0.01, total:0.07, lines:{1:0.03, 2:0.04}});
    expect(cartTotals([...cart].reverse())).toEqual(totals);
  });
  it.each([['pendiente','Pago pendiente de confirmación'],['aprobado','Pago confirmado'],['reembolsado','Pago reembolsado']])(
    'muestra el estado %s consultado al servidor aunque la URL anuncie éxito', async (estado,title) => {
      localStorage.setItem('token','fixture');
      http.mockResolvedValue({estado});
      render(<MemoryRouter initialEntries={['/pago-retorno?pedido_id=42&status=approved']}><PaymentReturn/></MemoryRouter>);
      expect(await screen.findByRole('heading',{name:title})).toBeInTheDocument();
      expect(http).toHaveBeenCalledWith('/pagos/pedido/42');
      expect(screen.getByRole('link')).toHaveAttribute('href','/mis-pedidos?pedido_id=42');
    });
});
