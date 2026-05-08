#!/usr/bin/env node
// Seeds realistic demo drift messages + a drafted quote into every active project.
// Safe to re-run — deletes old demo data first.

const { Client } = require('pg')
const { randomUUID } = require('crypto')

const DB = 'postgresql://divyanshkoolwal@localhost:5432/scopesentry'

const IN_SCOPE_MESSAGES = [
  { text: "Hey! Just checking in — are we still on track for the homepage to be ready by end of this week?", category: "CLARIFICATION", score: 0.08 },
  { text: "Can the product photos be uploaded later? We're still waiting on the photographer.", category: "CLARIFICATION", score: 0.12 },
  { text: "Love the color palette you shared! Can we go a tiny bit warmer on the beige?", category: "MODIFICATION", score: 0.28 },
  { text: "The checkout flow looks great! Can the cart icon show item count in the nav?", category: "CLARIFICATION", score: 0.15 },
  { text: "Quick update — we actually have 34 products instead of 30. Can we accommodate that?", category: "EXPANSION", score: 0.62 },
]

const DRIFT_MESSAGE = "Oh one more thing — could you also build a mobile app for the bakery? Like iOS and Android, so customers can order straight from their phones! We were thinking something similar to the website but as a native app. Would that be a big deal to add?"

const QUOTE_LINE_ITEMS = [
  { description: "iOS app design & UI (matching website brand)", hours: 24, rateCents: 5000, totalCents: 120000 },
  { description: "Android app development (React Native)", hours: 40, rateCents: 5000, totalCents: 200000 },
  { description: "iOS app development (React Native)", hours: 40, rateCents: 5000, totalCents: 200000 },
  { description: "App store submission & setup (iOS + Android)", hours: 8, rateCents: 5000, totalCents: 40000 },
  { description: "QA testing across devices", hours: 16, rateCents: 5000, totalCents: 80000 },
]

const QUOTE_RATIONALE = "Building native iOS and Android apps is a significant scope expansion beyond the agreed e-commerce website. This estimate covers a React Native cross-platform app that mirrors the website functionality, including product catalog, cart, and checkout. App store accounts and annual fees are not included."

async function main() {
  const db = new Client({ connectionString: DB })
  await db.connect()

  // Get all unique active projects with their best scope (one that has OUT_OF_SCOPE items)
  const { rows: projects } = await db.query(`
    SELECT DISTINCT ON (p.id)
      p.id, p.title, p.client_name,
      s.id as scope_id,
      (SELECT si.id FROM scope_items si WHERE si.scope_id = s.id AND si.kind = 'OUT_OF_SCOPE' LIMIT 1) as oos_item_id,
      (SELECT si.id FROM scope_items si WHERE si.scope_id = s.id AND si.kind = 'DELIVERABLE' LIMIT 1) as del_item_id
    FROM projects p
    JOIN scopes s ON s.project_id = p.id
    WHERE p.status = 'ACTIVE'
    ORDER BY p.id, (
      SELECT COUNT(*) FROM scope_items si2
      WHERE si2.scope_id = s.id AND si2.kind = 'OUT_OF_SCOPE'
    ) DESC
  `)

  console.log(`Found ${projects.length} active projects`)

  for (const proj of projects) {
    const nearestItem = proj.oos_item_id || proj.del_item_id
    if (!nearestItem) {
      console.log(`  Skipping ${proj.title} (${proj.id.slice(0,8)}) — no scope items`)
      continue
    }

    // Clear old demo data for this project
    await db.query(`DELETE FROM message_analyses WHERE project_id = $1`, [proj.id])
    console.log(`  Seeding ${proj.title} (client: ${proj.client_name}, id: ${proj.id.slice(0,8)})`)

    // Insert in-scope messages
    const baseTs = Date.now() - 3 * 24 * 60 * 60 * 1000 // 3 days ago
    for (let i = 0; i < IN_SCOPE_MESSAGES.length; i++) {
      const msg = IN_SCOPE_MESSAGES[i]
      const ts = ((baseTs + i * 3600000) / 1000).toFixed(6)
      await db.query(`
        INSERT INTO message_analyses
          (id, project_id, slack_message_ts, slack_channel_id, sender_slack_user_id, raw_text, intent_category, drift_score, nearest_scope_item_id, created_at)
        VALUES ($1,$2,$3,'C0B0QG6A18E','U_NUHA',$4,$5,$6,$7, NOW() - INTERVAL '${3 - i * 0.5} days')
      `, [randomUUID(), proj.id, ts, msg.text, msg.category, msg.score, nearestItem])
    }

    // Insert the big drift message
    const driftMsgId = randomUUID()
    const driftTs = ((baseTs + 5 * 3600000) / 1000).toFixed(6)
    await db.query(`
      INSERT INTO message_analyses
        (id, project_id, slack_message_ts, slack_channel_id, sender_slack_user_id, raw_text, intent_category, drift_score, nearest_scope_item_id, created_at)
      VALUES ($1,$2,$3,'C0B0QG6A18E','U_NUHA',$4,'EXPANSION',0.95,$5, NOW() - INTERVAL '4 hours')
    `, [driftMsgId, proj.id, driftTs, DRIFT_MESSAGE, nearestItem])

    // Insert draft quote
    const quoteId = randomUUID()
    const versionId = randomUUID()

    await db.query(`
      INSERT INTO quotes (id, project_id, source_message_analysis_id, status, created_at)
      VALUES ($1,$2,$3,'DRAFT', NOW() - INTERVAL '3 hours')
    `, [quoteId, proj.id, driftMsgId])

    await db.query(`
      INSERT INTO quote_versions (id, quote_id, version_number, line_items_json, subtotal_cents, total_cents, timeline_impact_days, rationale, created_at)
      VALUES ($1,$2,1,$3,640000,640000,16,$4, NOW() - INTERVAL '3 hours')
    `, [versionId, quoteId, JSON.stringify(QUOTE_LINE_ITEMS), QUOTE_RATIONALE])

    await db.query(`UPDATE quotes SET current_version_id = $1 WHERE id = $2`, [versionId, quoteId])
    await db.query(`UPDATE message_analyses SET triggered_quote_id = $1 WHERE id = $2`, [quoteId, driftMsgId])

    console.log(`    ✓ 6 messages + $6,400 draft quote`)
  }

  // Final count
  const { rows: [{ count }] } = await db.query(`SELECT COUNT(*) FROM message_analyses`)
  console.log(`\nDone. Total message_analyses: ${count}`)
  await db.end()
}

main().catch(err => { console.error(err); process.exit(1) })
