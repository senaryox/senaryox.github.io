# SenaryoX — Trabajar con la Mente (Edición Español)

Sitio web editorial, lector interactivo de 30 capítulos, cuaderno práctico de 30 días, pasarela optimizada para España (Gumroad — Tarjeta / Apple Pay / Google Pay / PayPal con IVA 21% automático y garantía de 14 días), edición descargable PDF + EPUB, panel de analítica protegido solo por clave SHA-256 y kit de anuncios de YouTube (Shorts + Vídeo).

## Estructura del repositorio (listo para GitHub Pages)

- `index.html`, `styles.css`, `app.js` — Sitio principal en español + lector + cuaderno + checkout España.
- `config.js` — Configuración de dominio, precios EUR (IVA 21% incl.), Payment Links y endpoint de analítica.
- `data/` — Traducción al español de la Introducción, 30 Capítulos, Conclusión, 8 módulos del cuaderno, 20 fórmulas verbales, glosario (24) y **148 referencias científicas**.
- `analytics/` — Panel privado protegido **únicamente por clave SHA-256** (la clave real NO está en este repositorio).
- `marketing/youtube-ads-kit.md` — Campaña completa de YouTube Shorts y Vídeo In-Stream para España con UTM.
- `.github/workflows/deploy.yml` — Despliegue automático en GitHub Pages.

## 1. Publicación en Cloudflare Pages + GitHub (`https://senaryox.pages.dev/`)

1. Repositorio público en GitHub: `https://github.com/senaryox/senaryox.github.io`.
2. Sitio principal en vivo (Cloudflare Pages, HTTPS, rápido en España): `https://senaryox.pages.dev/` y analítica: `https://senaryox.pages.dev/analytics/`.
3. Espejo automático en GitHub Pages: `https://senaryox.github.io/`.

## 2. Pagos reales (Gumroad — Merchant of Record, 3/3 activos)

- Digital (€14,90): `https://snicat.gumroad.com/l/mncdja` → `https://senaryox.pages.dev/success.html?plan=digital&method=card`
- Completa (€24,90): `https://snicat.gumroad.com/l/ktentn` → `https://senaryox.pages.dev/success.html?plan=complete&method=card`
- Pro (€49,00): `https://snicat.gumroad.com/l/jcgiyo` → `https://senaryox.pages.dev/success.html?plan=pro&method=card`

## 3. Acceso solo por clave + acceso sin clave en tu PC

- En GitHub solo existe el hash SHA-256 en `analytics/auth-config.js`.
- Cualquier otra persona ve una pantalla bloqueada que exige la clave maestra.
- En **tu PC**, tu clave privada y los lanzadores de un solo clic están guardados fuera del repositorio en:
  `C:\Users\user\.gemini\antigravity\scratch\senaryox-private\`
  - `Open-SenaryoX-Analytics.bat` (abre localmente sin pedir clave)
  - `Open-SenaryoX-Analytics-Online.bat` (abre la versión GitHub Pages y guarda la sesión permanente en tu PC)
