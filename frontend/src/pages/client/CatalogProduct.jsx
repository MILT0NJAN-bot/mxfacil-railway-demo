import ProductReviews from '../../components/reviews/ProductReviews';
import { recordProEvent } from '../../utils/membresia';
import { useEffect, useRef, useState } from "react";
import Icon from "../../components/ui/Icon";
import ProductPhoto from "../../components/ui/ProductPhoto";
import { money } from "../../utils/cart";

export default function CatalogProduct({ product, price, status, inCart, eager, onAdd, promoted = false }) {
  const [reviewsOpen, setReviewsOpen] = useState(false);
  const article = useRef(null);
  useEffect(() => {
    if (!product.proveedor_pro || !globalThis.IntersectionObserver) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { recordProEvent(product, 'impresion'); observer.disconnect(); }
    }, {threshold: 0.5});
    if (article.current) observer.observe(article.current);
    return () => observer.disconnect();
  }, [product]);
  const [requested, setRequested] = useState(1);
  const remaining = Math.max(0, (Number(product.stock) || 0) - inCart);
  const maxQuantity = Math.max(1, remaining);
  const quantity = Math.min(requested || 1, maxQuantity);
  const unit = product.presentacion?.trim().toLocaleLowerCase("es-MX")
    .match(/^(caja|costal|bolsa|saco|paquete|pieza|bulto|charola|manojo|atado|tarima|kg|litro)\b/)?.[1] || "unidad";
  const titleId = `catalog-product-${promoted ? "promo-" : ""}${product.id}`;

  return (
    <article ref={article} className="catalog-product" aria-labelledby={titleId}>
      <div className="catalog-image-area">
        <ProductPhoto name={product.nombre} url={product.image_url} eager={eager} />
        <span className={`catalog-stock catalog-stock--${status.id}`}>
          <i aria-hidden="true" />{status.label}
        </span>
      </div>
      <div className="catalog-product-info">
        <h2 id={titleId}>{product.nombre}</h2>
        {product.proveedor_nombre && <p className="catalog-supplier"><Icon name="store" size={14} /><a href={`/proveedores/${product.proveedor_id}`}>{product.proveedor_nombre}</a></p>}
        {!!product.proveedor_pro && <span className="pro-badge">Proveedor Pro</span>}
        <button className="review-link" type="button" onClick={()=>setReviewsOpen(true)}>
          {Number(product.resenas_total)>0 ? `Ver reseñas · ${Number(product.calidad_promedio).toFixed(1)}/5 (${product.resenas_total})` : 'Ver reseñas · Sin calificaciones'}
        </button>
        {product.servicio_promedio != null && <span className="review-supplier-score">Servicio del proveedor: {Number(product.servicio_promedio).toFixed(1)}/5</span>}
        {reviewsOpen && <ProductReviews product={product} onClose={()=>setReviewsOpen(false)} />}
        {product.presentacion && <span className="catalog-pack">{product.presentacion}</span>}
        {product.descripcion && <p className="catalog-description" title={product.descripcion}>{product.descripcion}</p>}
      </div>
      <div className="catalog-purchase">
        <p className="catalog-price">{product.fiscal_bloqueado ? <strong>Precio en revisión</strong> : <><strong>${money(price)}</strong> <span>MXN / {unit}</span></>}</p>
        <p className="catalog-terms">Pedido mínimo de 1 {unit} <span>IVA incluido</span></p>
        <div className="catalog-purchase-actions">
          <div className="catalog-stepper" role="group" aria-label={`Cantidad de ${product.nombre}`}>
            <button type="button" aria-label={`Restar una unidad de ${product.nombre}`}
              disabled={quantity <= 1} onClick={() => setRequested(quantity - 1)}>−</button>
            <input type="number" inputMode="numeric" aria-label={`Cantidad seleccionada de ${product.nombre}`}
              min={1} max={maxQuantity} step={1} disabled={!remaining} value={requested === "" ? "" : quantity}
              onChange={(event) => {
                const value = event.target.valueAsNumber;
                setRequested(Number.isFinite(value) ? Math.min(maxQuantity, Math.max(1, Math.trunc(value))) : "");
              }}
              onBlur={() => setRequested(quantity)} />
            <button type="button" aria-label={`Sumar una unidad de ${product.nombre}`}
              disabled={quantity >= remaining} onClick={() => setRequested(quantity + 1)}>+</button>
          </div>
          <button className="catalog-add" type="button" aria-label={`Agregar ${product.nombre}`}
            disabled={remaining === 0 || product.fiscal_bloqueado} onClick={() => { onAdd(product, quantity); setRequested(1); }}>
            <Icon name="cart" size={15} />{product.fiscal_bloqueado ? 'No disponible' : remaining === 0 && inCart > 0 ? "En carrito" : "Agregar"}
          </button>
        </div>
      </div>
    </article>
  );
}
