import { Router } from 'express';
import { z } from 'zod';
import { withTenant } from '../../db.js';
import { ah } from '../../lib/errors.js';
import { assertFeature, loadPlan } from '../../lib/plans.js';
import * as v from '../../lib/validators.js';
import { requirePerm } from '../../middleware/auth.js';
import { APPOINTMENT_SELECT } from '../../services/appointments.js';

const r = Router();

/** Indicadores do painel — todas as datas calculadas no fuso da empresa. */
r.get('/dashboard', requirePerm('dashboard.view'), ah(async (req, res) => {
  const own = req.auth.permissions.has('appointments.view_all') ? null : req.auth.staffId;
  const showMoney = req.auth.permissions.has('finance.view') || req.auth.permissions.has('reports.view');
  const data = await withTenant(req.auth.tenantId, async (db) => {
    const tz = await db.val('SELECT timezone FROM tenants WHERE id=$1', [req.auth.tenantId]);
    const S = own ? 'AND a.staff_id = $2' : '';
    const p = own ? [tz, own] : [tz];
    const local = `(a.starts_at AT TIME ZONE $1)`;
    const today = `(now() AT TIME ZONE $1)::date`;

    const k = await db.one(`
      SELECT
        count(*) FILTER (WHERE ${local}::date = ${today} AND a.status <> 'canceled')::int AS today,
        count(*) FILTER (WHERE a.starts_at > now() AND a.status IN ('scheduled','confirmed'))::int AS upcoming,
        count(*) FILTER (WHERE a.status='completed' AND date_trunc('month', ${local}) = date_trunc('month', now() AT TIME ZONE $1))::int AS completed_month,
        count(*) FILTER (WHERE a.status='canceled' AND date_trunc('month', ${local}) = date_trunc('month', now() AT TIME ZONE $1))::int AS canceled_month,
        count(*) FILTER (WHERE a.status='no_show' AND date_trunc('month', ${local}) = date_trunc('month', now() AT TIME ZONE $1))::int AS no_show_month,
        count(*) FILTER (WHERE date_trunc('month', ${local}) = date_trunc('month', now() AT TIME ZONE $1))::int AS total_month,
        COALESCE(sum(a.price_cents) FILTER (WHERE a.status='completed' AND ${local}::date = ${today}),0)::int AS revenue_today,
        COALESCE(sum(a.price_cents) FILTER (WHERE a.status='completed' AND date_trunc('month', ${local}) = date_trunc('month', now() AT TIME ZONE $1)),0)::int AS revenue_month
      FROM appointments a WHERE true ${S}`, p);
    const clients = await db.val('SELECT count(*) FROM clients');

    const next = await db.many(
      `${APPOINTMENT_SELECT} WHERE a.starts_at >= now() - interval '30 minutes' AND a.status IN ('scheduled','confirmed') ${own ? 'AND a.staff_id=$1' : ''}
       ORDER BY a.starts_at LIMIT 8`, own ? [own] : [],
    );

    const daily = await db.many(`
      WITH days AS (SELECT generate_series(${today} - 29, ${today}, interval '1 day')::date AS d)
      SELECT to_char(d.d, 'YYYY-MM-DD') AS date,
        count(a.id) FILTER (WHERE a.status <> 'canceled')::int AS appointments,
        count(a.id) FILTER (WHERE a.status = 'canceled')::int AS canceled,
        COALESCE(sum(a.price_cents) FILTER (WHERE a.status='completed'),0)::int AS revenue
      FROM days d LEFT JOIN appointments a ON ${local}::date = d.d ${S}
      GROUP BY d.d ORDER BY d.d`, p);

    const hours = await db.many(`
      SELECT extract(hour FROM ${local})::int AS hour, count(*)::int AS total
        FROM appointments a WHERE a.status <> 'canceled' AND a.starts_at > now() - interval '90 days' ${S}
       GROUP BY 1 ORDER BY 1`, p);

    const weekdays = await db.many(`
      SELECT extract(dow FROM ${local})::int AS weekday, count(*)::int AS total
        FROM appointments a WHERE a.status <> 'canceled' AND a.starts_at > now() - interval '90 days' ${S}
       GROUP BY 1 ORDER BY 1`, p);

    return { kpis: { ...k, clients }, next, daily, hours, weekdays };
  });
  const { kpis } = data;
  kpis.cancel_rate = kpis.total_month ? Math.round((kpis.canceled_month / kpis.total_month) * 1000) / 10 : 0;
  if (!showMoney) { delete kpis.revenue_today; delete kpis.revenue_month; data.daily.forEach((d) => delete d.revenue); }
  res.json(data);
}));

