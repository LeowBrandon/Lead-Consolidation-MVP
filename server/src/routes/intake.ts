import type { HttpApp } from '../http/router.ts';
import type { IntakeResult } from '../../../shared/types.ts';
import type { Database } from '../db/connection.ts';
import { parseInboundEmail, type EmailIntakePayload } from '../engine/emailParser.ts';
import type { RawLeadInput } from '../engine/normalizer.ts';
import { executeIntakePipeline } from '../engine/pipeline.ts';
import { requirePermission } from '../middleware/rbac.ts';

function parseCsvRows(csvText: string): RawLeadInput[] {
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let closedQuote = false;
  const finishField = () => {
    row.push(field.trim());
    field = '';
    closedQuote = false;
  };
  const finishRow = () => {
    finishField();
    if (row.length > 1 || row[0]) records.push(row);
    row = [];
  };
  const content = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < content.length; i++) {
    const char = content[i];
    if (quoted) {
      if (char === '"' && content[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        closedQuote = true;
      } else {
        field += char;
      }
    } else if (char === ',') {
      finishField();
    } else if (char === '\n' || char === '\r') {
      finishRow();
      if (char === '\r' && content[i + 1] === '\n') i++;
    } else if (char === '"' && !field.trim() && !closedQuote) {
      field = '';
      quoted = true;
    } else if (char === '"' || (closedQuote && char.trim())) {
      throw new Error('Invalid quoting in CSV batch.');
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error('Unclosed quoted field in CSV batch.');
  finishRow();
  const [header, ...data] = records;
  if (!header) return [];
  const headers = header.map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, '_'));
  const rows: RawLeadInput[] = [];

  for (const vals of data) {
    if (vals.length > headers.length) throw new Error('CSV record has more fields than its header.');
    const rec: Record<string, string> = Object.create(null);
    headers.forEach((h, idx) => {
      rec[h] = vals[idx] ?? '';
    });
    rows.push({
      lead_name: rec.lead_name || rec.name || rec.opportunity || '',
      company: rec.company || rec.organization || rec.company_name || '',
      contact_name: rec.contact_name || rec.contact || '',
      email: rec.email || rec.contact_email || '',
      phone: rec.phone || rec.telephone || rec.mobile || '',
      country_region: rec.country_region || rec.country || rec.region || '',
      industry: rec.industry || rec.sector || '',
      product_interest: rec.product_interest || rec.product || rec.service || '',
      lead_type: rec.lead_type || rec.segment || 'Enterprise',
      priority: rec.priority || 'Normal',
      lead_source: rec.lead_source || rec.source || 'Structured File Import',
      intake_channel: 'API / CRM',
      lead_description: rec.lead_description || rec.description || rec.notes || '',
    });
  }
  return rows;
}

