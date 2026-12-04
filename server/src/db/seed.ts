import type { Database } from './connection.ts';
import { DEFAULT_CONFIG, addBusinessHours, runSlaSweep } from '../engine/sla.ts';
import { executeIntakePipeline } from '../engine/pipeline.ts';
import type { IntakeChannel } from '../../../shared/types.ts';

export function seedCoreReferenceData(db: Database): void {
  const userCount = db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM users')?.cnt ?? 0;
  if (userCount > 0) return;

  db.transaction(() => {
    // Default System Config
    const cfgEntries: Array<[string, string]> = [
      ['sla_default_business_hours', String(DEFAULT_CONFIG.sla_default_business_hours)],
      ['sla_approaching_threshold_hours', String(DEFAULT_CONFIG.sla_approaching_threshold_hours)],
      ['sla_escalation_overdue_hours', String(DEFAULT_CONFIG.sla_escalation_overdue_hours)],
      ['business_hour_start', String(DEFAULT_CONFIG.business_hour_start)],
      ['business_hour_end', String(DEFAULT_CONFIG.business_hour_end)],
      ['load_balancing_strategy', DEFAULT_CONFIG.load_balancing_strategy],
    ];
    for (const [k, v] of cfgEntries) {
      db.run('INSERT OR REPLACE INTO system_config (key, value) VALUES (?, ?)', k, v);
    }

    // Users covering all 5 RBAC roles & every team from Proposal Section 7 & 15
    const users = [
      ['usr-admin-1', 'Leow Jin Tao', 'jintao.leow@leadflow.my', 'Administrator', 'Platform Operations', 'Malaysia', 'Governance', 1, 20],
      ['usr-mgmt-1', 'Faridah Aziz', 'faridah.aziz@leadflow.my', 'Management', 'Executive Leadership', 'Malaysia', 'Executive', 1, 10],
      ['usr-tl-1', 'Rachel Tan', 'rachel.tan@leadflow.my', 'Team Lead', 'Malaysia Sales Team', 'Malaysia', 'Enterprise', 1, 12],
      ['usr-rev-1', 'Aiman Hakim', 'aiman.hakim@leadflow.my', 'Lead Reviewer', 'Data Governance', 'Malaysia', 'Quality & Dedup', 1, 25],
      ['usr-cloud-1', 'Wei Lun Chong', 'weilun.chong@leadflow.my', 'Lead User', 'Cloud Specialist', 'Malaysia', 'Cloud', 1, 10],
      ['usr-cloud-2', 'Chloe Ong', 'chloe.ong@leadflow.sg', 'Lead User', 'Cloud Specialist', 'Singapore', 'Cloud', 1, 10],
      ['usr-sec-1', 'Nurul Aisyah', 'nurul.aisyah@leadflow.my', 'Lead User', 'Security Specialist', 'Malaysia', 'Security', 1, 10],
      ['usr-data-1', 'Priya Nair', 'priya.nair@leadflow.sg', 'Lead User', 'Data Specialist', 'Singapore', 'Data', 1, 10],
      ['usr-my-1', 'Hafiz Ibrahim', 'hafiz.ibrahim@leadflow.my', 'Lead User', 'Malaysia Sales Team', 'Malaysia', 'Regional', 1, 10],
      ['usr-sg-1', 'Marcus Lim', 'marcus.lim@leadflow.sg', 'Lead User', 'Singapore Sales Team', 'Singapore', 'Regional', 1, 10],
      ['usr-ent-1', 'Daniel Wong', 'daniel.wong@leadflow.my', 'Lead User', 'Enterprise Sales', 'APAC Regional', 'Enterprise', 1, 10],
      ['usr-sme-1', 'Siti Rahmah', 'siti.rahmah@leadflow.my', 'Lead User', 'SME Sales', 'Malaysia', 'SME', 1, 12],
    ];
    for (const u of users) {
      db.run(
        `INSERT INTO users (id, name, email, role, team, region, specialty, is_available, max_capacity)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ...u,
      );
    }

    // Assignment Rules matching Proposal Section 7
    const rules = [
      ['Cloud Product Routing', 'Product', 'Cloud', 'Cloud Specialist', 1, 1],
      ['Security Product Routing', 'Product', 'Security', 'Security Specialist', 2, 1],
      ['Data Product Routing', 'Product', 'Data', 'Data Specialist', 3, 1],
      ['Malaysia Regional Routing', 'Region', 'Malaysia', 'Malaysia Sales Team', 4, 1],
      ['Singapore Regional Routing', 'Region', 'Singapore', 'Singapore Sales Team', 5, 1],
      ['Enterprise Segment Routing', 'Lead Type', 'Enterprise', 'Enterprise Sales', 6, 1],
      ['SME Segment Routing', 'Lead Type', 'SME', 'SME Sales', 7, 1],
    ];
    for (const r of rules) {
      db.run(
        `INSERT INTO assignment_rules (rule_name, rule_type, match_value, target_team, priority_order, is_active)
         VALUES (?, ?, ?, ?, ?, ?)`,
        ...r,
      );
    }
  });
}

/**
 * Seeds a comprehensive, realistic APAC enterprise lead dataset showcasing every
 * workflow stage, channel, SLA band, ageing bucket, duplicate pattern, and exception type.
 */
export function seedDemoDataset(db: Database, now = new Date()): void {
  seedCoreReferenceData(db);

  const leadCount = db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM leads')?.cnt ?? 0;
  if (leadCount > 0) return;

  const hoursAgo = (h: number): Date => new Date(now.getTime() - h * 3600_000);
  const daysAgo = (d: number): Date => new Date(now.getTime() - d * 86_400_000);

  // Helper to ingest a lead through the real 9-step pipeline so audit logs & intake records are 100% authentic
  const ingest = (
    input: Record<string, string>,
    channel: IntakeChannel,
    createdAt: Date,
    actor = 'Intake Automation',
  ) =>
    executeIntakePipeline(db, input, {
      channel,
      actorName: actor,
      actorRole: 'System',
      rawPayload: input,
      now: createdAt,
    });

  // 1. Base leads that have progressed through full lifecycle (Converted, Qualified, In Progress, Waiting, Closed)
  const l1 = ingest(
    {
      lead_name: 'ABC Core Azure Cloud Migration',
      company: 'ABC Sdn Bhd',
      contact_name: 'Jason Teoh',
      email: 'jason.teoh@abccorp.com.my',
      phone: '+60 12-388 4920',
      country_region: 'Malaysia',
      industry: 'Manufacturing',
      product_interest: 'Cloud',
      lead_type: 'Enterprise',
      priority: 'High',
      lead_source: 'Web Form',
      lead_description: 'Multi-region Azure landing zone and ERP workload migration for 6 Malaysian plants.',
    },
    'Web Form',
    daysAgo(6),
  );
  advanceLead(db, l1.lead.lead_id, 'Converted', daysAgo(5.8), daysAgo(3.5), 'Wei Lun Chong', 'Lead User', 'Enterprise Cloud deal signed ($420k ARR).');

  const l2 = ingest(
    {
      lead_name: 'Meridian Bank Zero-Trust SOC Modernization',
      company: 'Meridian Financial Holdings Berhad',
      contact_name: 'Sharifah Nadia',
      email: 'nadia.sharifah@meridianbank.com.my',
      phone: '+60 3-2180 9912',
      country_region: 'Malaysia',
      industry: 'Financial Services',
      product_interest: 'Security',
      lead_type: 'Enterprise',
      priority: 'Critical',
      lead_source: 'CRM Sync',
      lead_description: 'BNM RMiT compliance upgrade with 24/7 SIEM/SOAR telemetry and endpoint zero-trust.',
    },
    'API / CRM',
    daysAgo(7),
  );
  advanceLead(db, l2.lead.lead_id, 'Converted', daysAgo(6.9), daysAgo(4.2), 'Nurul Aisyah', 'Lead User', 'Security architecture contract executed.');

  const l3 = ingest(
    {
      lead_name: 'Straits Logistics Unified Data Lakehouse',
      company: 'Straits Maritime Logistics Pte Ltd',
      contact_name: 'Kenneth Tan',
      email: 'k.tan@straitslogistics.com.sg',
      phone: '+65 9182 4410',
      country_region: 'Singapore',
      industry: 'Logistics & Supply Chain',
      product_interest: 'Data',
      lead_type: 'Enterprise',
      priority: 'High',
      lead_source: 'Inbound Email',
      lead_description: 'Real-time vessel telemetry & customs analytics lakehouse consolidating 14 regional ERPs.',
    },
    'Email',
    daysAgo(6.5),
  );
  advanceLead(db, l3.lead.lead_id, 'Converted', daysAgo(6.3), daysAgo(2.8), 'Priya Nair', 'Lead User', 'Data platform PoC converted to annual subscription.');

  const l4 = ingest(
    {
      lead_name: 'Pacific MedTech Clinical Analytics Suite',
      company: 'Pacific MedTech Group Pte Ltd',
      contact_name: 'Dr. Evelyn Koh',
      email: 'evelyn.koh@pacificmedtech.sg',
      phone: '+65 6789 3321',
      country_region: 'Singapore',
      industry: 'Healthcare',
      product_interest: 'AI & Analytics',
      lead_type: 'Enterprise',
      priority: 'Normal',
      lead_source: 'Partner Referral',
      lead_description: 'Predictive patient flow & imaging diagnostics analytics across 4 Singapore clinics.',
    },
    'API / CRM',
    daysAgo(5.4),
  );
  advanceLead(db, l4.lead.lead_id, 'Converted', daysAgo(5.2), daysAgo(1.9), 'Marcus Lim', 'Lead User', 'Converted after successful UAT demonstration.');

  const l5 = ingest(
    {
      lead_name: 'Nusantara Retail Omnichannel ERP Rollout',
      company: 'PT Nusantara Retail Tbk',
      contact_name: 'Budi Santoso',
      email: 'budi.santoso@nusantararetail.co.id',
      phone: '+62 21-5790 1120',
      country_region: 'Indonesia',
      industry: 'Retail & E-Commerce',
      product_interest: 'ERP / Enterprise Suite',
      lead_type: 'Enterprise',
      priority: 'High',
      lead_source: 'Trade Event',
      lead_description: 'Unified inventory, POS, and supplier consolidation for 120 retail outlets.',
    },
    'Web Form',
    daysAgo(4.6),
  );
  advanceLead(db, l5.lead.lead_id, 'Qualified', daysAgo(4.4), null, 'Daniel Wong', 'Lead User', 'Technical discovery completed; commercial proposal under CFO review.');

  const l6 = ingest(
    {
      lead_name: 'Klang Valley Energy Grid Telemetry Cloud',
      company: 'Klang Valley Power Solutions Sdn Bhd',
      contact_name: 'Ir. Azlan Yusof',
      email: 'azlan.yusof@kvpower.com.my',
      phone: '+60 19-334 8810',
      country_region: 'Malaysia',
      industry: 'Energy & Utilities',
      product_interest: 'Cloud',
      lead_type: 'Enterprise',
      priority: 'High',
      lead_source: 'Microsoft Form',
      lead_description: 'Hybrid cloud SCADA ingestion pipeline with automated failover.',
    },
    'Web Form',
    daysAgo(4.1),
  );
  advanceLead(db, l6.lead.lead_id, 'Qualified', daysAgo(3.9), null, 'Chloe Ong', 'Lead User', 'Budget confirmed; solution architect workshop scheduled.');

  const l7 = ingest(
    {
      lead_name: 'Siam Telco Identity & Threat Protection',
      company: 'Siam Connect Telecom Co Ltd',
      contact_name: 'Nattapong Chai',
      email: 'nattapong@siamconnect.co.th',
      phone: '+66 2-650 8821',
      country_region: 'Thailand',
      industry: 'Telecommunications',
      product_interest: 'Security',
      lead_type: 'Enterprise',
      priority: 'Normal',
      lead_source: 'API Integration',
      lead_description: 'Privileged access management and DDoS telemetry across core fiber nodes.',
    },
    'API / CRM',
    daysAgo(3.8),
  );
  advanceLead(db, l7.lead.lead_id, 'Waiting for Customer', daysAgo(3.6), null, 'Nurul Aisyah', 'Lead User', 'Awaiting signed NDA and network topology diagram from customer CISO.');

  const l8 = ingest(
    {
      lead_name: 'Penang Precision Robotics Predictive Maintenance',
      company: 'Penang Precision Automation Sdn Bhd',
      contact_name: 'Lim Kah Seng',
      email: 'kahseng@penangprecision.com.my',
      phone: '+60 4-642 7710',
      country_region: 'Malaysia',
      industry: 'Manufacturing',
      product_interest: 'Data',
      lead_type: 'SME',
      priority: 'Normal',
      lead_source: 'Inbound Email',
      lead_description: 'Factory floor IoT sensor aggregation and downtime dashboarding.',
    },
    'Email',
    daysAgo(3.4),
  );
  advanceLead(db, l8.lead.lead_id, 'In Progress', daysAgo(3.2), null, 'Priya Nair', 'Lead User', 'Scoping data connectors with manufacturing engineering team.');

  const l9 = ingest(
    {
      lead_name: 'Lion City FinTech Cloud Compliance Audit',
      company: 'Lion City Payments Pte Ltd',
      contact_name: 'Stephanie Goh',
      email: 'stephanie@lioncitypay.sg',
      phone: '+65 8112 9044',
      country_region: 'Singapore',
      industry: 'Financial Services',
      product_interest: 'Cloud',
      lead_type: 'SME',
      priority: 'High',
      lead_source: 'Web Form',
      lead_description: 'MAS TRM compliant cloud landing zone for payment gateway microservices.',
    },
    'Web Form',
    daysAgo(2.2),
  );
  advanceLead(db, l9.lead.lead_id, 'Qualified', daysAgo(2.0), null, 'Wei Lun Chong', 'Lead User', 'MAS compliance checklist validated; entering final pricing.');

  const l10 = ingest(
    {
      lead_name: 'Bintang Hospitality Managed IT Modernization',
      company: 'Bintang Resorts Group Sdn Bhd',
      contact_name: 'Rina Abdullah',
      email: 'rina.a@bintangresorts.com.my',
      phone: '+60 12-774 5100',
      country_region: 'Malaysia',
      industry: 'Professional Services',
      product_interest: 'Managed Services',
      lead_type: 'SME',
      priority: 'Low',
      lead_source: 'Microsoft Form',
      lead_description: '24/7 helpdesk and Microsoft 365 device governance for 8 resort properties.',
    },
    'Web Form',
    daysAgo(5.8),
  );
  advanceLead(db, l10.lead.lead_id, 'Closed', daysAgo(5.5), daysAgo(2.1), 'Siti Rahmah', 'Lead User', 'Customer deferred initiative to Q3 budget cycle.');

  const l11 = ingest(
    {
      lead_name: 'Mekong Agritech Supply Chain Analytics',
      company: 'Mekong Agro Exports JSC',
      contact_name: 'Tran Minh Duc',
      email: 'duc.tran@mekongagro.vn',
      phone: '+84 28-3822 4410',
      country_region: 'Vietnam',
      industry: 'Logistics & Supply Chain',
      product_interest: 'Data',
      lead_type: 'SME',
      priority: 'Normal',
      lead_source: 'Structured File Import',
      lead_description: 'Export cold-chain monitoring and Power BI executive reporting.',
    },
    'API / CRM',
    daysAgo(6.2),
  );
  advanceLead(db, l11.lead.lead_id, 'Rejected', daysAgo(6.0), daysAgo(4.9), 'Priya Nair', 'Lead User', 'Out of geographic serviceability for on-premise hardware requirement.');

  // 2. Active leads calibrated to show exact SLA bands:
  //    - 3 Breached (Red), including 1 escalated to Level 2 Management!
  //    - 3 Approaching SLA (Amber)
  //    - 6 On Track (Green) across < 1 day and 1–2 days
  const b1 = ingest(
    {
      lead_name: 'Borneo Infrastructure Cybersecurity Overhaul',
      company: 'Borneo Civil Infrastructure Bhd',
      contact_name: 'Datuk Raymond Liew',
      email: 'raymond.liew@borneoinfra.com.my',
      phone: '+60 88-245 9910',
      country_region: 'Malaysia',
      industry: 'Energy & Utilities',
      product_interest: 'Security',
      lead_type: 'Enterprise',
      priority: 'Critical',
      lead_source: 'Inbound Email',
      lead_description: 'Urgent ransomware resilience assessment and firewall consolidation across 12 sites.',
    },
    'Email',
    daysAgo(3.2),
  );
  // Set explicit breached SLA due date (~14 business hrs ago) to trigger L2 escalation cleanly
  setExplicitSlaDue(db, b1.lead.lead_id, hoursAgo(38));

  const b2 = ingest(
    {
      lead_name: 'Manila Commerce Cloud Native Re-Platforming',
      company: 'Metro Manila Commerce Inc',
      contact_name: 'Carlos Mendoza',
      email: 'cmendoza@metromanilacommerce.ph',
      phone: '+63 2-8812 5530',
      country_region: 'Philippines',
      industry: 'Retail & E-Commerce',
      product_interest: 'Cloud',
      lead_type: 'Enterprise',
      priority: 'High',
      lead_source: 'API Integration',
      lead_description: 'Kubernetes modernization and CDN optimization ahead of peak holiday traffic.',
    },
    'API / CRM',
    daysAgo(1.9),
  );
  setExplicitSlaDue(db, b2.lead.lead_id, hoursAgo(6));

  const b3 = ingest(
    {
      lead_name: 'Johor MedCare Regional ERP Consolidation',
      company: 'Johor MedCare Hospitals Sdn Bhd',
      contact_name: 'Suresh Menon',
      email: 'suresh.m@johormedcare.com.my',
      phone: '+60 7-221 9088',
      country_region: 'Malaysia',
      industry: 'Healthcare',
      product_interest: 'ERP / Enterprise Suite',
      lead_type: 'Enterprise',
      priority: 'High',
      lead_source: 'Web Form',
      lead_description: 'Consolidating billing, pharmacy, and HR systems across 3 private hospitals.',
    },
    'Web Form',
    daysAgo(1.6),
  );
  setExplicitSlaDue(db, b3.lead.lead_id, hoursAgo(5));

  // Approaching SLA (Amber) — SLA due ~2 business hours from now
  const a1 = ingest(
    {
      lead_name: 'Apex Semiconductor Enterprise Data Governance',
      company: 'Apex Microelectronics Sdn Bhd',
      contact_name: 'Mei Ling Tan',
      email: 'meiling.tan@apexmicro.com.my',
      phone: '+60 4-611 2289',
      country_region: 'Malaysia',
      industry: 'Manufacturing',
      product_interest: 'Data',
      lead_type: 'Enterprise',
      priority: 'High',
      lead_source: 'Inbound Email',
      lead_description: 'Automated yield analytics and ISO-compliant audit lineage platform.',
    },
    'Email',
    hoursAgo(14),
  );
  setExplicitSlaDue(db, a1.lead.lead_id, addBusinessHours(now, 2.2));

  const a2 = ingest(
    {
      lead_name: 'Marina Wealth Advisory AI Copilot Rollout',
      company: 'Marina Private Wealth Pte Ltd',
      contact_name: 'Jonathan Quek',
      email: 'j.quek@marinawealth.com.sg',
      phone: '+65 6422 1190',
      country_region: 'Singapore',
      industry: 'Financial Services',
      product_interest: 'AI & Analytics',
      lead_type: 'Enterprise',
      priority: 'High',
      lead_source: 'CRM Sync',
      lead_description: 'Private-tenant client portfolio summarization with strict MAS data residency.',
    },
    'API / CRM',
    hoursAgo(12),
  );
  setExplicitSlaDue(db, a2.lead.lead_id, addBusinessHours(now, 1.8));

  const a3 = ingest(
    {
      lead_name: 'Putrajaya Digital Portal Security Hardening',
      company: 'National Digital Infrastructure Agency',
      contact_name: 'Encik Roslan Mat',
      email: 'roslan.mat@ndia.gov.my',
      phone: '+60 3-8888 4120',
      country_region: 'Malaysia',
      industry: 'Public Sector',
      product_interest: 'Security',
      lead_type: 'Government',
      priority: 'High',
      lead_source: 'Microsoft Form',
      lead_description: 'Penetration testing, WAF consolidation, and continuous posture monitoring.',
    },
    'Web Form',
    hoursAgo(10),
  );
  setExplicitSlaDue(db, a3.lead.lead_id, addBusinessHours(now, 3.1));

  // Fresh On-Track (Green) leads (< 1 day old, well within 8 business hours SLA)
  const g1 = ingest(
    {
      lead_name: 'Sunway Biotech Multi-Cloud Disaster Recovery',
      company: 'Sunway BioSciences Sdn Bhd',
      contact_name: 'Dr. Alvin Chua',
      email: 'alvin.chua@sunwaybio.com.my',
      phone: '+60 3-7491 5502',
      country_region: 'Malaysia',
      industry: 'Healthcare',
      product_interest: 'Cloud',
      lead_type: 'Enterprise',
      priority: 'Normal',
      lead_source: 'Web Form',
      lead_description: 'Automated cross-region DR orchestration with RPO < 15 minutes.',
    },
    'Web Form',
    hoursAgo(2.5),
  );
  setExplicitSlaDue(db, g1.lead.lead_id, addBusinessHours(now, 6.8));

  const g2 = ingest(
    {
      lead_name: 'Temasek Port Automation Cloud Platform',
      company: 'HarbourTech Automation Pte Ltd',
      contact_name: 'Grace Yeo',
      email: 'grace.yeo@harbourtech.sg',
      phone: '+65 9876 5432',
      country_region: 'Singapore',
      industry: 'Logistics & Supply Chain',
      product_interest: 'Cloud',
      lead_type: 'Enterprise',
      priority: 'Normal',
      lead_source: 'API Integration',
      lead_description: 'Edge-to-cloud crane telemetry platform synced from Dynamics CRM.',
    },
    'API / CRM',
    hoursAgo(1.5),
  );
  setExplicitSlaDue(db, g2.lead.lead_id, addBusinessHours(now, 7.2));

  const g3 = ingest(
    {
      lead_name: 'Selangor FoodTech SME Managed Cloud',
      company: 'FreshHarvest Foods Sdn Bhd',
      contact_name: 'Farah Liyana',
      email: 'farah@freshharvest.com.my',
      phone: '+60 17-223 4490',
      country_region: 'Malaysia',
      industry: 'Manufacturing',
      product_interest: 'Managed Services',
      lead_type: 'SME',
      priority: 'Normal',
      lead_source: 'Inbound Email',
      lead_description: 'End-to-end M365 backup, endpoint protection, and managed helpdesk for 140 staff.',
    },
    'Email',
    hoursAgo(3.2),
  );
  setExplicitSlaDue(db, g3.lead.lead_id, addBusinessHours(now, 6.4));

  const g4 = ingest(
    {
      lead_name: 'Orchard Retail AI Demand Forecasting',
      company: 'Orchard Lifestyle Retail Pte Ltd',
      contact_name: 'Darren Foo',
      email: 'darren.foo@orchardlifestyle.sg',
      phone: '+65 6235 8811',
      country_region: 'Singapore',
      industry: 'Retail & E-Commerce',
      product_interest: 'AI & Analytics',
      lead_type: 'SME',
      priority: 'Normal',
      lead_source: 'Partner Referral',
      lead_description: 'Seasonal SKU demand forecasting across 18 Singapore & KL boutiques.',
    },
    'Web Form',
    hoursAgo(4.0),
  );
  setExplicitSlaDue(db, g4.lead.lead_id, addBusinessHours(now, 5.9));
  advanceLead(db, g4.lead.lead_id, 'In Progress', hoursAgo(2.1), null, 'Marcus Lim', 'Lead User', 'Booked technical discovery call for tomorrow 10:00 AM.');

  const g5 = ingest(
    {
      lead_name: 'Sarawak Timber Supply Chain Data Warehouse',
      company: 'Sarawak Sustainable Timber Bhd',
      contact_name: 'Haji Ismail Omar',
      email: 'ismail.omar@sarawaktimber.com.my',
      phone: '+60 82-412 6670',
      country_region: 'Malaysia',
      industry: 'Energy & Utilities',
      product_interest: 'Data',
      lead_type: 'Enterprise',
      priority: 'Normal',
      lead_source: 'Structured File Import',
      lead_description: 'ESG traceability data warehouse for European export certification.',
    },
    'API / CRM',
    hoursAgo(1.0),
  );
  setExplicitSlaDue(db, g5.lead.lead_id, addBusinessHours(now, 7.6));

  // 3. Three Duplicate Review Cases (putting PDF Page 6's signature "ABC SDN. BHD." example at top!)
  // Duplicate 2: High-Confidence Exact Email Match against Meridian Bank
  ingest(
    {
      lead_name: 'Meridian Security SOC Renewal Inquiry',
      company: 'Meridian Financial Group',
      contact_name: 'Sharifah Nadia',
      email: 'nadia.sharifah@meridianbank.com.my',
      phone: '+60 3-2180 9912',
      country_region: 'Malaysia',
      industry: 'Financial Services',
      product_interest: 'Security',
      lead_type: 'Enterprise',
      priority: 'High',
      lead_source: 'Web Form',
      lead_description: 'Web form submission duplicating existing CRM Sync lead for SOC modernization.',
    },
    'Web Form',
    hoursAgo(4.8),
  );

  // Duplicate 3: High-Confidence Company + Phone Match against Straits Logistics
  ingest(
    {
      lead_name: 'Straits Maritime Data Engineering RFP',
      company: 'STRAITS MARITIME LOGISTICS PTE. LTD.',
      contact_name: 'K. Tan (VP Data)',
      email: 'procurement@straitslogistics.com.sg',
      phone: '+65 9182 4410',
      country_region: 'Singapore',
      industry: 'Logistics & Supply Chain',
      product_interest: 'Data',
      lead_type: 'Enterprise',
      priority: 'High',
      lead_source: 'API Integration',
      lead_description: 'Procurement portal export referencing the same maritime data lakehouse RFP.',
    },
    'API / CRM',
    hoursAgo(3.2),
  );

  // Duplicate 1 (Top of Queue): Normalized Company ("ABC SDN. BHD." vs "ABC Sdn Bhd") + Corporate Email Domain
  ingest(
    {
      lead_name: 'ABC Cloud Backup & DR Expansion',
      company: 'ABC SDN. BHD.',
      contact_name: 'Melissa Wong',
      email: 'melissa.wong@abccorp.com.my',
      phone: '+60 12-901 7741',
      country_region: 'Malaysia',
      industry: 'Manufacturing',
      product_interest: 'Cloud',
      lead_type: 'Enterprise',
      priority: 'Normal',
      lead_source: 'Inbound Email',
      lead_description: 'Follow-up inquiry from regional IT team regarding backup vault sizing for ABC plants.',
    },
    'Email',
    hoursAgo(1.2),
  );

  // 4. Two Validation Failed Leads (ready for inline correction & revalidation!)
  ingest(
    {
      lead_name: '',
      company: 'Vanguard Biotech Malaysia Sdn Bhd',
      contact_name: '',
      email: 'info@vanguardbiotech.com.my',
      phone: '+60 3-7728 1100',
      country_region: 'Malaysia',
      industry: 'Healthcare',
      product_interest: '',
      lead_type: 'Enterprise',
      priority: 'Normal',
      lead_source: 'Inbound Email',
      lead_description: 'Forwarded inquiry email without structured contact name or product category.',
    },
    'Email',
    hoursAgo(6.0),
  );

  ingest(
    {
      lead_name: 'Cyberjaya Cloud FinOps Advisory',
      company: 'NextGen Digital Holdings Sdn Bhd',
      contact_name: 'Kevin Subramaniam',
      email: 'kevin.subramaniam@nextgen-invalid',
      phone: '12345',
      country_region: '',
      industry: 'Technology',
      product_interest: 'Cloud',
      lead_type: 'Enterprise',
      priority: 'High',
      lead_source: 'Structured File Import',
      lead_description: 'Imported from legacy spreadsheet with malformed email, short phone, and missing country.',
    },
    'API / CRM',
    hoursAgo(4.5),
  );

  // 5. Seed two historical Resolved exceptions so Exception Management & BI Analysis show resolved lifecycle proof
  const resolvedExc1 = db.nextSequence('EXC');
  db.run(
    `INSERT INTO exceptions (exception_id, lead_id, exception_type, severity, owner_id, owner_name, created_at, status, resolution, resolved_at, details)
     VALUES (?, ?, 'Missing mandatory information', 'Medium', 'usr-rev-1', 'Aiman Hakim', ?, 'Resolved', ?, ?, ?)`,
    resolvedExc1,
    l5.lead.lead_id,
    daysAgo(4.6).toISOString(),
    'Reviewer verified Country/Region & Product category and revalidated successfully.',
    daysAgo(4.5).toISOString(),
    'Initial Trade Event import omitted Product Interest field.',
  );

  const resolvedExc2 = db.nextSequence('EXC');
  db.run(
    `INSERT INTO exceptions (exception_id, lead_id, exception_type, severity, owner_id, owner_name, created_at, status, resolution, resolved_at, details)
     VALUES (?, ?, 'No owner available', 'High', 'usr-tl-1', 'Rachel Tan', ?, 'Resolved', ?, ?, ?)`,
    resolvedExc2,
    l6.lead.lead_id,
    daysAgo(4.1).toISOString(),
    'Team Lead manually assigned to Chloe Ong (Cloud Specialist) and notified owner.',
    daysAgo(4.0).toISOString(),
    'Primary Malaysia Cloud queue temporarily at capacity during morning peak.',
  );

  // Run automated SLA Sweep so Approaching, Breached, and L2 Escalation exceptions & notifications are generated authentically!
  runSlaSweep(db, now);
}

function advanceLead(
  db: Database,
  leadId: string,
  targetStatus: string,
  firstResponseAt: Date,
  completionAt: Date | null,
  actor: string,
  role: string,
  note: string,
): void {
  const firstIso = firstResponseAt.toISOString();
  const compIso = completionAt ? completionAt.toISOString() : null;
  const slaStatus = completionAt ? 'Met' : 'On Track';
  db.run(
    `UPDATE leads
     SET status = ?, first_response_at = ?, completion_at = ?, sla_status = ?, updated_at = ?, modified_by = ?
     WHERE lead_id = ?`,
    targetStatus,
    firstIso,
    compIso,
    slaStatus,
    compIso ?? firstIso,
    actor,
    leadId,
  );
  db.run(
    `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    leadId,
    actor,
    role,
    `Status changed to ${targetStatus}`,
    note,
    compIso ?? firstIso,
  );
}

function setExplicitSlaDue(db: Database, leadId: string, dueDate: Date): void {
  db.run('UPDATE leads SET sla_due_at = ? WHERE lead_id = ?', dueDate.toISOString(), leadId);
}
