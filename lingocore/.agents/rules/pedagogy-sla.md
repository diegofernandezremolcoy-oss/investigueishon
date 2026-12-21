---
trigger: model_decision
description: "Aplicar al diseñar prompts del tutor IA, corrección de escritura, módulos de lectura, shadowing o diagnósticos para hispanohablantes."
---

# Reglas Pedagógicas de SLA e Interferencia L1 Español

1. **Retroalimentación correctiva (Prompts > Recasts)**: El tutor IA nunca debe corregir pasivamente de inmediato. Paso 1: indicar que hay un error y ofrecer una pista metalingüística concisa (p. ej. falta de sujeto obligatorio o falso cognado). Paso 2: dar una oportunidad de autocorrección al usuario. Paso 3: solo si falla de nuevo o pide ayuda, mostrar la forma correcta con contraste breve en español.
2. **Arquitectura de prompt de 4 capas**: Separar siempre Global Context, Instructional Logic (política de Prompts), Adaptive Variables (nivel MCER, banda NGSL y top-3 errores L1 del usuario) y evaluación JSON post-sesión.
3. **Cobertura léxica**: En el lector extensivo, calcular cobertura sobre palabras totales (tokens) normalizadas y lematizadas contra NGSL + palabras marcadas como conocidas por el usuario. Mostrar advertencia si la cobertura es <95% y destacar zona óptima entre 95% y 98%.
4. **Shadowing**: Estructurar sesiones en 3 pasos (Murmullo -> Lectura paralela -> Shadowing de contenido) y limitar a 5 repeticiones recomendadas por pasaje corto.
5. **Taxonomía L1 obligatoria**: Etiquetar los errores detectados en una de estas categorías: `vowel_contrast`, `schwa_rhythm`, `consonant_cluster`, `pro_drop`, `word_order`, `verb_morphology`, `preposition_article`, `false_cognate`.
