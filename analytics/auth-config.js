/**
 * SenaryoX Analytics — Configuración de Seguridad (Solo Clave).
 *
 * IMPORTANTE: En este archivo público de GitHub Pages SOLO se guarda el hash SHA-256
 * de tu clave maestra. La clave real en texto plano NUNCA se sube a GitHub.
 *
 * Tu clave real privada y el lanzador sin clave para tu PC están guardados en:
 *   C:\Users\user\.gemini\antigravity\scratch\senaryox-private\
 */
window.SENARYOX_AUTH = {
  // SHA-256 de la clave maestra (actualiza este valor si rotas tu clave)
  keyHashSha256: "b862520c017bc863bb4dc5005e610b461993d01b4b529f72d77630c1e8586b9d",
  sessionStorageKey: "senaryox_admin_session_v1",
  trustedPcFlagKey: "senaryox_trusted_pc_v1",
  // Tiempo de sesión tras autenticación: persistente en este PC (365 días)
  sessionTtlMs: 365 * 24 * 60 * 60 * 1000
};
