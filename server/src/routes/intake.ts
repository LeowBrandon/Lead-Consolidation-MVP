import type { HttpApp } from '../http/router.ts';
import type { IntakeResult } from '../../../shared/types.ts';
import type { Database } from '../db/connection.ts';
import { parseInboundEmail, type EmailIntakePayload } from '../engine/emailParser.ts';
import type { RawLeadInput } from '../engine/normalizer.ts';
import { executeIntakePipeline } from '../engine/pipeline.ts';
import { requirePermission } from '../middleware/rbac.ts';

function parseCsvRows(csvText: string): RawLeadInput[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const splitCsvLine = (line: string): string[] => {
    const out: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    out.push(current.trim());
    return out;
  };

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, '_'));
  const rows: RawLeadInput[] = [];

  for (let i = 1; i < lines.length; i++) {
    const vals = splitCsvLine(lines[i]);
    const rec: Record<string, string> = {};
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
        rows = parseCsvRows(body.content);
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

      const results: IntakeResult[] = [];
      for (const row of rows) {
        results.push(
          executeIntakePipeline(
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
          ),
        );
      }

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
    const limit = Math.min(100, Math.max(1, Number(q.limit ?? 30)));
    const rows = db.all('SELECT * FROM intake_records ORDER BY id DESC LIMIT ?', limit);
    return { records: rows };
  });
}
