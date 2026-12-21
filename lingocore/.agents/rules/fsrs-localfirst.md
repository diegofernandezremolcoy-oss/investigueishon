---
trigger: glob
globs: "src/lib/fsrs/**, src/db/**, src/features/review/**"
description: "Invariantes obligatorias para el motor de repetición espaciada ts-fsrs v6 y persistencia local-first en IndexedDB."
---

# Reglas de FSRS y Persistencia Local-First

1. Usa `DefaultScheduler` (o `fsrs()` con `FSRS-6/7` por defecto de `ts-fsrs` v6) con `desiredRetention: 0.90` por defecto (rango configurable permitido en UI: 0.75–0.95 con advertencia de carga si >0.92).
2. Los objetos `Card` de entrada son inmutables: guarda siempre el nuevo `result.card` y añade `result.revlog` de forma atómica en una transacción de Dexie.js (`db.transaction('rw', db.cards, db.revlogs, ...)`).
3. Implementa siempre la operación de deshacer usando `scheduler.rollback(...)` sobre el último `revlog`.
4. Toda tarjeta creada debe ser atómica: un solo significado objetivo, una oración contextual y metadatos de banda NGSL/CEFR y etiqueta opcional de interferencia L1.
5. Nunca implementes SM-2 ni cálculos manuales de intervalos fuera de `ts-fsrs`.
