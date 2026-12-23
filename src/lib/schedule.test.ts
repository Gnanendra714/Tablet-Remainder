import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTodaySchedule,
  getDueAppointmentReminders,
  getNextEstimatedRefillDate,
  getNextScheduledTime,
  getTimeSlot,
  getUpcomingMedicationReminders,
  groupScheduleBySlot,
  makeDoseLogId,
} from './schedule.ts';
import type { Appointment, CareProfile, DoseLog, Medication } from '../types/care.ts';

const testProfile: CareProfile = {
  id: 'p1',
  parentName: 'Test Parent',
  age: 74,
  relationLabel: 'Mother',
  parentUid: '',
  ownerUid: 'u1',
  caregiverIds: ['u1'],
  bloodGroup: '',
  gracePeriodMinutes: 30,
  lastInviteCode: '',
};

describe('Medication Scheduling, Refill Estimation, and Smart Reminders', () => {
  it('maps times into Morning, Afternoon, Evening, and Night slots', () => {
    assert.equal(getTimeSlot('07:30'), 'morning');
    assert.equal(getTimeSlot('13:15'), 'afternoon');
    assert.equal(getTimeSlot('18:45'), 'evening');
    assert.equal(getTimeSlot('22:00'), 'night');
    assert.equal(getTimeSlot('01:00'), 'night');
  });

  it('respects active flag, startDate, and endDate', () => {
    const now = new Date('2026-12-18T10:00:00');
    const meds: Medication[] = [
      {
        id: 'm_active',
        profileId: 'p1',
        name: 'Active Med',
        dosage: '10 mg',
        form: 'tablet',
        mealTiming: 'after_meal',
        instructions: '',
        photoUrl: '',
        frequency: 'twice_daily',
        times: ['08:00', '20:00'],
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        stockCount: 20,
        lowStockThreshold: 5,
        gracePeriodMinutes: 30,
        refillReminderEnabled: true,
        active: true,
        createdByUid: 'u1',
      },
      {
        id: 'm_inactive',
        profileId: 'p1',
        name: 'Inactive Med',
        dosage: '5 mg',
        form: 'tablet',
        mealTiming: 'anytime',
        instructions: '',
        photoUrl: '',
        frequency: 'once_daily',
        times: ['09:00'],
        startDate: '2026-12-01',
        endDate: '',
        stockCount: 10,
        lowStockThreshold: 5,
        gracePeriodMinutes: 30,
        refillReminderEnabled: true,
        active: false,
        createdByUid: 'u1',
      },
      {
        id: 'm_ended',
        profileId: 'p1',
        name: 'Ended Med',
        dosage: '5 mg',
        form: 'tablet',
        mealTiming: 'anytime',
        instructions: '',
        photoUrl: '',
        frequency: 'once_daily',
        times: ['09:00'],
        startDate: '2026-11-01',
        endDate: '2026-12-10',
        stockCount: 10,
        lowStockThreshold: 5,
        gracePeriodMinutes: 30,
        refillReminderEnabled: true,
        active: true,
        createdByUid: 'u1',
      },
    ];

    const schedule = buildTodaySchedule(meds, [], testProfile, now);
    assert.equal(schedule.length, 2);
    assert.equal(schedule[0].medication.id, 'm_active');
    assert.equal(schedule[0].status, 'missed'); // 08:00 + 30m < 10:00
    assert.equal(schedule[1].status, 'upcoming'); // 20:00

    const grouped = groupScheduleBySlot(schedule);
    assert.equal(grouped.find((g) => g.id === 'morning')?.items.length, 1);
    assert.equal(grouped.find((g) => g.id === 'evening')?.items.length, 1);
  });

  it('prevents duplicate confirmation via deterministic doseLog ID and marks taken accurately', () => {
    const now = new Date('2026-12-18T10:00:00');
    const med: Medication = {
      id: 'm1',
      profileId: 'p1',
      name: 'Med One',
      dosage: '1 tablet',
      form: 'tablet',
      mealTiming: 'with_meal',
      instructions: '',
      photoUrl: '',
      frequency: 'once_daily',
      times: ['08:00'],
      startDate: '2026-12-01',
      endDate: '',
      stockCount: 15,
      lowStockThreshold: 5,
      gracePeriodMinutes: 30,
      refillReminderEnabled: true,
      active: true,
      createdByUid: 'u1',
    };

    const logId = makeDoseLogId('m1', '2026-12-18', '08:00');
    assert.equal(logId, 'm1_2026-12-18_0800');

    const logs: DoseLog[] = [
      {
        id: logId,
        profileId: 'p1',
        medicationId: 'm1',
        medicationName: 'Med One',
        dosage: '1 tablet',
        scheduledDate: '2026-12-18',
        scheduledTime: '08:00',
        status: 'taken',
        confirmedByUid: 'u1',
        confirmedByRole: 'caregiver',
        confirmedByName: 'Caregiver',
        notes: '',
      },
    ];

    const schedule = buildTodaySchedule([med], logs, testProfile, now);
    assert.equal(schedule[0].status, 'taken');
    assert.equal(getNextScheduledTime(med, now), '08:00 AM tomorrow');
  });

  it('calculates next estimated refill date, upcoming dose reminders, and due appointment reminders', () => {
    const istProfile: CareProfile = { ...testProfile, timezone: 'Asia/Kolkata' };
    const now = new Date('2026-12-18T07:50:00+05:30');
    const med: Medication = {
      id: 'm_refill',
      profileId: 'p1',
      name: 'Metformin',
      dosage: '500 mg',
      form: 'tablet',
      mealTiming: 'with_meal',
      instructions: '',
      photoUrl: '',
      frequency: 'twice_daily',
      times: ['08:00', '20:00'],
      startDate: '2026-12-01',
      endDate: '',
      stockCount: 10,
      lowStockThreshold: 4,
      gracePeriodMinutes: 30,
      refillReminderEnabled: true,
      active: true,
      createdByUid: 'u1',
    };

    // 10 tablets / 2 per day = 5 days -> 2026-12-23
    assert.equal(getNextEstimatedRefillDate(med, now, 'Asia/Kolkata'), '2026-12-23');

    const schedule = buildTodaySchedule([med], [], istProfile, now);
    const upcoming = getUpcomingMedicationReminders(schedule, 15);
    assert.equal(upcoming.length, 1);
    assert.equal(upcoming[0].scheduledTime, '08:00');

    const appts: Appointment[] = [
      {
        id: 'a1',
        profileId: 'p1',
        doctorName: 'Dr. Rao',
        specialty: 'Cardiology',
        hospitalName: 'City Hospital',
        hospitalAddress: '',
        phone: '',
        appointmentAt: '2026-12-18T09:00',
        reminderLeadMinutes: 120,
        notes: '',
        status: 'upcoming',
        createdByUid: 'u1',
      },
      {
        id: 'a2',
        profileId: 'p1',
        doctorName: 'Dr. Sen',
        specialty: 'General',
        hospitalName: 'Care Clinic',
        hospitalAddress: '',
        phone: '',
        appointmentAt: '2026-12-25T10:00',
        reminderLeadMinutes: 120,
        notes: '',
        status: 'upcoming',
        createdByUid: 'u1',
      },
    ];
    const dueAppts = getDueAppointmentReminders(appts, now, 'Asia/Kolkata');
    assert.equal(dueAppts.length, 1);
    assert.equal(dueAppts[0].id, 'a1');
  });

  it('evaluates medication dates and missed doses in parent IANA timezone (Asia/Kolkata & America/Los_Angeles)', () => {
    // 2026-12-18 22:30 UTC is 2026-12-19 04:00 IST (Asia/Kolkata) and 2026-12-18 14:30 PST (America/Los_Angeles)
    const nowUtc = new Date('2026-12-18T22:30:00Z');
    const med: Medication = {
      id: 'm_tz',
      profileId: 'p1',
      name: 'Blood Pressure Pill',
      dosage: '5 mg',
      form: 'tablet',
      mealTiming: 'anytime',
      instructions: '',
      photoUrl: '',
      frequency: 'once_daily',
      times: ['08:00'],
      startDate: '2026-12-01',
      endDate: '',
      stockCount: 20,
      lowStockThreshold: 5,
      gracePeriodMinutes: 30,
      refillReminderEnabled: true,
      active: true,
      createdByUid: 'u1',
    };

    const indiaSchedule = buildTodaySchedule(
      [med],
      [],
      { ...testProfile, timezone: 'Asia/Kolkata' },
      nowUtc
    );
    assert.equal(indiaSchedule[0].scheduledDate, '2026-12-19');
    assert.equal(indiaSchedule[0].status, 'upcoming'); // 04:00 IST vs 08:00 IST

    const laSchedule = buildTodaySchedule(
      [med],
      [],
      { ...testProfile, timezone: 'America/Los_Angeles' },
      nowUtc
    );
    assert.equal(laSchedule[0].scheduledDate, '2026-12-18');
    assert.equal(laSchedule[0].status, 'missed'); // 14:30 PST vs 08:00 PST
  });

  it('handles America/New_York DST spring-forward and fall-back accurately', () => {
    const med: Medication = {
      id: 'm_dst',
      profileId: 'p1',
      name: 'Heart Med',
      dosage: '10 mg',
      form: 'tablet',
      mealTiming: 'anytime',
      instructions: '',
      photoUrl: '',
      frequency: 'once_daily',
      times: ['01:30'],
      startDate: '2026-01-01',
      endDate: '',
      stockCount: 30,
      lowStockThreshold: 5,
      gracePeriodMinutes: 30,
      refillReminderEnabled: true,
      active: true,
      createdByUid: 'u1',
    };

    // Spring-forward: 2026-03-08 02:00 EST jumps to 03:00 EDT.
    // 07:10 UTC = 03:10 EDT -> real elapsed time since 01:30 EST (06:30 UTC) is 40 min (> 30 grace) -> missed.
    const springNow = new Date('2026-03-08T07:10:00Z');
    const springSchedule = buildTodaySchedule(
      [med],
      [],
      { ...testProfile, timezone: 'America/New_York' },
      springNow
    );
    assert.equal(springSchedule[0].minutesPastDue, 40);
    assert.equal(springSchedule[0].status, 'missed');

    // Fall-back: 2026-11-01 01:59 EDT falls back to 01:00 EST.
    // 06:15 UTC = 01:15 EST (second 01:15). First 01:30 EDT was 05:30 UTC -> 45 min elapsed (> 30 grace) -> missed.
    const fallNow = new Date('2026-11-01T06:15:00Z');
    const fallSchedule = buildTodaySchedule(
      [med],
      [],
      { ...testProfile, timezone: 'America/New_York' },
      fallNow
    );
    assert.equal(fallSchedule[0].minutesPastDue, 45);
    assert.equal(fallSchedule[0].status, 'missed');
  });

  it('filters schedules by ISO daysOfWeek and reflects skipped dose logs accurately', () => {
    // 2026-12-22 is a Tuesday (ISO weekday 2)
    const tuesdayUtc = new Date('2026-12-22T04:00:00Z'); // 09:30 IST
    const monOnly: Medication = {
      id: 'm_mon',
      profileId: 'p1',
      name: 'Weekly Vitamin D',
      dosage: '60000 IU',
      form: 'capsule',
      mealTiming: 'after_meal',
      instructions: '',
      photoUrl: '',
      frequency: 'custom',
      times: ['08:00'],
      daysOfWeek: [1], // Monday only
      startDate: '2026-12-01',
      endDate: '',
      stockCount: 8,
      lowStockThreshold: 2,
      gracePeriodMinutes: 30,
      refillReminderEnabled: true,
      active: true,
      createdByUid: 'u1',
    };
    const tueMed: Medication = {
      ...monOnly,
      id: 'm_tue',
      name: 'Tuesday Tablet',
      daysOfWeek: [2],
    };
    const skippedLog: DoseLog = {
      id: 'd_skip',
      profileId: 'p1',
      medicationId: 'm_tue',
      medicationName: 'Tuesday Tablet',
      dosage: '60000 IU',
      scheduledDate: '2026-12-22',
      scheduledTime: '08:00',
      status: 'skipped',
      confirmationSource: 'user_confirmed',
      confirmedByUid: 'u1',
      confirmedByRole: 'parent',
      confirmedByName: 'Parent',
      notes: 'Doctor advised skip',
    };

    const schedule = buildTodaySchedule(
      [monOnly, tueMed],
      [skippedLog],
      { ...testProfile, timezone: 'Asia/Kolkata' },
      tuesdayUtc
    );
    assert.equal(schedule.length, 1);
    assert.equal(schedule[0].medication.id, 'm_tue');
    assert.equal(schedule[0].status, 'skipped');
  });
});
