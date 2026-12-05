# Publicar RutasIca en su propio servidor
Necesitas un servidor que ejecute Node de forma permanente y un disco que no se borre (la base de datos es el archivo rutasica.db). Elige UNA opción.

## Opción A: Render (la más simple, da un enlace público https)
1. Sube esta carpeta a un repositorio de GitHub (el `.gitignore` ya excluye `.env` y la base de datos).
2. En render.com: New → Blueprint → elige el repositorio. Lee `render.yaml`.
3. Completa ADMIN_EMAIL y ADMIN_PASSWORD (y ODOO_* cuando los tengas). JWT_SECRET se genera solo.
4. Al terminar, Render te da `https://rutasica.onrender.com` (o similar). Ábrelo desde cualquier celular.
Nota: necesita un plan de pago con disco; en el gratuito los datos se pierden al reiniciar.

## Opción B: tu propio VPS (Ubuntu) con dominio propio
1. Apunta el dominio (registro A) a la IP del VPS.
2. En el VPS: instala Docker, sube la carpeta y ejecuta:
   `cp .env.example .env` (edítalo) y agrega la línea `DOMAIN=rutasica.pe`
   `docker compose up -d --build`
3. Caddy obtiene y renueva el certificado HTTPS automáticamente. Abre https://tu-dominio.

## Después de publicar
- Comprueba `https://tu-dominio/health` → `{"ok":true}`.
- Entra con ADMIN_EMAIL/ADMIN_PASSWORD, y desde "Mi panel" aprueba negocios.
- Copias de seguridad (VPS), diario con cron:
  `docker compose exec app node -e "require('better-sqlite3')"` no basta; usa:
  `docker run --rm -v rutasica_rutasica-data:/data -v $PWD/backups:/b alpine cp /data/rutasica.db /b/rutasica-$(date +%F).db`
- Actualizar: `git pull && docker compose up -d --build`.
