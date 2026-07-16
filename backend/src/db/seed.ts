import { db as singleton, type DB } from './index.js'
import { config } from '../config.js'
import { migrate } from './migrate.js'
import {
  ADMIN_USER,
  SEED_DISCUSSIONS,
  SEED_GROUP_MESSAGES,
  SEED_GROUPS,
  SEED_MEMBER_USERS,
  SEED_MEMBERSHIPS,
  SEED_NOTIFICATIONS,
  SEED_REPLIES,
  SEED_TRIALS,
} from './seed-data.js'

/**
 * Load the seed content. Idempotent: clears the seeded content tables and
 * reinserts. User-generated tables (users, saved_trials, memberships) are left
 * untouched.
 *
 * PRODUCTION uses REAL CTIS trials, never the fictional catalogue — so in
 * production the fictional trials are NOT seeded and the `trials` table is left
 * entirely to the importer (it is neither cleared nor written here). The
 * community scaffolding (groups/discussions/replies/notifications) and the admin
 * account are still seeded in every environment. Local dev + tests
 * (NODE_ENV !== 'production') seed the fictional trials as before.
 */
export function seed(
  database: DB = singleton,
  opts?: { seedTrials?: boolean }
): void {
  migrate(database)
  const seedTrials = opts?.seedTrials ?? config.NODE_ENV !== 'production'

  const insertTrial = database.prepare(`
    INSERT INTO trials (id, title, disease, phase, city, country, status,
      short_description, full_description, inclusion_criteria,
      exclusion_criteria, centers, contact_name, contact_email, contact_phone)
    VALUES (@id, @title, @disease, @phase, @city, @country, @status,
      @short_description, @full_description, @inclusion_criteria,
      @exclusion_criteria, @centers, @contact_name, @contact_email,
      @contact_phone)
  `)
  const insertGroup = database.prepare(`
    INSERT INTO support_groups (id, name, disease, description, color, rules, member_count)
    VALUES (@id, @name, @disease, @description, @color, @rules, @member_count)
  `)
  // Persona users, memberships, and starter chat (all `seed-` prefixed).
  const upsertMember = database.prepare(`
    INSERT INTO users (id, display_name, interests, role, created_at)
    VALUES (@id, @display_name, @interests, 'user', @created_at)
    ON CONFLICT(id) DO UPDATE SET
      display_name = excluded.display_name,
      interests = excluded.interests
  `)
  const insertMembership = database.prepare(`
    INSERT INTO group_memberships (id, user_id, group_id, role, created_at)
    VALUES (@id, @user_id, @group_id, @role, @created_at)
  `)
  const insertMessage = database.prepare(`
    INSERT INTO group_messages (id, group_id, author_id, author_name, content, created_at)
    VALUES (@id, @group_id, @author_id, @author_name, @content, @created_at)
  `)
  const insertDiscussion = database.prepare(`
    INSERT INTO discussions (id, group_id, author_id, author_name, title,
      content, tags, summary, created_at)
    VALUES (@id, @group_id, @author_id, @author_name, @title, @content, @tags,
      @summary, @created_at)
  `)
  const insertReply = database.prepare(`
    INSERT INTO replies (id, discussion_id, author_id, author_name, content, created_at)
    VALUES (@id, @discussion_id, @author_id, @author_name, @content, @created_at)
  `)
  const insertNotification = database.prepare(`
    INSERT INTO notifications (id, title, body, trial_id, created_at, read)
    VALUES (@id, @title, @body, @trial_id, @created_at, @read)
  `)

  // Upsert the single admin account. Unlike the content tables, users are NOT
  // cleared (they hold real device identities); ON CONFLICT keeps this
  // idempotent and re-affirms the admin's role/email without disturbing others.
  const upsertAdmin = database.prepare(`
    INSERT INTO users (id, display_name, email, role, interests, created_at)
    VALUES (@id, @display_name, @email, @role, '[]', @created_at)
    ON CONFLICT(id) DO UPDATE SET
      display_name = excluded.display_name,
      email = excluded.email,
      role = excluded.role
  `)

  const run = database.transaction(() => {
    upsertAdmin.run(ADMIN_USER)
    // Community/content tables are always reseeded; `trials` is only cleared +
    // seeded outside production (production leaves it to the CTIS importer).
    const tables = [
      'notifications',
      'replies',
      'discussions',
      'support_groups',
      ...(seedTrials ? ['trials'] : []),
    ]
    for (const table of tables) {
      database.prepare(`DELETE FROM ${table}`).run()
    }

    if (seedTrials) {
      for (const t of SEED_TRIALS) {
        insertTrial.run({
          ...t,
          inclusion_criteria: JSON.stringify(t.inclusion_criteria),
          exclusion_criteria: JSON.stringify(t.exclusion_criteria),
          centers: JSON.stringify(t.centers),
        })
      }
    }
    for (const g of SEED_GROUPS) {
      insertGroup.run({ ...g, rules: JSON.stringify(g.rules ?? []) })
    }
    for (const d of SEED_DISCUSSIONS) {
      insertDiscussion.run({
        ...d,
        title: d.title ?? null,
        summary: d.summary ?? null,
        tags: JSON.stringify(d.tags),
      })
    }
    for (const r of SEED_REPLIES) {
      insertReply.run(r)
    }
    for (const n of SEED_NOTIFICATIONS) {
      insertNotification.run({
        ...n,
        trial_id: n.trial_id ?? null,
        read: n.read ? 1 : 0,
      })
    }

    // Community personas + memberships + starter chat. Persona users are
    // UPSERTED (never wiped). Seed memberships/messages are re-created by their
    // `seed-`/`msg-seed-` ids ONLY, so real device users' memberships and real
    // chat history are preserved across a reseed.
    for (const u of SEED_MEMBER_USERS) {
      upsertMember.run({ ...u, interests: JSON.stringify(u.interests) })
    }
    database
      .prepare("DELETE FROM group_memberships WHERE user_id LIKE 'seed-%'")
      .run()
    for (const m of SEED_MEMBERSHIPS) {
      insertMembership.run(m)
    }
    database
      .prepare("DELETE FROM group_messages WHERE id LIKE 'msg-seed-%'")
      .run()
    for (const msg of SEED_GROUP_MESSAGES) {
      insertMessage.run(msg)
    }
  })

  run()
}

// `npm run seed` runs this module directly.
if (import.meta.url === `file://${process.argv[1]}`) {
  seed()
  const trials =
    config.NODE_ENV === 'production'
      ? 'no fictional trials (production uses CTIS)'
      : `${SEED_TRIALS.length} trials`
  console.log(
    `Seeded ${trials}, ${SEED_GROUPS.length} groups, ` +
      `${SEED_DISCUSSIONS.length} discussions, ${SEED_REPLIES.length} replies, ` +
      `${SEED_MEMBER_USERS.length} community members, ` +
      `${SEED_MEMBERSHIPS.length} memberships, ${SEED_GROUP_MESSAGES.length} chat messages.`
  )
}