/** Relatórios por período (plano com recurso "reports"). */
r.get('/reports', requirePerm('reports.view'), ah(async (req, res) => {
  const q = z.object({ from: v.date, to: v.date }).parse(req.query);
  const out = await withTenant(req.auth.tenantId, async (db) => {
    const plan = await loadPlan(db, req.auth.tenantId);
    assertFeature(plan, 'reports');
    const tz = await db.val('SELECT timezone FROM tenants WHERE id=$1', [req.auth.tenantId]);
    const range = `(a.starts_at AT TIME ZONE $1)::date BETWEEN $2 AND $3`;
    const p = [tz, q.from, q.to];
    const summary = await db.one(`
      SELECT count(*)::int AS total,
        count(*) FILTER (WHERE status='completed')::int AS completed,
        count(*) FILTER (WHERE status='canceled')::int AS canceled,
        count(*) FILTER (WHERE status='no_show')::int AS no_show,
        COALESCE(sum(price_cents) FILTER (WHERE status='completed'),0)::int AS revenue,
        COALESCE(avg(price_cents) FILTER (WHERE status='completed'),0)::int AS avg_ticket,
        count(DISTINCT client_id)::int AS clients
      FROM appointments a WHERE ${range}`, p);
    const byService = await db.many(`
      SELECT s.name, count(*)::int AS total, COALESCE(sum(a.price_cents) FILTER (WHERE a.status='completed'),0)::int AS revenue
        FROM appointments a JOIN services s ON s.id=a.service_id WHERE ${range} AND a.status <> 'canceled'
       GROUP BY s.name ORDER BY total DESC LIMIT 15`, p);
    const byStaff = await db.many(`
      SELECT st.name, st.color, count(*)::int AS total,
             count(*) FILTER (WHERE a.status='completed')::int AS completed,
             COALESCE(sum(a.price_cents) FILTER (WHERE a.status='completed'),0)::int AS revenue
        FROM appointments a JOIN staff st ON st.id=a.staff_id WHERE ${range}
       GROUP BY st.name, st.color ORDER BY revenue DESC`, p);
    const newClients = await db.val(
      `SELECT count(*) FROM clients WHERE (created_at AT TIME ZONE $1)::date BETWEEN $2 AND $3`, p);
    const bySource = await db.many(`SELECT source, count(*)::int AS total FROM appointments a WHERE ${range} GROUP BY source`, p);
    const advanced = plan.features.advanced ? {
      topClients: await db.many(`
        SELECT c.name, count(*)::int AS visits, COALESCE(sum(a.price_cents),0)::int AS revenue
          FROM appointments a JOIN clients c ON c.id=a.client_id WHERE ${range} AND a.status='completed'
         GROUP BY c.id, c.name ORDER BY revenue DESC LIMIT 10`, p),
      retention: await db.one(`
        SELECT count(*) FILTER (WHERE n > 1)::int AS returning, count(*)::int AS total FROM (
          SELECT client_id, count(*) n FROM appointments a WHERE ${range} AND a.status='completed' GROUP BY client_id) x`, p),
    } : null;
    return { summary, byService, byStaff, newClients, bySource, advanced };
  });
  res.json(out);
}));

export default r;
