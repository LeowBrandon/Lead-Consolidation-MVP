import type { RawLeadInput } from './normalizer.ts';

export interface EmailIntakePayload {
  from?: string;
  subject?: string;
  body: string;
}

/**
 * Extracts structured lead fields from incoming Channel 2 Email messages
 * (supports both key-value email templates and semi-structured inquiry prose).
 */
export function parseInboundEmail(payload: EmailIntakePayload): RawLeadInput {
  const body = payload.body ?? '';
  const subject = (payload.subject ?? '').trim();
  const from = (payload.from ?? '').trim();

  const extractField = (labels: string[]): string => {
    for (const label of labels) {
      const regex = new RegExp(`^\\s*${label}\\s*[:\\-]\\s*(.+)$`, 'im');
      const match = body.match(regex);
      if (match?.[1]) {
        return match[1].trim();
      }
    }
    return '';
  };

  // Extract email from structured line, body regex, or From header
  let email = extractField(['Email', 'Contact Email', 'Work Email', 'E-mail']);
  if (!email) {
    const emailInFrom = from.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
    const emailInBody = body.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
    email = emailInBody?.[1] ?? emailInFrom?.[1] ?? '';
  }

  let contactName = extractField(['Contact Name', 'Contact', 'Name', 'Sender', 'Full Name']);
  if (!contactName && from) {
    const displayMatch = from.match(/^([^<@]+)</);
    if (displayMatch?.[1]) {
      contactName = displayMatch[1].replace(/["']/g, '').trim();
    }
  }

  let phone = extractField(['Phone', 'Tel', 'Mobile', 'Telephone', 'Contact Number']);
  if (!phone) {
    const phoneMatch = body.match(/(\+?\d[\d\s\-()]{7,18}\d)/);
    if (phoneMatch?.[1]) phone = phoneMatch[1].trim();
  }

  const company = extractField(['Company', 'Organization', 'Company Name', 'Account']);
  let product = extractField(['Product', 'Product / Service Interest', 'Product Interest', 'Service', 'Interest']);
  if (!product) {
    const combined = `${subject} ${body}`.toLowerCase();
    if (/\b(cloud|azure|aws|migration)\b/.test(combined)) product = 'Cloud';
    else if (/\b(security|cyber|soc|siem|zero trust)\b/.test(combined)) product = 'Security';
    else if (/\b(data|warehouse|lakehouse|power bi|etl)\b/.test(combined)) product = 'Data';
    else if (/\b(ai|analytics|machine learning|copilot)\b/.test(combined)) product = 'AI & Analytics';
    else if (/\b(erp|sap|dynamics|enterprise suite)\b/.test(combined)) product = 'ERP / Enterprise Suite';
    else if (/\b(managed services|support|outsourc)\b/.test(combined)) product = 'Managed Services';
  }

  let region = extractField(['Country / Region', 'Country', 'Region', 'Location']);
  if (!region) {
    const combined = `${subject} ${body}`.toLowerCase();
    if (/\b(malaysia|kuala lumpur|penang|johor|selangor|sdn bhd)\b/.test(combined)) region = 'Malaysia';
    else if (/\b(singapore|pte ltd)\b/.test(combined)) region = 'Singapore';
    else if (/\b(indonesia|jakarta)\b/.test(combined)) region = 'Indonesia';
    else if (/\b(thailand|bangkok)\b/.test(combined)) region = 'Thailand';
    else if (/\b(vietnam|hanoi|ho chi minh)\b/.test(combined)) region = 'Vietnam';
    else if (/\b(philippines|manila)\b/.test(combined)) region = 'Philippines';
  }

  const industry = extractField(['Industry', 'Sector']);
  const leadType = extractField(['Lead Type', 'Segment', 'Tier']) || 'Enterprise';
  const priority = extractField(['Priority', 'Urgency']) || (/\burgent|asap|critical\b/i.test(`${subject} ${body}`) ? 'High' : 'Normal');
  const leadName =
    extractField(['Lead Name', 'Opportunity', 'Project', 'Subject']) ||
    subject.replace(/^(re|fwd?)\s*:\s*/i, '').trim() ||
    (company && product ? `${company} — ${product} Inquiry` : '');
  const description = extractField(['Description', 'Notes', 'Requirements', 'Message']) || body.trim();

  return {
    lead_name: leadName,
    company,
    contact_name: contactName,
    email,
    phone,
    country_region: region,
    industry,
    product_interest: product,
    lead_type: leadType,
    priority,
    lead_source: 'Inbound Email',
    intake_channel: 'Email',
    lead_description: description,
  };
}
