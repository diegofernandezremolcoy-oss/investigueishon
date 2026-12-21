---
name: ingest-open-linguistics
description: "Ingiere y valida datos lingüísticos abiertos (NGSL 1.2, NGSL-S, CEFR-J, pares mínimos IPA y oraciones Tatoeba) hacia semillas locales offline con atribución de licencias. No usar para cambios de UI."
---

# Habilidad: Ingesta de Datos Lingüísticos Abiertos

## Protocolo de Ejecución
1. Verifica que `LICENSES.md` incluya atribución explícita para NGSL (CC BY-SA 4.0), CEFR-J (TUFS / CC BY-SA 4.0), Tatoeba (CC BY 2.0 FR, excluyendo audios sin licencia o NC), Wiktionary/kaikki.org (CC BY-SA 4.0) e ipa-dict/CMUdict.
2. Ejecuta los scripts reproducibles en `scripts/data/` respetando `>= 1s` entre llamadas a Tatoeba y cabeceras `User-Agent` en Wikipedia.
3. Valida el esquema JSON de los archivos generados en `public/data/seed/` antes de usarlos en la aplicación.
