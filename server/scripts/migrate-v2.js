// Converts VERSION 1 data (one hard-coded "Mathematics" subject with quiz1/midterm marks) into the
// new subjects system. Safe to run more than once. Run:  npm run migrate
//   • every school gets a "Mathematics" subject
//   • every class gets it, taught by the class's first teacher, with two assessments: Quiz 1 and Midterm (out of 100)
//   • every old mark becomes a score, then the old marks are removed
//   • schools created in version 1 (plan "free", no status) become Standard + active, so nothing locks them out
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { Assessment, Class, ClassSubject, LegacyMark, School, Score, Student, Subject } from '../src/models/index.js';
import { limitsFor } from '../src/config/plans.js';

// Version-1 schools have plan "free" and no status. Use the raw collection: the new model would refuse the old plan name.
export async function upgradeSchools() {
  const old = await School.collection.find({ $or: [{ status: { $exists: false } }, { plan: 'free' }] }).toArray();
  for (const s of old) {
    await School.collection.updateOne({ _id: s._id }, { $set: { plan: 'standard', status: 'active', limits: limitsFor('standard'), dataVersion: s.dataVersion || 0, chatwootAccountId: s.chatwootAccountId || '' } });
  }
  return old.length;
}

export async function migrateV2() {
  const schools = await LegacyMark.distinct('schoolId');
  const report = { schools: 0, scores: 0, upgraded: await upgradeSchools() };
  for (const schoolId of schools) {
    report.schools += 1;
    const subject = (await Subject.findOne({ schoolId, nameKey: 'mathematics' })) || (await Subject.create({ schoolId, name: 'Mathematics', nameKey: 'mathematics' }));
    const classes = await Class.find({ schoolId }).lean();
    for (const cls of classes) {
      const teacherId = cls.teacherIds?.[0] || null;
      await ClassSubject.updateOne({ classId: cls._id, subjectId: subject._id }, { $setOnInsert: { schoolId, teacherId } }, { upsert: true });
      for (const [i, name] of ['Quiz 1', 'Midterm'].entries()) {
        const exists = await Assessment.findOne({ schoolId, classId: cls._id, subjectId: subject._id, name });
        if (!exists) await Assessment.create({ schoolId, classId: cls._id, subjectId: subject._id, name, max: 100, order: i + 1 });
      }
    }
    for (const mark of await LegacyMark.find({ schoolId }).lean()) {
      const student = await Student.findById(mark.studentId).lean(); if (!student) continue;
      for (const [field, name] of [['quiz1', 'Quiz 1'], ['midterm', 'Midterm']]) {
        if (!mark[field]) continue; // 0 meant "not entered" in version 1
        const a = await Assessment.findOne({ schoolId, classId: student.classId, subjectId: subject._id, name });
        if (a) { await Score.updateOne({ studentId: mark.studentId, assessmentId: a._id }, { $set: { schoolId, score: mark[field] } }, { upsert: true }); report.scores += 1; }
      }
    }
    await LegacyMark.deleteMany({ schoolId });
    await School.updateOne({ _id: schoolId }, { $inc: { dataVersion: 1 } });
  }
  return report;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('migrate-v2.js')) {
  await connectDB();
  const r = await migrateV2();
  console.log(`✅ Migrated marks for ${r.schools} school(s) (${r.scores} scores). Upgraded ${r.upgraded} version-1 school(s) to the Standard plan.${r.schools + r.upgraded === 0 ? ' (Nothing to migrate.)' : ''}`);
  await mongoose.disconnect();
}
