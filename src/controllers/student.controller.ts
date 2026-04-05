import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth.middleware';
import prisma from '../utils/prisma';
import { RegistrationStatus, SubmissionType } from '@prisma/client';

export const getMyProfile = async (req: AuthRequest, res: Response): Promise<void> => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.userId },
    select: { id: true, email: true, name: true, mssv: true, role: true, major: true, heDaoTao: true },
  });
  res.json({ success: true, data: user });
};

export const getMyStatus = async (req: AuthRequest, res: Response): Promise<void> => {
  const studentId = req.user!.userId;

  const bcttReg = await prisma.registration.findFirst({
    where: { studentId, type: SubmissionType.BCTT },
    orderBy: { createdAt: 'desc' },
    include: { period: true, lecturer: { select: { name: true, email: true } } },
  });

  const kltnReg = await prisma.registration.findFirst({
    where: { studentId, type: SubmissionType.KLTN },
    orderBy: { createdAt: 'desc' },
    include: { period: true, lecturer: { select: { name: true, email: true } } },
  });

  const bcttPassed = bcttReg?.status === RegistrationStatus.PASSED ||
    bcttReg?.status === RegistrationStatus.DEFENDING ||
    bcttReg?.status === RegistrationStatus.POST_DEFENSE ||
    bcttReg?.status === RegistrationStatus.REVISING ||
    bcttReg?.status === RegistrationStatus.COMPLETED;

  let currentStage = 'NONE';
  if (!bcttReg) currentStage = 'NONE';
  else if (!bcttPassed) currentStage = 'BCTT';
  else if (!kltnReg) currentStage = 'BCTT_PASSED';
  else currentStage = 'KLTN';

  res.json({
    success: true,
    data: {
      currentStage,
      bcttRegistration: bcttReg,
      kltnRegistration: kltnReg,
      bcttPassed,
    },
  });
};

export const getPeriods = async (req: AuthRequest, res: Response): Promise<void> => {
  const { type, active, major, heDaoTao } = req.query;
  const where: any = {};
  if (type) where.loaiDetai = type as SubmissionType;
  if (active !== undefined) where.active = active === 'true';
  if (major) where.major = major as string;
  if (heDaoTao) {
    where.lecturerQuotas = {
      some: { heDaoTao: heDaoTao as string }
    };
  }

  const periods = await prisma.period.findMany({ where, orderBy: { createdAt: 'desc' } });
  res.json({ success: true, data: periods });
};

export const getFields = async (req: AuthRequest, res: Response): Promise<void> => {
  const { major } = req.query;
  const where: any = {};
  if (major) where.major = major as string;

  const fields = await prisma.lecturerField.groupBy({
    by: ['field'],
    where,
  });
  res.json({ success: true, data: fields.map((f) => f.field) });
};

export const getLecturers = async (req: AuthRequest, res: Response): Promise<void> => {
  const { major, field, periodId } = req.query;

  const lecturerFields = await prisma.lecturerField.findMany({
    where: {
      ...(major ? { major: major as string } : {}),
      ...(field ? { field: field as string } : {}),
    },
    include: {
      lecturer: {
        select: { id: true, name: true, email: true, major: true },
      },
    },
  });

  const uniqueLecturers = new Map<number, any>();
  for (const lf of lecturerFields) {
    if (!uniqueLecturers.has(lf.lecturerId)) {
      let quota = null;
      if (periodId) {
        quota = await prisma.lecturerQuota.findFirst({
          where: {
            lecturerId: lf.lecturerId,
            periodId: parseInt(periodId as string),
            approved: true,
          },
        });
      }
      uniqueLecturers.set(lf.lecturerId, {
        ...lf.lecturer,
        fields: [],
        quota: quota
          ? { total: quota.totalQuota, used: quota.usedQuota, available: quota.totalQuota - quota.usedQuota }
          : null,
      });
    }
    uniqueLecturers.get(lf.lecturerId).fields.push(lf.field);
  }

  // Sort: lecturers with matching field first
  const result = Array.from(uniqueLecturers.values()).sort((a, b) => {
    const aMatch = field ? a.fields.includes(field) : false;
    const bMatch = field ? b.fields.includes(field) : false;
    if (aMatch && !bMatch) return -1;
    if (!aMatch && bMatch) return 1;
    return 0;
  });

  res.json({ success: true, data: result });
};

