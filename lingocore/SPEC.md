# SPEC.md — LingoCore (Entrenador Personal de Inglés Local-First)

## 1. Visión y Principios Pedagógicos
Entrenador personal de inglés para hispanohablantes basado en evidencia SLA:
- **Cuatro Pilares de Paul Nation (25/25/25/25)**: Input enfocado en significado, Output enfocado en significado, Aprendizaje enfocado en lengua (FSRS + interferencia L1), Desarrollo de fluidez (Shadowing 3 etapas + 4/3/2).
- **Open Learner Model + SDT**: Analítica descriptiva, diagnóstica, predictiva y prescriptiva (tarjeta única "Sesión recomendada de hoy"). Cero mecánicas punitivas (sin vidas/corazones, sin rankings competitivos, sin castigos por racha).
- **Calibración honesta MCER**: A1 (90–100 h), A2 (180–200 h), B1 (350–400 h), B2 (500–600 h), C1 (700–800 h), C2 (1,000–1,200 h).
- **Retroalimentación correctiva por Prompts (Lyster & Saito)**: Pista metalingüística -> oportunidad de autocorrección -> contraste en español solo tras segundo fallo o solicitud.
- **Taxonomía L1 Español**: `vowel_contrast`, `schwa_rhythm`, `consonant_cluster`, `pro_drop`, `word_order`, `verb_morphology`, `preposition_article`, `false_cognate`.

## 2. Arquitectura Técnica
- Next.js (App Router) + React 19 + TypeScript (`strict: true`) + Tailwind CSS + SVG charts (un solo eje Y, sin radar ni ejes duales).
- Persistencia local-first en IndexedDB con Dexie.js (`cards`, `revlogs`, `studySessions`, `l1Errors`, `settings`, `dictionaryCache`).
- Repetición espaciada: `ts-fsrs` v6 (`desiredRetention: 0.90`, `enableShortTerm: true`, `learningSteps: ['1m', '10m']`, `relearningSteps: ['10m']`, `enableFuzz: true`), revlogs inmutables y `rollback()`.
- Voz híbrida (`src/lib/speech/`): Web Speech API (fallback gratis), adaptador WebGPU opcional (solo con `navigator.gpu` + consentimiento explícito), conectores BYOK vía Route Handlers (`src/app/api/azure-pronunciation`, `src/app/api/tutor`).
- Proxy LanguageTool (`src/app/api/languagetool`) con `language=en-US`, `motherTongue=es`, `level=picky`, rate-limit <=18 req/min, troceo >20 KB y reglas locales de respaldo.
- Proxy Wikipedia REST API (`src/app/api/wikipedia`) con `User-Agent` propio.

## 3. No-Objetivos (v1)
- Sin autenticación obligatoria, pagos, suscripciones ni BD remota obligatoria.
- Sin redes sociales, rankings competitivos, avatares 3D ni vidas/corazones.
- Sin descarga automática de modelos/corpus >50 MB sin consentimiento explícito.
- Sin claves API de terceros en el cliente.

## 4. Criterios de Aceptación
- Fase 1: `npm run typecheck` y `npm test` pasan (FSRS `newCard`, `preview`, `review`, `rollback`, revlogs en Dexie, cobertura NGSL exacta).
- Fase 2: Dashboard Open Learner Model + Test adaptativo NGSL, 0 errores consola, responsive 1280px y 390px.
- Fase 3: Sesión FSRS productiva (cloze, dictado, pares mínimos IPA) con `rollback()` y actualización en tiempo real.
- Fase 4: Lector graduado con cobertura NGSL (<95% alerta / 95–98% óptimo), glosas pop-up + "Añadir a FSRS en 1 clic", Shadowing 3 etapas (5 ciclos) y 4/3/2 con MediaRecorder.
- Fase 5: Taller de escritura con LanguageTool `motherTongue=es` + Prompts de autocorrección, Tutor IA 4 capas, Exportación/Importación JSON, Acerca de/Licencias.
