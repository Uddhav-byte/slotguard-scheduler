import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { addMinutes, dayStartUtc, formatLocalDateKey, toIsoUtc } from '../../../shared/time.js';
import { openDatabase, runImmediateTransaction, type SqliteDb } from './connection.js';
import { runMigrations } from './migrate.js';

const __filename = fileURLToPath(import.meta.url);

export function seedDatabase(db: SqliteDb, referenceNow: Date = new Date()): void {
  const nowIso = toIsoUtc(referenceNow);

  runImmediateTransaction(db, () => {
    const insertUser = db.prepare(`
      INSERT OR IGNORE INTO users (id, name, email, role, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);

    const users = [
      ['usr_maya', 'Maya Patel', 'maya.patel@example.com', 'member'],
      ['usr_liam', 'Liam Brooks', 'liam.brooks@example.com', 'member'],
      ['usr_sofia', 'Sofia Chen', 'sofia.chen@example.com', 'member'],
      ['usr_admin', 'Alex Rivera', 'admin@slotguard.local', 'admin'],
    ] as const;

    for (const [id, name, email, role] of users) {
      insertUser.run(id, name, email, role, nowIso);
    }

    const insertPolicy = db.prepare(`
      INSERT OR IGNORE INTO cancellation_policies
        (id, name, description, free_cancel_hours, late_cancel_hours, min_cancel_hours, late_fee_percent, no_show_fee_percent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const policies = [
      [
        'pol_clinic_strict',
        'Clinic 24h Notice',
        'Free cancellation up to 24h before appointment. 50% fee between 4h and 24h. Blocked within 4h (admin override required).',
        24,
        4,
        4,
        50,
        100,
      ],
      [
        'pol_court_standard',
        'Court Standard 12h',
        'Free cancellation up to 12h before kickoff. 25% fee between 2h and 12h. Blocked within 2h.',
        12,
        2,
        2,
        25,
        75,
      ],
      [
        'pol_study_flexible',
        'Study Room Flexible',
        'Free cancellation up to 2h before start. No-penalty release window closes 15 minutes prior.',
        2,
        0.25,
        0.25,
        0,
        0,
      ],
    ] as const;

    for (const p of policies) {
      insertPolicy.run(...p);
    }

    const insertResource = db.prepare(`
      INSERT OR IGNORE INTO resources
        (id, slug, name, category, location, description, capacity, slot_duration_minutes, buffer_minutes, open_hour, close_hour, price_cents, amenities_json, active, policy_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);

    const resources = [
      [
        'res_clinic_physio',
        'physio-suite-a',
        'Physiotherapy Suite A',
        'clinic',
        'Wellness Wing · Floor 2',
        'Private clinical consultation room equipped for sports rehab, mobility assessments, and manual therapy.',
        2,
        45,
        15,
        9,
        17,
        8500,
        JSON.stringify(['Treatment table', 'Ultrasound unit', 'Sterilized sink', 'Accessible entry']),
        'pol_clinic_strict',
      ],
      [
        'res_clinic_dental',
        'dental-bay-3',
        'Dental Care Bay 3',
        'clinic',
        'Wellness Wing · Floor 1',
        'Routine checkups, hygiene appointments, and quick follow-up exams with sanitization buffer built in.',
        2,
        60,
        15,
        8,
        18,
        12000,
        JSON.stringify(['Digital X-ray', 'HEPA filtration', 'Patient monitor']),
        'pol_clinic_strict',
      ],
      [
        'res_court_padel1',
        'padel-court-1',
        'Indoor Padel Court 1',
        'court',
        'North Arena · Glass Bay',
        'Competition-grade panoramic glass padel court with LED anti-glare lighting and climate control.',
        4,
        60,
        10,
        7,
        22,
        4800,
        JSON.stringify(['LED floodlights', 'Ball machine optional', 'Locker access', 'Spectator bench']),
        'pol_court_standard',
      ],
      [
        'res_court_tennis2',
        'hard-court-2',
        'Hard Court 2 (Covered)',
        'court',
        'South Pavilion',
        'All-weather cushioned acrylic tennis court under a shaded canopy for singles or doubles play.',
        4,
        60,
        10,
        7,
        21,
        3600,
        JSON.stringify(['Canopy shade', 'Net adjuster', 'Water fountain']),
        'pol_court_standard',
      ],
      [
        'res_study_quiet4',
        'library-pod-4b',
        'Focus Study Room 4B',
        'study_room',
        'Central Library · Level 4',
        'Sound-insulated glass study room ideal for exam prep, pair programming, or thesis defense rehearsals.',
        6,
        60,
        0,
        8,
        22,
        0,
        JSON.stringify(['4K display', 'Glass whiteboard', 'USB-C dock', 'Soundproofing']),
        'pol_study_flexible',
      ],
      [
        'res_study_collab',
        'seminar-room-2c',
        'Capstone Studio 2C',
        'study_room',
        'Innovation Hall · Level 2',
        'Modular group workspace with dual monitors and conference mic for team standups and design reviews.',
        10,
        90,
        10,
        9,
        21,
        1500,
        JSON.stringify(['Dual displays', 'Conference speakerphone', 'Standing desks', 'Marker kit']),
        'pol_study_flexible',
      ],
    ] as const;

    for (const r of resources) {
      insertResource.run(...r, nowIso);
    }

    const existingBookings = (
      db.prepare('SELECT COUNT(*) as count FROM bookings').get() as { count: number }
    ).count;

    if (existingBookings > 0) return;

    const todayBase = dayStartUtc(formatLocalDateKey(referenceNow));
    const slotAt = (dayOffset: number, hour: number, minute = 0) =>
      toIsoUtc(addMinutes(todayBase, dayOffset * 1440 + hour * 60 + minute));

    const insertBooking = db.prepare(`
      INSERT INTO bookings (
        id, resource_id, user_id, title, notes, start_time, end_time, status,
        price_cents, refund_cents, penalty_cents, cancellation_tier, cancellation_reason,
        cancelled_at, idempotency_key, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);

    const insertEvent = db.prepare(`
      INSERT INTO booking_events (id, booking_id, actor_id, event_type, detail_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const seededBookings: Array<{
      id: string;
      resourceId: string;
      userId: string;
      title: string;
      notes: string;
      start: string;
      end: string;
      status: string;
      price: number;
      refund: number;
      penalty: number;
      tier: string | null;
      reason: string | null;
      cancelledAt: string | null;
    }> = [
      {
        id: 'bk_seed_1',
        resourceId: 'res_clinic_physio',
        userId: 'usr_maya',
        title: 'Knee mobility follow-up',
        notes: 'Bring prior MRI scan.',
        start: slotAt(0, 10, 0),
        end: slotAt(0, 10, 45),
        status: 'confirmed',
        price: 8500,
        refund: 0,
        penalty: 0,
        tier: null,
        reason: null,
        cancelledAt: null,
      },
      {
        id: 'bk_seed_2',
        resourceId: 'res_court_padel1',
        userId: 'usr_liam',
        title: 'Evening doubles match',
        notes: '4 players confirmed.',
        start: slotAt(1, 18, 0),
        end: slotAt(1, 19, 0),
        status: 'confirmed',
        price: 4800,
        refund: 0,
        penalty: 0,
        tier: null,
        reason: null,
        cancelledAt: null,
      },
      {
        id: 'bk_seed_3',
        resourceId: 'res_study_quiet4',
        userId: 'usr_sofia',
        title: 'Algorithms exam sprint',
        notes: 'Whiteboard session for graph theory.',
        start: slotAt(1, 14, 0),
        end: slotAt(1, 15, 0),
        status: 'confirmed',
        price: 0,
        refund: 0,
        penalty: 0,
        tier: null,
        reason: null,
        cancelledAt: null,
      },
      {
        id: 'bk_seed_4',
        resourceId: 'res_clinic_dental',
        userId: 'usr_maya',
        title: 'Annual hygiene exam',
        notes: 'Routine cleaning.',
        start: slotAt(2, 9, 0),
        end: slotAt(2, 10, 0),
        status: 'confirmed',
        price: 12000,
        refund: 0,
        penalty: 0,
        tier: null,
        reason: null,
        cancelledAt: null,
      },
      {
        id: 'bk_seed_5',
        resourceId: 'res_court_tennis2',
        userId: 'usr_maya',
        title: 'Singles practice set',
        notes: 'Serve drills.',
        start: slotAt(-1, 16, 0),
        end: slotAt(-1, 17, 0),
        status: 'completed',
        price: 3600,
        refund: 0,
        penalty: 0,
        tier: null,
        reason: null,
        cancelledAt: null,
      },
      {
        id: 'bk_seed_6',
        resourceId: 'res_clinic_physio',
        userId: 'usr_liam',
        title: 'Shoulder evaluation',
        notes: 'Post-tennis strain.',
        start: slotAt(-2, 11, 0),
        end: slotAt(-2, 11, 45),
        status: 'completed',
        price: 8500,
        refund: 0,
        penalty: 0,
        tier: null,
        reason: null,
        cancelledAt: null,
      },
      {
        id: 'bk_seed_7',
        resourceId: 'res_court_padel1',
        userId: 'usr_sofia',
        title: 'Friday padel ladder',
        notes: 'Cancelled due to travel.',
        start: slotAt(-3, 19, 0),
        end: slotAt(-3, 20, 0),
        status: 'cancelled',
        price: 4800,
        refund: 3600,
        penalty: 1200,
        tier: 'late_fee',
        reason: 'Flight delayed',
        cancelledAt: slotAt(-3, 14, 0),
      },
      {
        id: 'bk_seed_8',
        resourceId: 'res_study_collab',
        userId: 'usr_liam',
        title: 'Sprint architecture review',
        notes: 'Demo dry run.',
        start: slotAt(-1, 13, 0),
        end: slotAt(-1, 14, 30),
        status: 'completed',
        price: 1500,
        refund: 0,
        penalty: 0,
        tier: null,
        reason: null,
        cancelledAt: null,
      },
      {
        id: 'bk_seed_9',
        resourceId: 'res_court_tennis2',
        userId: 'usr_sofia',
        title: 'Morning rally',
        notes: 'Did not check in.',
        start: slotAt(-4, 8, 0),
        end: slotAt(-4, 9, 0),
        status: 'no_show',
        price: 3600,
        refund: 900,
        penalty: 2700,
        tier: null,
        reason: null,
        cancelledAt: null,
      },
      {
        id: 'bk_seed_10',
        resourceId: 'res_study_quiet4',
        userId: 'usr_maya',
        title: 'Thesis drafting block',
        notes: 'Quiet solo work.',
        start: slotAt(-2, 15, 0),
        end: slotAt(-2, 16, 0),
        status: 'completed',
        price: 0,
        refund: 0,
        penalty: 0,
        tier: null,
        reason: null,
        cancelledAt: null,
      },
    ];

    for (const b of seededBookings) {
      insertBooking.run(
        b.id,
        b.resourceId,
        b.userId,
        b.title,
        b.notes,
        b.start,
        b.end,
        b.status,
        b.price,
        b.refund,
        b.penalty,
        b.tier,
        b.reason,
        b.cancelledAt,
        `seed-idem-${b.id}`,
        nowIso,
        nowIso,
      );
      insertEvent.run(
        `evt_${b.id}_created`,
        b.id,
        b.userId,
        'booking.created',
        JSON.stringify({ source: 'seed', status: b.status }),
        nowIso,
      );
    }

    // Seed sample waitlist entry
    db.prepare(`
      INSERT OR IGNORE INTO waitlist_entries (id, resource_id, user_id, start_time, end_time, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'waiting', ?)
    `).run('wl_seed_1', 'res_court_padel1', 'usr_sofia', slotAt(1, 18, 0), slotAt(1, 19, 0), nowIso);

    // Seed sample conflict attempt logs for admin reporting
    const insertConflict = db.prepare(`
      INSERT OR IGNORE INTO conflict_attempts (id, resource_id, user_id, requested_start, requested_end, reason, source, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertConflict.run(
      'cfl_seed_1',
      'res_court_padel1',
      'usr_sofia',
      slotAt(1, 18, 0),
      slotAt(1, 19, 0),
      'SLOT_ALREADY_BOOKED',
      'api',
      nowIso,
    );
    insertConflict.run(
      'cfl_seed_2',
      'res_clinic_physio',
      'usr_liam',
      slotAt(0, 10, 45),
      slotAt(0, 11, 30),
      'BUFFER_WINDOW_VIOLATION',
      'api',
      nowIso,
    );

    // Seed confirmation email already sent & pending reminder job
    db.prepare(`
      INSERT OR IGNORE INTO jobs (id, type, dedupe_key, booking_id, payload_json, status, attempts, max_attempts, run_at, created_at, updated_at)
      VALUES (?, 'booking.confirmation', ?, 'bk_seed_2', ?, 'completed', 1, 4, ?, ?, ?)
    `).run(
      'job_seed_conf_2',
      'bk_seed_2:confirmation',
      JSON.stringify({ bookingId: 'bk_seed_2' }),
      nowIso,
      nowIso,
      nowIso,
    );

    db.prepare(`
      INSERT OR IGNORE INTO jobs (id, type, dedupe_key, booking_id, payload_json, status, attempts, max_attempts, run_at, created_at, updated_at)
      VALUES (?, 'booking.reminder_24h', ?, 'bk_seed_2', ?, 'pending', 0, 4, ?, ?, ?)
    `).run(
      'job_seed_rem_2',
      'bk_seed_2:reminder_24h',
      JSON.stringify({ bookingId: 'bk_seed_2' }),
      slotAt(0, 18, 0),
      nowIso,
      nowIso,
    );

    db.prepare(`
      INSERT OR IGNORE INTO email_outbox (id, job_id, booking_id, recipient, subject, body_text, body_html, template, status, sent_at)
      VALUES (?, 'job_seed_conf_2', 'bk_seed_2', 'liam.brooks@example.com', ?, ?, ?, 'booking.confirmation', 'sent', ?)
    `).run(
      'eml_seed_1',
      'Booking Confirmed · Indoor Padel Court 1',
      'Hi Liam Brooks, your booking "Evening doubles match" on Indoor Padel Court 1 is confirmed.',
      '<p>Hi <strong>Liam Brooks</strong>, your booking <em>Evening doubles match</em> on <strong>Indoor Padel Court 1</strong> is confirmed.</p>',
      nowIso,
    );
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const db = openDatabase(config.databasePath);
  runMigrations(db);
  seedDatabase(db);
  console.log('Seed completed successfully.');
  db.close();
}
