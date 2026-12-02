/* CONFIGURACIÓN DEL SITIO. Aquí NUNCA van claves secretas (solo datos públicos). */
window.SITE_CONFIG = {
  WHATSAPP: "529617009226",
  PRECIO_MENUDEO: 30,
  PRECIO_MAYOREO: 15,
  MAYOREO_DESDE: 20,
  IVA_PORCENTAJE: 16, // solo para mostrar; el servidor calcula el cobro real con su propio .env
  ENVIO_MENUDEO: 100, // solo para mostrar; el servidor calcula el cobro real con su propio .env
  // Dirección del servidor (backend). Vacío = el mismo dominio desde donde se abre el sitio (lo normal:
  // el backend entrega el sitio y la API juntos). Solo llénalo si publicas el backend en otro dominio.
  API_URL: ""
};