export function registerIntakeRoutes(app: HttpApp, db: Database): void {
  // Channel 1 — Web / Microsoft Form
  app.post(
    '/api/intake/form',
    { preHandler: [requirePermission('lead:create')] },
    async (req, reply) => {
      const body = (req.body ?? {}) as RawLeadInput;
      const result = executeIntakePipeline(
        db,
        {
          ...body,
          lead_source: body.lead_source || 'Web Form',
          intake_channel: 'Web Form',
        },
        {
          channel: 'Web Form',
          actorName: req.actor.name,
          actorRole: req.actor.role,
          rawPayload: body,
        },
      );
      return reply.code(201).send(result);
    },
  );

  // Channel 2 — Live Email Parse Preview (no DB write)
  app.post('/api/intake/email/preview', async (req) => {
    const payload = (req.body ?? { body: '' }) as EmailIntakePayload;
    const extracted = parseInboundEmail(payload);
    return { extracted };
  });

  // Channel 2 — Inbound Email Intake
  app.post(
    '/api/intake/email',
    { preHandler: [requirePermission('lead:create')] },
    async (req, reply) => {
      const payload = (req.body ?? { body: '' }) as EmailIntakePayload;
      const extracted = parseInboundEmail(payload);
      const result = executeIntakePipeline(db, extracted, {
        channel: 'Email',
        actorName: `Email Intake (${req.actor.name})`,
        actorRole: req.actor.role,
        rawPayload: payload,
      });
      return reply.code(201).send({ ...result, extracted });
    },
  );

  // Channel 3 — Existing System / CRM API
  app.post(
    '/api/intake/api',
    { preHandler: [requirePermission('lead:create')] },
    async (req, reply) => {
      const body = (req.body ?? {}) as RawLeadInput & { source_system?: string };
      const idempotencyKey = String(req.headers['idempotency-key'] ?? '').trim() || undefined;
      const apiSource = String(req.headers['x-api-source'] ?? body.source_system ?? '').trim();

      const result = executeIntakePipeline(
        db,
        {
          ...body,
          lead_source: body.lead_source || (apiSource ? 'CRM Sync' : 'API Integration'),
          intake_channel: 'API / CRM',
        },
        {
          channel: 'API / CRM',
          actorName: apiSource ? `API (${apiSource})` : `API Integration (${req.actor.name})`,
          actorRole: req.actor.role,
          rawPayload: body,
          idempotencyKey,
        },
      );
      return reply.code(201).send(result);
    },
  );

  // Channel 3 — Structured File Batch Import (CSV or JSON array)
  app.post(
    '/api/intake/batch',
    { preHandler: [requirePermission('lead:create')] },
    async (req, reply) => {
      const body = (req.body ?? {}) as { format?: 'csv' | 'json'; content?: string; records?: RawLeadInput[] };
      let rows: RawLeadInput[] = [];

      if (Array.isArray(body.records)) {
        rows = body.records;
      } else if (body.format === 'csv' && typeof body.content === 'string') {
        try {
          rows = parseCsvRows(body.content);
        } catch (err) {
          return reply.code(400).send({ error: (err as Error).message });
        }
      } else if (typeof body.content === 'string') {
        try {
          const parsed = JSON.parse(body.content);
          rows = Array.isArray(parsed) ? parsed : [parsed];
        } catch {
          return reply.code(400).send({ error: 'Invalid JSON batch payload.' });
        }
      }

      if (rows.length === 0) {
        return reply.code(400).send({ error: 'No valid records found in batch payload.' });
      }
      if (rows.length > 500) {
        return reply.code(400).send({ error: 'Batch size exceeds 500 records per request.' });
      }

      if (rows.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) {
        return reply.code(400).send({ error: 'Each batch record must be an object.' });
      }

      const results: IntakeResult[] = db.transaction(() =>
        rows.map((row) => executeIntakePipeline(
          db,
          {
            ...row,
            lead_source: row.lead_source || 'Structured File Import',
            intake_channel: 'API / CRM',
          },
          {
            channel: 'API / CRM',
            actorName: `Batch Import (${req.actor.name})`,
            actorRole: req.actor.role,
            rawPayload: row,
          },
        )),
      );

      const summary = {
        total: results.length,
        assigned: results.filter((r) => r.lead.status === 'Assigned').length,
        validationFailed: results.filter((r) => r.lead.status === 'Validation Failed').length,
        duplicateReview: results.filter((r) => r.lead.status === 'Duplicate Review').length,
        assignmentFailed: results.filter((r) => r.lead.status === 'New' && r.lead.exception_flag).length,
      };

      return reply.code(201).send({ summary, results });
    },
  );

  // Recent Intake Records Audit
  app.get('/api/intake/records', async (req) => {
    const q = req.query as { limit?: string };
    const requested = Number(q.limit ?? 30);
    const limit = Number.isFinite(requested) ? Math.min(100, Math.max(1, Math.trunc(requested))) : 30;
    const rows = req.actor.role === 'Management'
      ? db.all('SELECT intake_id, lead_id, channel, status, processing_ms, created_at FROM intake_records ORDER BY id DESC LIMIT ?', limit)
      : req.actor.role === 'Lead User'
        ? db.all(
            `SELECT i.* FROM intake_records i JOIN leads l ON l.lead_id = i.lead_id
             WHERE l.assigned_owner_id = ? OR l.backup_owner_id = ? OR l.created_by = ?
             ORDER BY i.id DESC LIMIT ?`,
            req.actor.id, req.actor.id, req.actor.name, limit,
          )
        : db.all('SELECT * FROM intake_records ORDER BY id DESC LIMIT ?', limit);
    return { records: rows };
  });
}
