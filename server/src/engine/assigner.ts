import type { AssignmentRule, PriorityLevel, SystemConfig } from '../../../shared/types.ts';
import type { Database } from '../db/connection.ts';
import { loadSystemConfig } from './sla.ts';

export interface AssignmentCandidate {
  id: string;
  name: string;
  email: string;
  team: string;
  region: string;
  specialty: string;
  max_capacity: number;
  last_assigned_at: string | null;
  active_leads: number;
}

export interface AssignmentOutcome {
  assigned: boolean;
  ownerId: string | null;
  ownerName: string | null;
  team: string | null;
  backupOwnerId: string | null;
  backupOwnerName: string | null;
  matchedRule: string | null;
  strategyUsed: string;
  failureReason: string | null;
}

/**
 * Rule-based Lead Assignment & Load Balancing Engine (PDF Section 7).
 * Evaluates active rules by Product, Region, and Lead Type, then selects an
 * available owner under max_capacity using Round-Robin, Current Workload,
 * Team Availability, and Priority Level, plus assigns a Backup Owner.
 */
export function assignLeadOwner(
  db: Database,
  lead: {
    country_region: string;
    product_interest: string;
    lead_type: string;
    priority: PriorityLevel;
  },
  nowIso: string,
): AssignmentOutcome {
  const config: SystemConfig = loadSystemConfig(db);

  const rules = db.all<{
    id: number;
    rule_name: string;
    rule_type: AssignmentRule['rule_type'];
    match_value: string;
    target_team: string;
    priority_order: number;
    is_active: number;
  }>('SELECT * FROM assignment_rules WHERE is_active = 1 ORDER BY priority_order ASC, id ASC');

  // Collect ordered matching target teams (most specific rules first)
  const matchedRules: Array<{ ruleName: string; team: string }> = [];
  for (const rule of rules) {
    const val = rule.match_value.toLowerCase();
    if (rule.rule_type === 'Product' && lead.product_interest.toLowerCase() === val) {
      matchedRules.push({ ruleName: rule.rule_name, team: rule.target_team });
    } else if (rule.rule_type === 'Region' && lead.country_region.toLowerCase() === val) {
      matchedRules.push({ ruleName: rule.rule_name, team: rule.target_team });
    } else if (rule.rule_type === 'Lead Type' && lead.lead_type.toLowerCase() === val) {
      matchedRules.push({ ruleName: rule.rule_name, team: rule.target_team });
    }
  }

  // Fetch all available Lead Users / Team Leads with active workload counts
  const availableUsers = db.all<AssignmentCandidate>(
    `SELECT u.id, u.name, u.email, u.team, u.region, u.specialty, u.max_capacity, u.last_assigned_at,
            COUNT(l.id) AS active_leads
     FROM users u
     LEFT JOIN leads l
       ON l.assigned_owner_id = u.id
      AND l.status IN ('New', 'Assigned', 'In Progress', 'Waiting for Customer', 'Qualified')
     WHERE u.role IN ('Lead User', 'Team Lead')
       AND u.is_available = 1
     GROUP BY u.id`,
  );

  const eligibleUnderCap = (pool: AssignmentCandidate[]): AssignmentCandidate[] =>
    pool.filter((u) => u.active_leads < u.max_capacity);

  let chosenPool: AssignmentCandidate[] = [];
  let chosenRuleName: string | null = null;
  let chosenTeam: string | null = null;

  // Try matched teams in priority order
  for (const mr of matchedRules) {
    const teamCandidates = eligibleUnderCap(
      availableUsers.filter((u) => u.team.toLowerCase() === mr.team.toLowerCase()),
    );
    if (teamCandidates.length > 0) {
      chosenPool = teamCandidates;
      chosenRuleName = mr.ruleName;
      chosenTeam = mr.team;
      break;
    }
  }

  // If no rule matched at all, fall back to regional or general available sales pool
  if (chosenPool.length === 0 && matchedRules.length === 0) {
    const generalPool = eligibleUnderCap(availableUsers);
    if (generalPool.length > 0) {
      chosenPool = generalPool;
      chosenRuleName = 'Default Available Pool';
      chosenTeam = generalPool[0].team;
    }
  }

  if (chosenPool.length === 0) {
    const intendedTeams = matchedRules.map((m) => m.team).join(', ') || 'Sales Pool';
    return {
      assigned: false,
      ownerId: null,
      ownerName: null,
      team: matchedRules[0]?.team ?? null,
      backupOwnerId: null,
      backupOwnerName: null,
      matchedRule: matchedRules[0]?.ruleName ?? null,
      strategyUsed: config.load_balancing_strategy,
      failureReason: `No available owner under capacity in eligible team(s): ${intendedTeams}.`,
    };
  }

  // Sort eligible pool according to configured load-balancing strategy
  const sorted = [...chosenPool].sort((a, b) => {
    const aTime = a.last_assigned_at ? new Date(a.last_assigned_at).getTime() : 0;
    const bTime = b.last_assigned_at ? new Date(b.last_assigned_at).getTime() : 0;

    if (config.load_balancing_strategy === 'round_robin') {
      if (aTime !== bTime) return aTime - bTime;
      return a.active_leads - b.active_leads;
    }

    if (config.load_balancing_strategy === 'priority_weighted' && (lead.priority === 'Critical' || lead.priority === 'High')) {
      // Prioritize lowest utilization ratio for high-priority leads
      const aRatio = a.active_leads / Math.max(1, a.max_capacity);
      const bRatio = b.active_leads / Math.max(1, b.max_capacity);
      if (Math.abs(aRatio - bRatio) > 0.01) return aRatio - bRatio;
      return aTime - bTime;
    }

    // Default: workload_round_robin (lowest active leads first, tie-broken by oldest last_assigned_at)
    if (a.active_leads !== b.active_leads) return a.active_leads - b.active_leads;
    return aTime - bTime;
  });

  const primary = sorted[0];
  // Select backup owner from same team or next available user
  const backup =
    sorted.find((u) => u.id !== primary.id) ??
    eligibleUnderCap(availableUsers).find((u) => u.id !== primary.id) ??
    null;

  // Stamp round-robin assignment timestamp
  db.run('UPDATE users SET last_assigned_at = ? WHERE id = ?', nowIso, primary.id);

  return {
    assigned: true,
    ownerId: primary.id,
    ownerName: primary.name,
    team: chosenTeam ?? primary.team,
    backupOwnerId: backup?.id ?? null,
    backupOwnerName: backup?.name ?? null,
    matchedRule: chosenRuleName,
    strategyUsed: config.load_balancing_strategy,
    failureReason: null,
  };
}
