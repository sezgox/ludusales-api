# Dataset QA del portal — 14 diciembre 2026

`qa-staging.cjs` genera datos ficticios para los 82 requisitos sin datos en la auditoría inicial. No conecta a Cloudflare ni ejecuta SQL. Usa el motor de cálculo y valida la configuración antes de escribir los archivos.

Tres empresas independientes: Completo, Individual y Equipos. Cada una tiene 24 participantes, cuatro equipos, seis misiones (cinco modalidades y una futura), 17 reglas de insignias, mínimos, desempates, rachas y siete premios. Completo añade tres retos cerrados. Los activos tienen diez publicaciones entre el 16 de noviembre y el 14 de diciembre; finalizan el 15 de enero de 2027.

Generar desde la raíz del backend:

```powershell
rtk proxy node seed/qa-staging.cjs
```

La salida privada queda fuera del repositorio, en `../revision-2026-12-14/qa-private`: SQL y códigos aleatorios. El manifiesto sin credenciales queda en `../revision-2026-12-14/qa-manifest.json`. No versionar SQL ni códigos.

Se aplicó exclusivamente a `ludusales-db-staging` (`75cfddcb-784f-44d4-8fc5-3f387a5b4e9b`). Namespace público `82141226-*`; IDs internos de empresa 10001–10003, retos 10101–10103 y 10201–10203, participantes 20001–20224. Verificar que esos IDs estén libres antes de reutilizar en otra base. Las inserciones son idempotentes, no borran ni reemplazan datos existentes.

Los datos iniciales son instantáneas calculadas; no se deben presentar como prueba de haber importado 36 Excel por la interfaz. Los archivos `QA-both.xlsx`, `QA-individual.xlsx` y `QA-teams.xlsx` permiten probar una publicación real posterior, su descarga y reversión. Los casos de borrar/desactivar configuración, privacidad, empate y retroceso deben comprobarse en estas empresas QA.

Despliegue de integración: push a `staging` en GitHub. Cloudflare ejecuta los scripts `preview:staging`, conservando los secretos del Preview existente. El despliegue directo con el OAuth local puede carecer de acceso a Worker Previews aunque D1 y R2 funcionen.
