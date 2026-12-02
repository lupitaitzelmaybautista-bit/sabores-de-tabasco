"use strict";

/**
 * Precio del pedido calculado SOLO con datos del servidor. totalQty = total de dulces del pedido.
 * El IVA se SUMA sobre (productos + envío) y se redondea al centavo. Todo en centavos enteros.
 */
function calcularPedido(totalQty, precios) {
  if (!Number.isInteger(totalQty) || totalQty < 1) throw new Error("Cantidad no válida");
  const mayoreo = totalQty >= precios.mayoreoDesde;
  const unitCents = mayoreo ? precios.mayoreoCents : precios.menudeoCents;
  const subtotalCents = unitCents * totalQty;
  const envioCents = mayoreo ? 0 : precios.envioMenudeoCents;
  const ivaCents = Math.round(((subtotalCents + envioCents) * (precios.ivaPorcentaje || 0)) / 100);
  return { mayoreo, unitCents, subtotalCents, envioCents, ivaCents, totalCents: subtotalCents + envioCents + ivaCents };
}

module.exports = { calcularPedido };
