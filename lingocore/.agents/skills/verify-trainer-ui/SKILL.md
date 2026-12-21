---
name: verify-trainer-ui
description: "Ejecuta la verificación completa del entrenador personal (Vitest, TypeScript y auditoría visual con /browser en escritorio y móvil 390px). No usar para cambios exclusivos de documentación Markdown."
---

# Habilidad: Verificación Integral de LingoCore

## Protocolo de Ejecución
1. Ejecuta `npm run typecheck` y `npm test` en terminal. Si alguna prueba falla, corrige el defecto antes de abrir el navegador.
2. Levanta el servidor local (`npm run dev`) en segundo plano si no está activo en `http://localhost:3000`.
3. Invoca el subagente navegador (`/browser`) con estas comprobaciones exactas:
   - Cargar `http://localhost:3000` en viewport escritorio (1280x800) y verificar cero errores en consola y cero peticiones fallidas (HTTP 4xx/5xx).
   - Cambiar el viewport a móvil (390x844), verificar que no existe desbordamiento horizontal (`scrollWidth <= clientWidth`) y capturar pantalla del panel principal.
   - Ejecutar el flujo crítico de la fase actual (ej. responder una tarjeta FSRS, abrir una glosa en el lector o enviar una frase a revisión).
4. Resume los resultados, adjunta las capturas y sugiere compactar el contexto antes de pasar a la siguiente fase.
