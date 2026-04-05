import { PrismaClient, Role, SubmissionType } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Bắt đầu dọn dẹp và seed dữ liệu mới...');

  // Xóa dữ liệu cũ theo thứ tự phụ thuộc
  await prisma.notification.deleteMany();
  await prisma.score.deleteMany();
  await prisma.submission.deleteMany();
  await prisma.councilStudent.deleteMany();
  await prisma.councilMember.deleteMany();
  await prisma.council.deleteMany();
  await prisma.registration.deleteMany();
  await prisma.lecturerQuota.deleteMany();
  await prisma.lecturerField.deleteMany();
  await prisma.suggestedTopic.deleteMany();
  await prisma.criteria.deleteMany();
  await prisma.period.deleteMany();
  await prisma.user.deleteMany();

  const hashPw = async (pw: string) => bcrypt.hash(pw, 10);
  const defaultPw = await hashPw('123456');

  // ==================== USERS ====================
  const users = [
    { email: '323553@student.hcmute.edu.vn', password: await hashPw('323553'), name: 'ABC', mssv: '323553', role: Role.Student, major: 'QLCN', heDaoTao: 'CLC' },
    { email: 'thiennd@hcmute.edu.vn', password: defaultPw, name: 'Thầy A', role: Role.Lecturer, major: 'QLCN', heDaoTao: 'Daitra' },
    { email: '123@hcmute.edu.vn', password: defaultPw, name: 'TBM QLCN', role: Role.TBM, major: 'QLCN' },
    { email: 'thienise@gmail.com', password: defaultPw, name: 'Thầy ABC', role: Role.Lecturer, major: 'QLCN' },
    { email: '23124121@student.hcmute.edu.vn', password: defaultPw, name: 'Sinh viên B', mssv: '23124121', role: Role.Student, major: 'QLCN' },
    { email: '23124173@student.hcmute.edu.vn', password: defaultPw, name: 'Sinh viên C', mssv: '23124173', role: Role.Student, major: 'QLCN' },
    { email: 'ise.thien@gmail.com', password: defaultPw, name: 'Thầy C', role: Role.TBM, major: 'QLCN' },
    { email: 'logistic_prof@hcmute.edu.vn', password: defaultPw, name: 'Thầy Logistics', role: Role.Lecturer, major: 'Logistics' },
  ];

  for (const u of users) {
    await prisma.user.create({ data: u });
  }

  // ==================== PERIODS ====================
  const periodData = [
    { startReg: new Date('2026-03-29'), endReg: new Date('2026-04-07'), loaiDetai: SubmissionType.KLTN, major: 'QLCN', dot: 'Đợt 1 HK1 26-27', active: true },
    { startReg: new Date('2026-03-29'), endReg: new Date('2026-04-07'), loaiDetai: SubmissionType.BCTT, major: 'QLCN', dot: 'Đợt 2 HK1 26-27', active: true },
    { startReg: new Date('2026-03-29'), endReg: new Date('2026-04-07'), loaiDetai: SubmissionType.KLTN, major: 'ECom', dot: 'Đợt 1 HK1 26-27', active: true },
    { startReg: new Date('2026-03-29'), endReg: new Date('2026-04-07'), loaiDetai: SubmissionType.BCTT, major: 'ECom', dot: 'Đợt 2 HK1 26-27', active: true },
  ];

  for (const p of periodData) {
    await prisma.period.create({ data: p });
  }

  const allPeriods = await prisma.period.findMany();
  const qlcnBctt = allPeriods.find(p => p.major === 'QLCN' && p.loaiDetai === 'BCTT');
  const qlcnKltn = allPeriods.find(p => p.major === 'QLCN' && p.loaiDetai === 'KLTN');
  const ecomKltn = allPeriods.find(p => p.major === 'ECom' && p.loaiDetai === 'KLTN');

  // ==================== LECTURER FIELDS ====================
  const gvA = await prisma.user.findUnique({ where: { email: 'thiennd@hcmute.edu.vn' } });
  const gvABC = await prisma.user.findUnique({ where: { email: 'thienise@gmail.com' } });
  const gvC = await prisma.user.findUnique({ where: { email: 'ise.thien@gmail.com' } });

  const fields = [
    { lecturerId: gvA!.id, major: 'QLCN', field: 'Chất lượng' },
    { lecturerId: gvA!.id, major: 'QLCN', field: 'Sản xuất' },
    { lecturerId: gvA!.id, major: 'QLCN', field: 'Mô phỏng' },
    { lecturerId: gvABC!.id, major: 'QLCN', field: 'TKWeb' },
    { lecturerId: gvABC!.id, major: 'QLCN', field: 'KSCL' },
    { lecturerId: gvC!.id, major: 'QLCN', field: 'HR' },
    { lecturerId: gvC!.id, major: 'QLCN', field: 'Marketing' },
  ];

  for (const f of fields) {
    await prisma.lecturerField.create({ data: f });
  }

  // ==================== QUOTAS ====================
  const quotas = [
    { lecturerId: gvA!.id, periodId: qlcnBctt!.id, major: 'QLCN', heDaoTao: 'DaiTra', totalQuota: 7, approved: true },
    { lecturerId: gvABC!.id, periodId: qlcnBctt!.id, major: 'QLCN', heDaoTao: 'CLC', totalQuota: 8, approved: true },
    { lecturerId: gvC!.id, periodId: ecomKltn!.id, major: 'ECom', heDaoTao: 'DaiTra', totalQuota: 4, approved: true },
    { lecturerId: gvABC!.id, periodId: qlcnBctt!.id, major: 'QLCN', heDaoTao: 'DaiTra', totalQuota: 2, approved: true },
  ];

  for (const q of quotas) {
    await prisma.lecturerQuota.create({ data: q });
  }

  // ==================== CRITERIA ====================
  const criteria = [
    { code: 'TC1', name: 'Mục tiêu & Liên kết', description: 'Xác định mục tiêu rõ ràng...', maxScore: 1.0, scoreType: SubmissionType.BCTT },
    { code: 'TC2', name: 'Nội dung & Phân tích', description: 'Phù hợp mục tiêu, phân tích cơ sở...', maxScore: 6.0, scoreType: SubmissionType.BCTT },
    { code: 'TC3', name: 'Tiêu chí 3', description: 'Mô tả tiêu chí 3', maxScore: 1.0, scoreType: SubmissionType.BCTT },
    { code: 'TC4', name: 'Tiêu chí 4', description: 'Mô tả tiêu chí 4', maxScore: 1.0, scoreType: SubmissionType.BCTT },
    { code: 'TC5', name: 'Tiêu chí 5', description: 'Mô tả tiêu chí 5', maxScore: 1.0, scoreType: SubmissionType.BCTT },
    { code: 'TC1', name: 'Mục tiêu KLTN', description: 'Mục tiêu KLTN...', maxScore: 1.0, scoreType: SubmissionType.KLTN },
    { code: 'TC2', name: 'Nội dung KLTN', description: 'Nội dung KLTN...', maxScore: 6.0, scoreType: SubmissionType.KLTN },
  ];

  for (const c of criteria) {
    await prisma.criteria.create({ data: c });
  }

  // ==================== SUGGESTED TOPICS ====================
  const topics = [
    { lecturerId: gvA!.id, title: 'AI trong sản xuất', field: 'Sản xuất', major: 'QLCN', dot: 'Đợt 1 HK1 26-27' },
    { lecturerId: gvABC!.id, title: 'AI trong giáo dục', field: 'TKWeb', major: 'QLCN', dot: 'Đợt 2 HK1 26-27' },
    { lecturerId: gvC!.id, title: 'AI trong chất lượng', field: 'HR', major: 'QLCN', dot: 'Đợt 1 HK1 26-27' },
  ];

  for (const t of topics) {
    await prisma.suggestedTopic.create({ data: t });
  }

  console.log('✅ Seed hoàn thành rực rỡ!');
}

main()
  .catch(e => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
