# RutasIca — backend (Node + Express + SQLite)
## Ejecutar
1. `npm install`  2. `cp .env.example .env` y completa JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD  3. `npm start`  → http://localhost:3000/mapa.html
## Odoo
Con ODOO_* definidas, cada envío de /api/contact crea un `crm.lead` con etiqueta Afiliación, Empleo o Sugerencia. Sin ellas, funciona en modo DEMOSTRACIÓN (solo guarda en la base local). Usa una clave API de Odoo, no la contraseña.
## Publicar (ver DEPLOY.md para Render o VPS con Docker)
Render, Railway o Fly.io: comando `npm start`, variables de entorno del .env, NODE_ENV=production, y un disco persistente para `rutasica.db` (o cambia a PostgreSQL).
## Endpoints
Públicos: GET /api/places, /api/businesses, /api/jobs · POST /api/jobs/:id/apply, /api/contact, /api/register, /api/login
Propietario: /api/my/businesses, /api/my/jobs (solo sus propios recursos) · Admin: /api/admin/stats, /pending, /contacts, POST /businesses/:id/approve
## Pendiente
Subida de fotos, favoritos en el servidor y verificar coordenadas. El frontend (public/index.html) ya usa estos endpoints.
