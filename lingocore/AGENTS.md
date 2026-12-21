# LingoCore — Reglas del Repositorio

## Stack y Entorno
- Next.js (App Router) + React 19 + TypeScript (`strict: true`, prohibido `any` implícito).
- Runtime requerido: Node.js >=24.0.0 (requerido por `ts-fsrs` v6).
- Persistencia primaria: IndexedDB mediante Dexie.js (`src/db/`). Nunca acoplar componentes UI directamente a APIs externas sin capa de repositorio y caché local.
- Pruebas: Vitest + `fake-indexeddb` (`npm test`). Verificación visual obligatoria con `/browser` tras cambios de UI.

## Guardrails de Producto y Pedagogía
- Toda funcionalidad nueva debe mapearse a uno de los Cuatro Pilares de Paul Nation (`input`, `output`, `language`, `fluency`) y registrar minutos de estudio en `studySessions`.
- Prohibido implementar sistemas punitivos (vidas/corazones), leaderboards globales competitivos o penalizaciones de racha.
- Nunca exponer claves API de terceros (Azure, Gemini) en el bundle del cliente (`NEXT_PUBLIC_*`). Usar siempre Route Handlers en `src/app/api/`.
- Citar y preservar atribución de licencias de datasets abiertos (NGSL, CEFR-J, Tatoeba CC BY 2.0 FR, Wiktionary CC BY-SA 4.0) en `LICENSES.md` y en la vista "Acerca de".