export const registerBCTT = async (req: AuthRequest, res: Response): Promise<void> => {
  const studentId = req.user!.userId;
  const { topicName, field, lecturerEmail, periodId } = req.body;

  const student = await prisma.user.findUnique({ where: { id: studentId } });
  if (!student) { res.status(404).json({ success: false, message: 'Không tìm thấy sinh viên' }); return; }

  // Check existing registration
  const existing = await prisma.registration.findFirst({
    where: { studentId, type: SubmissionType.BCTT, periodId: parseInt(periodId) },
  });
  if (existing) {
    res.status(400).json({ success: false, message: 'Bạn đã đăng ký BCTT trong đợt này' });
    return;
  }

  const lecturer = await prisma.user.findUnique({ where: { email: lecturerEmail } });
  if (!lecturer) { res.status(404).json({ success: false, message: 'Không tìm thấy giảng viên' }); return; }

  const period = await prisma.period.findUnique({ where: { id: parseInt(periodId) } });
  if (!period || !period.active) {
    res.status(400).json({ success: false, message: 'Đợt đăng ký không hợp lệ hoặc chưa mở' });
    return;
  }

  // Check quota
  const quota = await prisma.lecturerQuota.findFirst({
    where: { 
      lecturerId: lecturer.id, 
      periodId: parseInt(periodId), 
      major: student.major || '',
      heDaoTao: student.heDaoTao || '',
      approved: true 
    },
  });
  if (!quota || (quota.usedQuota || 0) >= quota.totalQuota) {
    res.status(400).json({ success: false, message: `Giảng viên không có chỉ tiêu cho hệ ${student.heDaoTao || 'này'} hoặc đã hết chỉ tiêu.` });
    return;
  }

  const [registration] = await prisma.$transaction([
    prisma.registration.create({
      data: { studentId, lecturerId: lecturer.id, periodId: parseInt(periodId), type: SubmissionType.BCTT, topicName, field },
    }),
    prisma.lecturerQuota.update({
      where: { id: quota.id },
      data: { usedQuota: { increment: 1 } },
    }),
    prisma.notification.create({
      data: {
        receiverId: lecturer.id,
        senderId: studentId,
        title: 'Sinh viên đăng ký hướng dẫn BCTT',
        content: `${student.name || student.email} đã đăng ký hướng dẫn BCTT với đề tài: "${topicName}"`,
        type: 'REGISTRATION',
        link: '/lecturer/guidance',
      },
    }),
  ]);

  // Emit realtime notification
  try {
    const { emitNotification } = await import('../utils/socket');
    const notif = await prisma.notification.findFirst({ where: { receiverId: lecturer.id }, orderBy: { createdAt: 'desc' } });
    emitNotification(lecturer.id, notif);
  } catch {}

  res.status(201).json({ success: true, data: registration, message: 'Đăng ký BCTT thành công, đang chờ giảng viên duyệt' });
};

