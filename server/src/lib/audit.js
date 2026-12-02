/** Registra atividade importante. Recebe o `db` da transação atual (respeita RLS). */
export async function audit(db, req, action, entity, entityId, meta) {
  const actor = req?.auth;
  await db.query(
    `INSERT INTO audit_logs (tenant_id, actor_type, actor_id, actor_name, action, entity, entity_id, meta, ip)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      actor?.tenantId ?? meta?.tenantId ?? null,
      actor?.kind ?? 'public',
      actor?.subjectId ?? null,
      actor?.name ?? null,
      action,
      entity ?? null,
      entityId ? String(entityId) : null,
      meta ? JSON.stringify(meta) : null,
      req?.ip ?? null,
    ],
  );
}
