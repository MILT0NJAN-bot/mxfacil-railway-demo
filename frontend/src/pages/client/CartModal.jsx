import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { cartTotals, gross, money, refreshCart } from '../../utils/cart';
import { useDialog } from '../../hooks/useDialog';
import { createPortal } from "react-dom";
import { http } from "../../utils/api";
import { toast } from "../../utils/toast";
import { useBreakpoint } from "../../hooks/useBreakpoint";
import { EMPTY_ADDRESS, PAYMENT_METHODS } from "../../constants";
import Btn from "../../components/ui/Btn";
import EmptyState from "../../components/ui/EmptyState";
import { SelectField } from "../../components/ui/FormFields";
import AddressFields from "../../components/shipping/AddressFields";
import Icon from "../../components/ui/Icon";
import EstimadoDomicilio from "../../components/shipping/EstimadoDomicilio";
import "../../components/shipping/flete.css";
const StripeCheckout = lazy(()=>import('../../components/payments/StripeCheckout'));
const PayPalCheckout = lazy(()=>import('../../components/payments/PayPalCheckout'));
const MercadoPagoCheckout = lazy(()=>import('../../components/payments/MercadoPagoCheckout'));

const DIGITAL_METHODS = ["tarjeta", "paypal", "mercadopago"];

const CartModal = ({ open, onClose, cart, setCart, token, onNeedAuth, initialPayment, userId, onOrdered, onAddressSaved }) => {
  const [direcciones, setDirecciones]   = useState([]);
  const [orderForm,   setOrderForm]     = useState({ direccion_id: "", metodo_pago: "" });
  const [methods, setMethods] = useState([]);
  const [modalidad, setModalidad] = useState('acordada');
  const [respuesta, setRespuesta] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const submitting = useRef(false);
  const inicioCheckout = useRef(null);
  const tieneArticulos = cart.length > 0;
  const [placing,     setPlacing]       = useState(false);
  const [paymentStep, setPaymentStep]   = useState(initialPayment || null);
  const [showAddrForm, setShowAddrForm] = useState(false);
  const [addrForm,  setAddrForm]        = useState(EMPTY_ADDRESS);
  const [savingAddr, setSavingAddr]     = useState(false);
  const { isMobile } = useBreakpoint();

  const dialog = useDialog(open,placing ? undefined : onClose);
  useEffect(() => {
    if (!open || !token || !tieneArticulos || initialPayment) return;
    let activo = true;
    http('/piloto/inicio-compra', { method: 'POST' }, token)
      .then(data => { if (activo) inicioCheckout.current = data.inicio_checkout; })
      .catch(() => { /* La compra también admite sesiones sin medición. */ });
    return () => { activo = false; inicioCheckout.current = null; };
  }, [open, token, tieneArticulos, initialPayment]);
  useEffect(() => {
    if (!open || !token || initialPayment) return;
    let active = true;
    Promise.all([http('/direcciones',{},token),http('/pagos/metodos',{},token)]).then(([addresses,available])=>{
      if (!active) return;
      const options = PAYMENT_METHODS.filter(m=>available.includes(m.value)
        && (m.value!=='tarjeta' || !!import.meta.env.VITE_STRIPE_PUBLIC_KEY)
        && (m.value!=='paypal' || !!import.meta.env.VITE_PAYPAL_CLIENT_ID));
      setMethods(options); setDirecciones(addresses); setLoadError('');
      setOrderForm(f=>({...f,
        direccion_id:addresses.some(d=>String(d.id) === String(f.direccion_id)) ? f.direccion_id : (addresses[0]?.id || ''),
        metodo_pago:options.some(m=>m.value === f.metodo_pago) ? f.metodo_pago : (options[0]?.value || '')}));
    }).catch(()=>{if(active)setLoadError('No pudimos cargar tus direcciones y métodos de pago.');});
    return ()=>{ active=false; };
  }, [open,token,initialPayment,retry]);

  const handleSaveAddr = async () => {
    if (![addrForm.linea1,addrForm.ciudad,addrForm.estado,addrForm.cp].every(s=>s.trim()))
      return toast("Completa todos los campos", "warn");
    if (!/^\d{5}$/.test(addrForm.cp)) return toast('El código postal debe tener 5 dígitos','warn');
    setSavingAddr(true);
    try {
      const address = await http("/direcciones", {
        method: "POST",
        body: JSON.stringify({ ...addrForm, es_principal: 1 }),
      }, token);
      toast("Dirección agregada");
      setShowAddrForm(false);
      setAddrForm(EMPTY_ADDRESS);
      setDirecciones(d=>[address,...d]);
      setOrderForm(f=>({...f,direccion_id:address.id}));
      onAddressSaved?.();
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setSavingAddr(false);
    }
  };

  const updateQty = (id, qty) => {
    if (qty <= 0) setCart((c) => c.filter((i) => i.id !== id));
    else setCart((c) => c.map((i) => (i.id === id ? { ...i, qty:Math.min(i.stock,qty) } : i)));
  };

  const {subtotal:cartSubtotal,iva:cartIva,total:cartTotal,lines} = cartTotals(cart);
  const cartCount    = cart.reduce((s, i) => s + i.qty, 0);
  const aDomicilio = Boolean(token && modalidad === 'domicilio');
  const opcionesPago = aDomicilio ? methods.filter(m => m.value !== 'contra_entrega') : methods;
  const metodo = opcionesPago.some(m => m.value === orderForm.metodo_pago) ? orderForm.metodo_pago : (opcionesPago[0]?.value || '');
  const solicitudFlete = JSON.stringify({ direccion_id:orderForm.direccion_id,items:cart.map(i=>({producto_id:i.id,cantidad:i.qty})) });
  const estimacion = aDomicilio && respuesta?.clave === solicitudFlete ? respuesta : null;
  const totalPagar = cartTotal;
  useEffect(() => {
    if (!open || !aDomicilio || !orderForm.direccion_id || !tieneArticulos || paymentStep) return;
    let activa = true;
    http('/envios/domicilio/estimado',{method:'POST',body:solicitudFlete},token)
      .then(data => { if (activa) setRespuesta({clave:solicitudFlete,...data}); })
      .catch(error => {
        if (activa) setRespuesta({clave:solicitudFlete,estimado:null,
          impedimento:error.status >= 400 && error.status < 500 ? error.message : null});
      });
    return () => { activa = false; };
  },[open,aDomicilio,orderForm.direccion_id,tieneArticulos,paymentStep,solicitudFlete,token,retry]);

  const handleConfirm = async () => {
    if (submitting.current) return;
    if (cart.some(i=>i.fiscal_bloqueado)) return toast('Hay productos temporalmente no disponibles. Actualiza tu carrito.', 'warn');
    if (!orderForm.direccion_id) return toast("Selecciona una dirección", "warn");
    if (aDomicilio && estimacion?.impedimento) return toast(estimacion.impedimento, "warn");
    submitting.current = true;
    setPlacing(true);
    try {
      const storageKey = `checkout_attempt_${userId}`;
      const items = cart.map(i=>({producto_id:i.id,cantidad:i.qty}));
      const componentes = [orderForm.direccion_id,metodo,items,totalPagar];
      if (aDomicilio) componentes.push('domicilio',estimacion?.estimado ?? null);
      const fingerprint = JSON.stringify(componentes);
      let attempt;
      try { attempt = JSON.parse(sessionStorage.getItem(storageKey)); } catch { /* discard invalid saved state */ }
      if (attempt?.fingerprint !== fingerprint) {
        attempt = {fingerprint,key:crypto.randomUUID()};
        sessionStorage.setItem(storageKey,JSON.stringify(attempt));
      }
      const result = await http("/pedidos", {
        method: "POST",
        body: JSON.stringify({
          direccion_id: parseInt(orderForm.direccion_id),
          metodo_pago: metodo,
          items, clave_checkout:attempt.key, total_esperado:totalPagar,
          ...(aDomicilio && {entrega:'domicilio',flete_autorizado:estimacion?.estimado ?? null}),
          inicio_checkout: inicioCheckout.current,
        }),
      }, token);

      sessionStorage.removeItem(storageKey);
      if (result.pedido.estado === 'cancelado' || ['reembolsado', 'rechazado'].includes(result.pago.estado)) {
        toast(`El pedido #${result.pedido.id} ya se cerró. Consulta su detalle.`, 'warn');
        onOrdered(result.pedido.id);
        return;
      }
      if (!DIGITAL_METHODS.includes(metodo) || result.pago.estado === 'aprobado') {
        toast(`Pedido #${result.pedido.id} confirmado`);
        setCart([]);
        onOrdered(result.pedido.id);
        return;
      }

      setPaymentStep({
        pedidoId: result.pedido.id,
        monto:    result.pedido.total,
        metodo,
      });
      setCart([]);
    } catch (e) {
      toast(e.message, "error");
      if (e.status===409) {
        setRespuesta(null);
        setRetry(n => n + 1);
        try { const products=await http('/productos',{},token); setCart(c=>refreshCart(c,products)); } catch { /* keep cart on network failure */ }
      }
    } finally {
      submitting.current = false;
      setPlacing(false);
    }
  };

  const handlePaymentSuccess = () => {
    toast("Pago completado. ¡Gracias por tu compra!");
    setPaymentStep(null);
    onOrdered(paymentStep.pedidoId);
  };

  const handlePaymentError = (msg) => {
    toast(msg || "Error al procesar el pago", "error");
  };

  if (!open) return null;

  /* ── Estilos dinámicos según tamaño de pantalla ── */
  const overlayStyle = isMobile
    ? { display: "flex", alignItems: "flex-end", padding: 0 }
    : {};

  const modalStyle = isMobile
    ? {
        maxWidth: "100%",
        width: "100%",
        borderRadius: "20px 20px 0 0",
        maxHeight: "92dvh",
        overflowY: "auto",
        margin: 0,
        paddingBottom: 28,
        animation: "slideUp .32s cubic-bezier(.22,1,.36,1)",
      }
    : { maxWidth: 520 };

  return createPortal(
    <div className="modal-overlay" style={overlayStyle} onClick={paymentStep || placing ? undefined : onClose}>
      <div
        className="modal"
        ref={dialog} role="dialog" aria-modal="true" aria-label={paymentStep ? 'Completar pago' : 'Mi carrito'} tabIndex={-1}
        style={modalStyle}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Handle decorativo en mobile */}
        {isMobile && (
          <div style={{ display: "flex", justifyContent: "center", marginBottom: 14, marginTop: -4 }}>
            <div style={{ width: 40, height: 4, borderRadius: 99, background: "var(--gray-200)" }} />
          </div>
        )}

        {/* ── HEADER ── */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {paymentStep && (
              <button
                onClick={() => onOrdered(paymentStep.pedidoId)} aria-label="Ver pedido pendiente"
                className="btn-ghost"
                style={{ padding: 6, borderRadius: "50%", marginRight: 2 }}
              >
                <Icon name="arrowLeft" size={16} />
              </button>
            )}
            <h3 style={{ fontSize: 17, color: "var(--gray-900)" }}>
              {paymentStep ? "Completar pago" : "Mi carrito"}
            </h3>
            {!paymentStep && cartCount > 0 && (
              <span className="badge badge-red-solid">{cartCount}</span>
            )}
          </div>
          <button onClick={onClose} disabled={placing} aria-label="Cerrar carrito" className="btn-ghost" style={{ padding: 6, borderRadius: "50%" }}>
            <Icon name="x" size={18} />
          </button>
        </div>

        {/* ── PASO 2: PAGO ── */}
        {paymentStep ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{
              background: "linear-gradient(135deg, #173404, #1e4205)",
              borderRadius: 10, padding: "12px 16px",
              display: "flex", justifyContent: "space-between", alignItems: "center",
              flexWrap: "wrap", gap: 8,
            }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: "rgba(255,255,255,.5)", textTransform: "uppercase", letterSpacing: ".06em" }}>
                Total a pagar
              </span>
              <span style={{ fontWeight: 900, color: "#FDE68A", fontSize: isMobile ? 18 : 20 }}>
                ${Number(paymentStep.monto).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                <span style={{ fontSize: 12, fontWeight: 500, color: "rgba(255,255,255,.4)", marginLeft: 4 }}>MXN</span>
              </span>
            </div>

            <Suspense fallback={<p role="status">Cargando método de pago…</p>}>
            {paymentStep.metodo === "tarjeta" && (
              <StripeCheckout
                pedidoId={paymentStep.pedidoId}
                monto={paymentStep.monto}
                onSuccess={handlePaymentSuccess}
                onError={handlePaymentError}
                token={token}
              />
            )}

            {paymentStep.metodo === "paypal" && (
              <PayPalCheckout
                pedidoId={paymentStep.pedidoId}
                onSuccess={handlePaymentSuccess}
                onError={handlePaymentError}
                token={token}
              />
            )}

            {paymentStep.metodo === "mercadopago" && (
              <MercadoPagoCheckout
                pedidoId={paymentStep.pedidoId}
                monto={paymentStep.monto}
                onSuccess={handlePaymentSuccess}
                onError={handlePaymentError}
                token={token}
              />
            )}
            </Suspense>
          </div>
        ) : cart.length === 0 ? (
          /* ── CARRITO VACÍO ── */
          <EmptyState
            icon="cart"
            title="Carrito vacío"
            sub="Agrega productos para continuar"
            action={
              <Btn onClick={onClose} variant="secondary">
                <Icon name="arrowLeft" size={16} />Ver catálogo
              </Btn>
            }
          />
        ) : (
          /* ── PASO 1: CARRITO + FORM ── */
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>

            {/* Items */}
            <div style={{
              display: "flex", flexDirection: "column", gap: 8,
              maxHeight: isMobile ? "38vh" : 260,
              overflowY: "auto",
              paddingRight: 2,
            }}>
              {cart.map((i) => (
                <div
                  key={i.id}
                  style={{
                    background: "var(--gray-50)",
                    padding: isMobile ? "9px 10px" : "10px 12px",
                    borderRadius: 10,
                    border: "1px solid var(--gray-100)",
                  }}
                >
                  {isMobile ? (
                    /* ── Fila mobile: 2 filas ── */
                    <>
                      {/* Fila 1: nombre + total */}
                      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 13, color: "var(--gray-900)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {i.nombre}
                          </div>
                          <div style={{ fontSize: 11, color: "var(--gray-500)", marginTop: 1 }}>
                            ${money(gross(i.precio,i.fiscal_iva ?? 16))} c/u <span style={{ color: "var(--green)", fontWeight: 600 }}>Impuestos incluidos</span>
                          </div>
                        </div>
                        <div style={{ fontWeight: 800, color: "var(--red)", fontSize: 14, flexShrink: 0 }}>
                          ${money(lines[i.id])}
                        </div>
                      </div>
                      {/* Fila 2: controles cantidad + eliminar */}
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <button aria-label={`Quitar una unidad de ${i.nombre}`} onClick={() => updateQty(i.id, i.qty - 1)} style={{ width: 28, height: 28, border: "1.5px solid var(--gray-200)", borderRadius: 6, background: "var(--white)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, color: "var(--gray-600)", fontSize: 16 }}>−</button>
                          <span style={{ fontWeight: 700, minWidth: 22, textAlign: "center", fontSize: 14 }}>{i.qty}</span>
                          <button aria-label={`Agregar una unidad de ${i.nombre}`} disabled={i.qty >= i.stock} onClick={() => updateQty(i.id, i.qty + 1)} style={{ width: 28, height: 28, border: "1.5px solid var(--gray-200)", borderRadius: 6, background: "var(--white)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, color: "var(--gray-600)", fontSize: 16 }}>+</button>
                        </div>
                        <button aria-label={`Eliminar ${i.nombre} del carrito`} onClick={() => setCart((c) => c.filter((x) => x.id !== i.id))} className="btn-ghost" style={{ padding: "4px 8px", color: "#dc2626" }}>
                          <Icon name="trash" size={14} />
                        </button>
                      </div>
                    </>
                  ) : (
                    /* ── Fila desktop: 1 fila ── */
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div style={{ width: 38, height: 38, background: "var(--red-pale)", borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--red)", flexShrink: 0 }}>
                        <Icon name="package" size={17} />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 13, color: "var(--gray-900)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{i.nombre}</div>
                        <div style={{ fontSize: 11, color: "var(--gray-500)" }}>
                          ${money(gross(i.precio,i.fiscal_iva ?? 16))} c/u <span style={{ color: "var(--green)", fontWeight: 600 }}>Impuestos incluidos</span>
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                        <button aria-label={`Quitar una unidad de ${i.nombre}`} onClick={() => updateQty(i.id, i.qty - 1)} style={{ width: 26, height: 26, border: "1.5px solid var(--gray-200)", borderRadius: 6, background: "var(--white)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, color: "var(--gray-600)" }}>-</button>
                        <span style={{ fontWeight: 700, minWidth: 20, textAlign: "center", fontSize: 14 }}>{i.qty}</span>
                        <button aria-label={`Agregar una unidad de ${i.nombre}`} disabled={i.qty >= i.stock} onClick={() => updateQty(i.id, i.qty + 1)} style={{ width: 26, height: 26, border: "1.5px solid var(--gray-200)", borderRadius: 6, background: "var(--white)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, color: "var(--gray-600)" }}>+</button>
                      </div>
                      <div style={{ minWidth: 70, textAlign: "right", flexShrink: 0 }}>
                        <div style={{ fontWeight: 800, color: "var(--red)", fontSize: 14 }}>${money(lines[i.id])}</div>
                      </div>
                      <button aria-label={`Eliminar ${i.nombre} del carrito`} onClick={() => setCart((c) => c.filter((x) => x.id !== i.id))} className="btn-ghost" style={{ padding: 5, color: "#dc2626", flexShrink: 0 }}>
                        <Icon name="trash" size={14} />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Desglose IVA + Total */}
            <div style={{ background: "linear-gradient(135deg, #173404, #1e4205)", borderRadius: 12, padding: isMobile ? "12px 14px" : "14px 18px", display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 12, color: "rgba(255,255,255,.55)" }}>Subtotal (sin IVA)</span>
                <span style={{ fontSize: 13, fontWeight: 600, color: "rgba(255,255,255,.75)" }}>
                  ${cartSubtotal.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 12, color: "rgba(255,255,255,.55)" }}>IVA del pedido</span>
                <span style={{ fontSize: 13, fontWeight: 600, color: "rgba(255,255,255,.75)" }}>
                  +${cartIva.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
              <div style={{ borderTop: "1px solid rgba(255,255,255,.15)", paddingTop: 8, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: "rgba(255,255,255,.5)", letterSpacing: ".06em", textTransform: "uppercase" }}>
                  {aDomicilio ? 'Total a pagar en la tienda' : 'Total del pedido'}
                </div>
                <span style={{ fontWeight: 900, color: "#FDE68A", fontSize: isMobile ? 19 : 22, letterSpacing: "-.025em" }}>
                  ${money(totalPagar)}
                  <span style={{ fontSize: 12, fontWeight: 500, color: "rgba(255,255,255,.5)", marginLeft: 4 }}>MXN</span>
                </span>
              </div>
            </div>

            {/* Form — solo para usuarios autenticados */}
            {token && (
            <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 10 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <SelectField
                  label="Dirección de entrega"
                  value={orderForm.direccion_id}
                  onChange={(e) => setOrderForm((f) => ({ ...f, direccion_id: e.target.value }))}
                >
                  {direcciones.length === 0
                    ? <option value="">Sin direcciones</option>
                    : direcciones.map((d) => <option key={d.id} value={d.id}>{d.linea1}, {d.ciudad}</option>)}
                </SelectField>
                {direcciones.length > 0 && !showAddrForm && (
                  <button
                    onClick={() => setShowAddrForm(true)}
                    style={{ alignSelf: "flex-start", background: "transparent", border: "none", color: "var(--red)", fontSize: 11, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4, padding: "2px 0" }}
                  >
                    <Icon name="plus" size={11} />Agregar dirección
                  </button>
                )}
              </div>

              <SelectField
                label="Método de pago"
                value={metodo}
                onChange={(e) => setOrderForm((f) => ({ ...f, metodo_pago: e.target.value }))}
              >
                {PAYMENT_METHODS.map(m => {
                  const habilitado = opcionesPago.some(opcion => opcion.value === m.value);
                  const aviso = aDomicilio && m.value === 'contra_entrega' ? 'Solo con entrega acordada' : 'No disponible';
                  return <option key={m.value} value={m.value} disabled={!habilitado}>{m.label}{!habilitado && ' · ' + aviso}</option>;
                })}
              </SelectField>
            </div>
            )}

            {/* ── Sin direcciones: aviso + botón (solo autenticados) ── */}
            {token && <SelectField label="Forma de entrega" value={modalidad} onChange={e => setModalidad(e.target.value)}>
              <option value="acordada">Acordar con el vendedor</option>
              <option value="domicilio">Envío a domicilio</option>
            </SelectField>}
            {aDomicilio && <EstimadoDomicilio datos={estimacion} tieneDireccion={Boolean(orderForm.direccion_id)} />}
            {loadError && <div role="alert">{loadError} <button className="btn-secondary" onClick={()=>setRetry(n=>n+1)}>Reintentar</button></div>}
            {token && methods.length > 0 && !direcciones.length && !showAddrForm && (
              <div style={{ border: "1.5px dashed #fbbf24", borderRadius: 10, padding: "14px 16px", background: "#fffbeb", display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                  <Icon name="mapPin" size={16} style={{ color: "#d97706", flexShrink: 0, marginTop: 1 }} />
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "#92400e" }}>No tienes direcciones registradas</div>
                    <div style={{ fontSize: 11, color: "#b45309", marginTop: 2 }}>Agrega una para continuar con tu pedido.</div>
                  </div>
                </div>
                <button
                  onClick={() => setShowAddrForm(true)}
                  style={{ alignSelf: "flex-start", background: "#d97706", color: "#fff", border: "none", borderRadius: 7, padding: "7px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}
                >
                  <Icon name="plus" size={13} />Agregar dirección
                </button>
              </div>
            )}

            {/* ── Formulario nueva dirección inline (solo autenticados) ── */}
            {token && showAddrForm && (
              <div style={{ border: "1.5px solid var(--gray-200)", borderRadius: 10, padding: "14px 16px", background: "var(--gray-50)", display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 2 }}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: "var(--gray-800)", display: "flex", alignItems: "center", gap: 6 }}>
                    <Icon name="mapPin" size={14} style={{ color: "var(--red)" }} />Nueva dirección
                  </span>
                  <button aria-label="Cerrar formulario de dirección" onClick={() => setShowAddrForm(false)} className="btn-ghost" style={{ padding: 4, borderRadius: 6 }}>
                    <Icon name="x" size={14} />
                  </button>
                </div>
                <AddressFields value={addrForm} onChange={setAddrForm} />
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", paddingTop: 4 }}>
                  <button onClick={() => setShowAddrForm(false)} style={{ background: "transparent", border: "1px solid var(--gray-200)", borderRadius: 7, padding: "7px 14px", fontSize: 12, fontWeight: 600, color: "var(--gray-600)", cursor: "pointer" }}>
                    Cancelar
                  </button>
                  <button
                    onClick={handleSaveAddr}
                    disabled={savingAddr}
                    style={{ background: "var(--red)", color: "#fff", border: "none", borderRadius: 7, padding: "7px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 6, opacity: savingAddr ? .6 : 1 }}
                  >
                    {savingAddr ? "Guardando..." : <><Icon name="check" size={13} />Guardar</>}
                  </button>
                </div>
              </div>
            )}

            {DIGITAL_METHODS.includes(metodo) && token && (
              <div style={{ display: "flex", gap: 8, alignItems: "flex-start", background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: 9, padding: "10px 12px" }}>
                <Icon name="info" size={16} style={{ color: "#2563eb", flexShrink: 0, marginTop: 1 }} />
                <span style={{ fontSize: 12, color: "#1d4ed8" }}>Al confirmar se creará tu pedido y podrás completar el pago en el siguiente paso.</span>
              </div>
            )}

            {/* ── Prompt de login para invitados ── */}
            {!token && (
              <div style={{
                background: "linear-gradient(135deg,#173404,#1e4205)",
                borderRadius: 12, padding: isMobile ? "16px 14px" : "18px 20px",
                display: "flex", flexDirection: "column", gap: 12, textAlign: "center",
              }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "#e0edd5", marginBottom: 4 }}>
                    ¡Ya casi terminas!
                  </div>
                  <div style={{ fontSize: 12, color: "rgba(255,255,255,.55)" }}>
                    Inicia sesión o crea una cuenta gratis para finalizar tu pedido. Tu carrito se guardará.
                  </div>
                </div>
                <button
                  onClick={() => { if (onNeedAuth) onNeedAuth(); }}
                  style={{
                    width: "100%", height: 44,
                    background: "#639922", color: "#fff",
                    border: "none", borderRadius: 9,
                    fontWeight: 700, fontSize: 14,
                    cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                    boxShadow: "0 2px 10px rgba(99,153,34,.35)", transition: "filter .15s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.filter = "brightness(1.1)")}
                  onMouseLeave={(e) => (e.currentTarget.style.filter = "brightness(1)")}
                >
                  <Icon name="user" size={15} />
                  Iniciar sesión / Registrarse
                </button>
              </div>
            )}

            {/* Botones de acción (solo para autenticados) */}
            {token && (
            <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row", gap: 10 }}>
              <Btn variant="secondary" onClick={onClose} style={{ flex: isMobile ? "unset" : 1, justifyContent: "center" }}>
                <Icon name="arrowLeft" size={15} />Continuar comprando
              </Btn>
              <Btn
                onClick={handleConfirm}
                disabled={placing || !direcciones.length || !metodo || !!loadError || showAddrForm || (aDomicilio && (!estimacion || !!estimacion.impedimento))}
                style={{ flex: isMobile ? "unset" : 2, justifyContent: "center" }}
              >
                {placing
                  ? <><div style={{ width: 16, height: 16, border: "2px solid rgba(255,255,255,.3)", borderTop: "2px solid #fff", borderRadius: "50%", animation: "spin 1s linear infinite" }} />Procesando...</>
                  : DIGITAL_METHODS.includes(metodo)
                    ? <><Icon name="arrowRight" size={16} />Continuar al pago</>
                    : <><Icon name="check" size={16} />Confirmar pedido</>}
              </Btn>
            </div>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

export default CartModal;
