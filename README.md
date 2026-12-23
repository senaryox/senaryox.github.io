# SenaryoX — Trabajar con la Mente (Edición Español)

Sitio web editorial, lector interactivo de 30 capítulos, cuaderno práctico de 30 días, pasarela optimizada para España (Stripe + Bizum / Tarjeta / Apple Pay / Google Pay / PayPal), panel de analítica protegido solo por clave SHA-256 y kit de anuncios de YouTube (Shorts + Vídeo).

## Estructura del repositorio (listo para GitHub Pages)

- `index.html`, `styles.css`, `app.js` — Sitio principal en español + lector + cuaderno + checkout España.
- `config.js` — Configuración de dominio, precios EUR (IVA 21% incl.), Payment Links y endpoint de analítica.
- `data/` — Traducción al español de la Introducción, 30 Capítulos, Conclusión, 8 módulos del cuaderno, 20 fórmulas verbales, glosario (24) y **148 referencias científicas**.
- `analytics/` — Panel privado protegido **únicamente por clave SHA-256** (la clave real NO está en este repositorio).
- `marketing/youtube-ads-kit.md` — Campaña completa de YouTube Shorts y Vídeo In-Stream para España con UTM.
- `.github/workflows/deploy.yml` — Despliegue automático en GitHub Pages.

## 1. Publicar en GitHub Pages (`https://jjsnicat.github.io/senaryox/`)

1. Repositorio público en GitHub: `https://github.com/jjsnicat/senaryox`.
2. Sube el contenido de la carpeta `senaryox/` (NUNCA subas `senaryox-private/`).
3. Ve a **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. En menos de 1 minuto tu sitio estará online en `https://jjsnicat.github.io/senaryox/` y tu panel de analítica en `https://jjsnicat.github.io/senaryox/analytics/`.
5. **Dominio propio recomendado para España:** compra **`senaryox.es`** (o `senaryox.com`), renombra `CNAME.example` a `CNAME` y apunta el registro DNS `A` a las IPs oficiales de GitHub Pages (`185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`) y `CNAME www` → `jjsnicat.github.io`.

## 2. Activar pagos reales en España (Gumroad — Merchant of Record)

1. Crea tu cuenta en [Gumroad](https://gumroad.com) y configura tu método de cobro.
2. Crea **3 productos digitales** en EUR (IVA 21% UE gestionado automáticamente por Gumroad):
   - `Edición Digital` — **€14,90**
   - `Edición Completa + Cuaderno 30 Días` — **€24,90**
   - `Pack Dominio Total` — **€49,00**
3. En cada producto (Content / Settings), pon la URL de redirección tras compra:
   - Digital: `https://jjsnicat.github.io/senaryox/success.html?plan=digital&method=card`
   - Completa: `https://jjsnicat.github.io/senaryox/success.html?plan=complete&method=card`
   - Pro: `https://jjsnicat.github.io/senaryox/success.html?plan=pro&method=card`
4. Pega los 3 enlaces públicos de Gumroad en `config.js` → `payments.plans.<plan>.checkoutUrl` y cambia `demoMode: false`.

## 3. Acceso solo por clave + acceso sin clave en tu PC

- En GitHub solo existe el hash SHA-256 en `analytics/auth-config.js`.
- Cualquier otra persona ve una pantalla bloqueada que exige la clave maestra.
- En **tu PC**, tu clave privada y los lanzadores de un solo clic están guardados fuera del repositorio en:
  `C:\Users\user\.gemini\antigravity\scratch\senaryox-private\`
  - `Open-SenaryoX-Analytics.bat` (abre localmente sin pedir clave)
  - `Open-SenaryoX-Analytics-Online.bat` (abre la versión GitHub Pages y guarda la sesión permanente en tu PC)
