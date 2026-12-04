import { performance } from 'node:perf_hooks';
import { Database } from '../db/connection.ts';
import { seedCoreReferenceData } from '../db/seed.ts';
import { executeIntakePipeline } from '../engine/pipeline.ts';

const TOTAL_LEADS = 1000;
const db = new Database(':memory:');
seedCoreReferenceData(db);
// Raise capacities for high-volume benchmark
db.run('UPDATE users SET max_capacity = 2000');

const regions = ['Malaysia', 'Singapore', 'Indonesia', 'Thailand', 'Vietnam', 'Philippines'];
const products = ['Cloud', 'Security', 'Data', 'AI & Analytics', 'ERP / Enterprise Suite', 'Managed Services'];
const channels = ['Web Form', 'Email', 'API / CRM'] as const;

const latencies: number[] = [];
const tStart = performance.now();

for (let i = 0; i < TOTAL_LEADS; i++) {
  const isDup = i > 0 && i % 10 === 0;
  const isInvalid = i % 25 === 0;
  const idx = isDup ? i - 5 : i;
  const t0 = performance.now();

  executeIntakePipeline(
    db,
    {
      lead_name: isInvalid ? '' : `Benchmark Opportunity #${i}`,
      company: `Enterprise Co ${idx} Sdn Bhd`,
      contact_name: `Contact ${idx}`,
      email: `lead.${idx}@corp${idx}.com.my`,
      phone: `+60 12-${String(1000000 + idx).slice(0, 7)}`,
      country_region: regions[i % regions.length],
      industry: 'Technology',
      product_interest: products[i % products.length],
      lead_type: i % 3 === 0 ? 'SME' : 'Enterprise',
      priority: i % 7 === 0 ? 'High' : 'Normal',
      lead_source: 'API Integration',
      lead_description: 'Automated throughput benchmark payload.',
    },
    {
      channel: channels[i % channels.length],
      actorName: 'Benchmark Harness',
      actorRole: 'System',
      rawPayload: { idx: i },
    },
  );
  latencies.push(performance.now() - t0);
}

const totalMs = performance.now() - tStart;
latencies.sort((a, b) => a - b);
const avgMs = totalMs / TOTAL_LEADS;
const p50 = latencies[Math.floor(latencies.length * 0.5)];
const p95 = latencies[Math.floor(latencies.length * 0.95)];
const p99 = latencies[Math.floor(latencies.length * 0.99)];
const throughput = Math.round((TOTAL_LEADS / totalMs) * 1000);

console.log('=== Lead Consolidation MVP — Performance & Efficiency Benchmark ===');
console.log(`Total leads processed (9-step ACID pipeline + indexed dedup): ${TOTAL_LEADS}`);
console.log(`Total elapsed time : ${totalMs.toFixed(1)} ms`);
console.log(`Throughput         : ${throughput} leads/sec`);
console.log(`Avg latency        : ${avgMs.toFixed(2)} ms/lead`);
console.log(`P50 / P95 / P99    : ${p50.toFixed(2)} ms / ${p95.toFixed(2)} ms / ${p99.toFixed(2)} ms`);
db.close();
