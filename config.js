/**
 * SenaryoX — Configuración central del sitio, dominio, pagos (España) y analítica.
 *
 * Para activar pagos reales en España sin servidor backend en GitHub Pages:
 * 1) Crea tu cuenta en Gumroad (https://gumroad.com) — actúa como Merchant of Record
 *    (calcula y liquida el IVA 21% español/UE automáticamente; 10% + $0,50 por venta directa).
 * 2) Crea 3 productos digitales en Gumroad (€14,90 / €24,90 / €49,00) y configura la
 *    URL de redirección tras compra: https://senaryox.pages.dev/success.html?plan=complete
 * 3) Pega tus enlaces reales de Gumroad debajo en `checkoutUrl` y cambia `demoMode: false`.
 */
window.SENARYOX_CONFIG = {
  brand: "SenaryoX",
  tagline: "Trabajar con la Mente",
  subtitle: "Guía Práctica de Neurociencia y Psicología Aplicada",
  domain: "senaryox.pages.dev",
  customDomain: "senaryox.es",
  siteUrl: "https://senaryox.pages.dev",
  supportEmail: "hola@senaryox.es",
  locale: "es-ES",
  currency: "EUR",
  vatIncluded: true,
  vatRate: 0.21,

  // Configuración de pagos con Gumroad (Merchant of Record, IVA España/UE automático)
  payments: {
    provider: "gumroad", // 'gumroad' | 'stripe-managed' | 'stripe-es' | 'paddle'
    demoMode: false, // Enlaces reales de Gumroad conectados
    noRefundPolicy: false, // Garantía de satisfacción 14 días (100% sin riesgo)
    guaranteeDays: 14,
    // Código de descuento en Gumroad (15%) mostrado en el modal de salida (Exit-Intent):
    exitCouponCode: "MEDIANOCHE15",
    exitCouponPct: 15,
    methods: [
      {
        id: "card",
        name: "Tarjeta Visa / Mastercard / Amex",
        badge: "Pago seguro Gumroad",
        desc: "Débito o crédito con protección europea 3DS2.",
        feeNote: "Acceso inmediato"
      },
      {
        id: "wallet",
        name: "Apple Pay / Google Pay",
        badge: "1 clic",
        desc: "Pago biométrico instantáneo desde móvil o navegador.",
        feeNote: "Ultra rápido"
      },
      {
        id: "paypal",
        name: "PayPal",
        badge: "Protección comprador",
        desc: "Paga con saldo o tarjeta vinculada sin compartir datos.",
        feeNote: "Soportado en Gumroad"
      }
    ],
    plans: {
      digital: {
        id: "digital",
        name: "Edición Digital",
        price: 14.90,
        oldPrice: 29.00,
        badge: "Acceso inmediato",
        checkoutUrl: "https://snicat.gumroad.com/l/mncdja", // Enlace real Gumroad (€14,90)
        features: [
          "Los 30 capítulos completos en español (8 Partes)",
          "Descarga permanente en PDF + EPUB (Kindle, móvil, tablet y PC)",
          "Acceso web optimizado + Glosario (24 términos) + 148 estudios",
          "Garantía de satisfacción de 14 días (100% sin riesgo)",
          "Actualizaciones menores de por vida"
        ]
      },
      complete: {
        id: "complete",
        name: "Edición Completa + Cuaderno 30 Días",
        price: 24.90,
        oldPrice: 49.00,
        badge: "Más popular en España",
        popular: true,
        checkoutUrl: "https://snicat.gumroad.com/l/ktentn", // Enlace real Gumroad (€24,90)
        features: [
          "Todo lo incluido en Edición Digital (PDF + EPUB + Web de por vida)",
          "Cuaderno 30 días interactivo (9 módulos) + PDF imprimible A4",
          "Tracker diario y Diagnóstico 8 sistemas (Día 1 vs Día 30)",
          "Biblioteca de 20 fórmulas verbales anti-manipulación (web + PDF)",
          "Chuleta ejecutiva de los 30 capítulos",
          "Garantía de satisfacción de 14 días sin preguntas"
        ]
      },
      pro: {
        id: "pro",
        name: "Pack Dominio Total",
        price: 49.00,
        oldPrice: 89.00,
        badge: "Mejor valor",
        checkoutUrl: "https://snicat.gumroad.com/l/jcgiyo", // Enlace real Gumroad (€49,00)
        features: [
          "Todo lo incluido en Edición Completa (PDF + EPUB + Cuaderno A4 + Web)",
          "Licencia de impresión en alta resolución (formato editorial 6×9 + A4)",
          "Actualizaciones de por vida (Ediciones 2026–2028)",
          "Soporte prioritario por correo (hola@senaryox.es)",
          "Guías bonus de Sueño, Enfoque Profundo y Negociación",
          "Garantía de satisfacción de 14 días sin preguntas"
        ]
      }
    }
  },

  // Analítica en tiempo real (Cloudflare Pages Functions + D1)
  // En producción (senaryox.pages.dev / senaryox.es) envía y lee en el mismo dominio (/api/event, /api/stats).
  // En pruebas locales (127.0.0.1 / localhost) no ensucia las estadísticas en vivo, pero el panel local lee datos reales de producción.
  analytics: {
    storageKey: "senaryox_analytics_events_v1",
    remoteEndpoint:
      typeof window !== "undefined" && window.location && window.location.protocol === "https:"
        ? (window.location.hostname === "senaryox.pages.dev" ||
           window.location.hostname === "senaryox.es" ||
           window.location.hostname === "www.senaryox.es" ||
           window.location.hostname.endsWith(".senaryox.pages.dev")
            ? "/api/event"
            : "https://senaryox.pages.dev/api/event")
        : "",
    remoteReadEndpoint:
      typeof window !== "undefined" && window.location &&
      (window.location.hostname === "senaryox.pages.dev" ||
       window.location.hostname === "senaryox.es" ||
       window.location.hostname === "www.senaryox.es" ||
       window.location.hostname.endsWith(".senaryox.pages.dev"))
        ? "/api/stats"
        : "https://senaryox.pages.dev/api/stats",
    livePollMs: 4000,
    ga4MeasurementId: "", // Ej: "G-XXXXXXXXXX" (opcional)
    freePreviewChapters: [1, 2] // Capítulos gratuitos de muestra antes del paywall
  }
};