export const getMyBCTT = async (req: AuthRequest, res: Response): Promise<void> => {
  const studentId = req.user!.userId;
  const registrations = await (prisma.registration.findMany as any)({
    where: { studentId, type: SubmissionType.BCTT },
    include: {
      lecturer: { select: { name: true, email: true } },
      period: true,
      submissions: { orderBy: { createdAt: 'desc' } },
      scores: { include: { grader: { select: { name: true, email: true } } } },
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ success: true, data: registrations });
};

export const submitBCTT = async (req: AuthRequest, res: Response): Promise<void> => {
  const studentId = req.user!.userId;
  const { registrationId } = req.body;
  const files = req.files as { [fieldname: string]: Express.Multer.File[] };

  const registration = await prisma.registration.findFirst({
    where: { id: parseInt(registrationId), studentId, type: SubmissionType.BCTT },
  });
  if (!registration) {
    res.status(404).json({ success: false, message: 'Không tìm thấy đăng ký' });
    return;
  }
  if (registration.status !== RegistrationStatus.APPROVED) {
    res.status(400).json({ success: false, message: 'Đăng ký chưa được duyệt' });
    return;
  }

  const fileUrl = files?.bcttFile?.[0] ? `/uploads/${files.bcttFile[0].filename}` : undefined;
  const fileConfirmUrl = files?.confirmFile?.[0] ? `/uploads/${files.confirmFile[0].filename}` : undefined;

  const submission = await prisma.submission.create({
    data: {
      studentId,
      registrationId: registration.id,
      type: SubmissionType.BCTT,
      version: 1,
      fileUrl,
      fileConfirmUrl,
    },
  });
  await prisma.registration.update({ where: { id: registration.id }, data: { status: RegistrationStatus.SUBMITTED } });

  // Notify GVHD
  const notif = await prisma.notification.create({
    data: {
      receiverId: registration.lecturerId,
      senderId: studentId,
      title: 'Sinh viên đã nộp bài BCTT',
      content: `Sinh viên đã nộp báo cáo thực tập. Vui lòng xem xét và chấm điểm.`,
      type: 'SUBMISSION',
      link: '/lecturer/guidance',
    },
  });
  
  try {
    const { emitNotification } = await import('../utils/socket');
    emitNotification(registration.lecturerId, notif);
  } catch {}

  res.status(201).json({ success: true, data: submission, message: 'Nộp bài BCTT thành công' });
};

export const getBCTTResult = async (req: AuthRequest, res: Response): Promise<void> => {
  const studentId = req.user!.userId;
  const reg = await prisma.registration.findFirst({
    where: { studentId, type: SubmissionType.BCTT },
    include: {
      submissions: { orderBy: { version: 'desc' } },
      scores: { include: { grader: { select: { name: true, email: true } } } } as any,
      period: true,
      lecturer: { select: { name: true, email: true } },
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ success: true, data: reg });
};

export const registerKLTN = async (req: AuthRequest, res: Response): Promise<void> => {
  const studentId = req.user!.userId;
  const { topicName, field, lecturerEmail, periodId } = req.body;

  const student = await prisma.user.findUnique({ where: { id: studentId } });
  if (!student) { res.status(404).json({ success: false, message: 'Không tìm thấy sinh viên' }); return; }

  const bcttReg = await prisma.registration.findFirst({
    where: { studentId, type: SubmissionType.BCTT, status: RegistrationStatus.PASSED },
  });
  if (!bcttReg) {
    res.status(403).json({ success: false, message: 'Bạn cần hoàn thành (PASSED) BCTT trước khi đăng ký KLTN' });
    return;
  }

  // Use lecturer from BCTT if not provided
  const preferredLecturerEmail = lecturerEmail || bcttReg.lecturerId;
  let lecturer;
  if (typeof preferredLecturerEmail === 'string') {
    lecturer = await prisma.user.findUnique({ where: { email: preferredLecturerEmail } });
  } else {
    lecturer = await prisma.user.findUnique({ where: { id: preferredLecturerEmail } });
  }

  if (!lecturer) { res.status(404).json({ success: false, message: 'Không tìm thấy giảng viên' }); return; }

  const period = await prisma.period.findUnique({ where: { id: parseInt(periodId) } });
  if (!period || !period.active) {
    res.status(400).json({ success: false, message: 'Đợt đăng ký không hợp lệ hoặc chưa mở' });
    return;
  }

  const quota = await prisma.lecturerQuota.findFirst({
    where: { 
      lecturerId: lecturer.id, 
      periodId: parseInt(periodId), 
      major: student?.major || '',
      heDaoTao: student?.heDaoTao || '',
      approved: true 
    },
  });
  if (!quota || (quota.usedQuota || 0) >= quota.totalQuota) {
    res.status(400).json({ success: false, message: `Giảng viên không có chỉ tiêu cho hệ ${student?.heDaoTao || 'này'} hoặc đã hết chỉ tiêu.` });
    return;
  }

  const [registration] = await prisma.$transaction([
    prisma.registration.create({
      data: { studentId, lecturerId: lecturer.id, periodId: parseInt(periodId), type: SubmissionType.KLTN, topicName, field },
    }),
    prisma.lecturerQuota.update({ where: { id: quota.id }, data: { usedQuota: { increment: 1 } } }),
    prisma.notification.create({
      data: {
        receiverId: lecturer.id,
        senderId: studentId,
        title: 'Sinh viên đăng ký hướng dẫn KLTN',
        content: `${student?.name || student?.email} đã đăng ký hướng dẫn KLTN với đề tài: "${topicName}"`,
        type: 'REGISTRATION',
        link: '/lecturer/guidance',
      },
    }),
  ]);

  try {
    const { emitNotification } = await import('../utils/socket');
    const notif = await prisma.notification.findFirst({ where: { receiverId: lecturer.id }, orderBy: { createdAt: 'desc' } });
    emitNotification(lecturer.id, notif);
  } catch {}

  res.status(201).json({ success: true, data: registration, message: 'Đăng ký KLTN thành công' });
};

export const getMyKLTN = async (req: AuthRequest, res: Response): Promise<void> => {
  const studentId = req.user!.userId;
  const registration = await prisma.registration.findFirst({
    where: { studentId, type: SubmissionType.KLTN },
    include: {
      lecturer: { select: { name: true, email: true } },
      period: true,
      submissions: { orderBy: { version: 'asc' } },
      scores: { include: { grader: { select: { name: true, email: true, role: true } } } } as any,
      councilEntry: {
        include: {
          council: { include: { members: { include: { lecturer: { select: { name: true, email: true } } } } } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!registration) {
    res.json({ success: true, data: null });
    return;
  }

  const studentInfo = await prisma.user.findUnique({ where: { id: studentId } });
  const bienbans = studentInfo ? await prisma.bienban.findMany({ where: { studentEmail: studentInfo.email } }) : [];

  res.json({ success: true, data: { ...(registration as any), bienbans } });
};

export const submitKLTN = async (req: AuthRequest, res: Response): Promise<void> => {
  const studentId = req.user!.userId;
  const { registrationId } = req.body;
  const files = req.files as { [fieldname: string]: Express.Multer.File[] };

  const registration = await prisma.registration.findFirst({
    where: { id: parseInt(registrationId), studentId, type: SubmissionType.KLTN },
    include: { lecturer: true },
  });
  if (!registration) {
    res.status(404).json({ success: false, message: 'Không tìm thấy đăng ký' });
    return;
  }

  const fileUrl = files?.kltnFile?.[0] ? `/uploads/${files.kltnFile[0].filename}` : undefined;
  const submission = await prisma.submission.create({
    data: { studentId, registrationId: registration.id, type: SubmissionType.KLTN, version: 1, fileUrl },
  });
  await prisma.registration.update({ where: { id: registration.id }, data: { status: RegistrationStatus.SUBMITTED } });

  // Notify GVHD
  await prisma.notification.create({
    data: {
      receiverId: registration.lecturerId,
      senderId: studentId,
      title: 'Sinh viên đã nộp bài KLTN',
      content: `Sinh viên đã nộp bài KLTN. Vui lòng upload Turnitin và chấm điểm.`,
      type: 'SUBMISSION',
      link: '/lecturer/guidance',
    },
  });

  res.status(201).json({ success: true, data: submission, message: 'Nộp bài KLTN thành công' });
};

export const submitRevision = async (req: AuthRequest, res: Response): Promise<void> => {
  const studentId = req.user!.userId;
  const { registrationId } = req.body;
  const files = req.files as { [fieldname: string]: Express.Multer.File[] };

  const registration = await prisma.registration.findFirst({
    where: { id: parseInt(registrationId), studentId, type: SubmissionType.KLTN },
    include: { lecturer: true, councilEntry: { include: { council: { include: { members: true } } } } },
  });
  if (!registration) {
    res.status(404).json({ success: false, message: 'Không tìm thấy đăng ký' });
    return;
  }

  const revisionUrl = files?.revisionFile?.[0] ? `/uploads/${files.revisionFile[0].filename}` : undefined;
  const giaiTrinhUrl = files?.giaiTrinhFile?.[0] ? `/uploads/${files.giaiTrinhFile[0].filename}` : undefined;

  const existing = await prisma.submission.findFirst({
    where: { registrationId: registration.id, version: 2 },
  });

  if (existing) {
    await prisma.submission.update({
      where: { id: existing.id },
      data: { revisionUrl, giaiTrinhUrl, gvhdApproval: 'PENDING', cthdApproval: 'PENDING' },
    });
  } else {
    await prisma.submission.create({
      data: { studentId, registrationId: registration.id, type: SubmissionType.KLTN, version: 2, revisionUrl, giaiTrinhUrl },
    });
  }

  await prisma.registration.update({ where: { id: registration.id }, data: { status: RegistrationStatus.REVISING } });

  // Notify GVHD and CTHD
  await prisma.notification.create({
    data: {
      receiverId: registration.lecturerId,
      senderId: studentId,
      title: 'Sinh viên đã nộp bài chỉnh sửa',
      content: 'Sinh viên đã nộp bài KLTN chỉnh sửa. Vui lòng xem xét và duyệt.',
      type: 'REVISION',
      link: '/lecturer/guidance',
    },
  });

  res.json({ success: true, message: 'Nộp bài chỉnh sửa thành công, đang chờ duyệt' });
};

export const getRevisionStatus = async (req: AuthRequest, res: Response): Promise<void> => {
  const studentId = req.user!.userId;
  const reg = await prisma.registration.findFirst({
    where: { studentId, type: SubmissionType.KLTN },
    include: { submissions: { where: { version: 2 } } },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ success: true, data: reg?.submissions?.[0] || null });
};

export const getMyCouncil = async (req: AuthRequest, res: Response): Promise<void> => {
  const studentId = req.user!.userId;
  const reg = await prisma.registration.findFirst({
    where: { studentId, type: SubmissionType.KLTN },
    include: {
      councilEntry: {
        include: {
          council: {
            include: {
              members: { include: { lecturer: { select: { id: true, name: true, email: true } } } },
            },
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ success: true, data: reg?.councilEntry || null });
};

export const getKLTNResult = async (req: AuthRequest, res: Response): Promise<void> => {
  const studentId = req.user!.userId;
  const reg = await prisma.registration.findFirst({
    where: { studentId, type: SubmissionType.KLTN },
    include: {
      scores: { include: { grader: { select: { name: true, email: true } } } } as any,
      submissions: { orderBy: { version: 'asc' } },
      period: true,
      lecturer: { select: { name: true, email: true } },
      councilEntry: {
        include: { council: { include: { members: { include: { lecturer: { select: { name: true, email: true } } } } } } },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ success: true, data: reg });
};
