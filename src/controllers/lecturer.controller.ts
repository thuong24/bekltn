import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth.middleware';
import prisma from '../utils/prisma';
import { RegistrationStatus, SubmissionType, CouncilRole, ApprovalStatus } from '@prisma/client';
import { emitNotification } from '../utils/socket';

// ===================== GUIDANCE =====================

export const getGuidanceStudents = async (req: AuthRequest, res: Response): Promise<void> => {
  const lecturerId = req.user!.userId;
  const { type, periodId } = req.query;

  const registrations = await prisma.registration.findMany({
    where: {
      lecturerId,
      ...(type ? { type: type as SubmissionType } : {}),
      ...(periodId ? { periodId: parseInt(periodId as string) } : {}),
    },
    include: {
      student: { select: { id: true, name: true, email: true, mssv: true, major: true, heDaoTao: true } },
      period: true,
      submissions: { orderBy: { version: 'desc' } },
      scores: { where: { graderId: lecturerId } } as any,
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ success: true, data: registrations });
};

export const getRegistrationDetail = async (req: AuthRequest, res: Response): Promise<void> => {
  const lecturerId = req.user!.userId;
  const { id } = req.params;

  const registration = await prisma.registration.findFirst({
    where: { id: parseInt(id as string) },
    include: {
      student: { select: { id: true, name: true, mssv: true, email: true, major: true, heDaoTao: true } },
      period: true,
      submissions: { orderBy: { version: 'desc' } },
      councilEntry: true,
      scores: { where: { graderId: lecturerId } } as any,
    },
  });

  if (!registration) {
    res.status(404).json({ success: false, message: 'Không tìm thấy đăng ký' });
    return;
  }

  res.json({ success: true, data: registration });
};

export const approveGuidance = async (req: AuthRequest, res: Response): Promise<void> => {
  const lecturerId = req.user!.userId;
  const { registrationIds, status, reason } = req.body;

  if (!Array.isArray(registrationIds) || registrationIds.length === 0) {
    res.status(400).json({ success: false, message: 'Danh sách đăng ký không hợp lệ' });
    return;
  }

  const validStatuses = ['APPROVED', 'REJECTED'];
  if (!validStatuses.includes(status)) {
    res.status(400).json({ success: false, message: 'Trạng thái không hợp lệ' });
    return;
  }

  const lecturer = await prisma.user.findUnique({ where: { id: lecturerId } });

  for (const regId of registrationIds) {
    const reg = await prisma.registration.findFirst({ where: { id: regId, lecturerId } });
    if (!reg) continue;

    await prisma.registration.update({
      where: { id: regId },
      data: {
        status: status === 'APPROVED' ? RegistrationStatus.APPROVED : RegistrationStatus.REJECTED,
        ...(reason ? { rejectionReason: reason } : {}),
      },
    });

    // Rollback quota if REJECTED
    if (status === 'REJECTED') {
      const quota = await prisma.lecturerQuota.findFirst({
        where: { lecturerId, periodId: reg.periodId },
      });
      if (quota && quota.usedQuota > 0) {
        await prisma.lecturerQuota.update({ where: { id: quota.id }, data: { usedQuota: { decrement: 1 } } });
      }
    }

    const notif = await prisma.notification.create({
      data: {
        receiverId: reg.studentId,
        senderId: lecturerId,
        title: status === 'APPROVED' ? 'Đăng ký được chấp thuận' : 'Đăng ký bị từ chối',
        content: status === 'APPROVED'
          ? `GV ${lecturer?.name || lecturer?.email} đã đồng ý hướng dẫn đề tài của bạn.`
          : `GV ${lecturer?.name || lecturer?.email} đã từ chối hướng dẫn. Lý do: ${reason || 'Không có'}`,
        type: 'APPROVAL',
        link: '/student/progress',
      },
    });

    try { emitNotification(reg.studentId, notif); } catch {}
  }

  res.json({ success: true, message: `Đã ${status === 'APPROVED' ? 'duyệt' : 'từ chối'} ${registrationIds.length} đăng ký` });
};

export const updateTopicName = async (req: AuthRequest, res: Response): Promise<void> => {
  const lecturerId = req.user!.userId;
  const { registrationId, topicName } = req.body;

  const reg = await prisma.registration.findFirst({ where: { id: registrationId, lecturerId } });
  if (!reg) { res.status(404).json({ success: false, message: 'Không tìm thấy đăng ký' }); return; }

  await prisma.registration.update({ where: { id: registrationId }, data: { topicName } });
  res.json({ success: true, message: 'Đã cập nhật tên đề tài' });
};

export const uploadTurnitin = async (req: AuthRequest, res: Response): Promise<void> => {
  const { registrationId } = req.body;
  const file = req.file;

  if (!file) {
    res.status(400).json({ success: false, message: 'Vui lòng upload file Turnitin' });
    return;
  }

  const submission = await prisma.submission.findFirst({
    where: { registrationId: parseInt(registrationId as string), version: 1 },
    include: { registration: true },
  });

  if (!submission) {
    res.status(404).json({ success: false, message: 'Không tìm thấy bài nộp của sinh viên để gán Turnitin' });
    return;
  }

  // Check if it's KLTN
  if (submission.registration.type !== SubmissionType.KLTN) {
    res.status(400).json({ success: false, message: 'Chỉ được phép upload Turnitin cho đồ án KLTN' });
    return;
  }

  // Check if already uploaded
  if (submission.turnitinUrl) {
    res.status(400).json({ success: false, message: 'File Turnitin đã được upload trước đó. Bạn chỉ được upload 1 lần duy nhất.' });
    return;
  }

  await prisma.submission.update({
    where: { id: submission.id },
    data: { turnitinUrl: `/uploads/${file.filename}` },
  });
  res.json({ success: true, message: 'Upload Turnitin thành công' });
};

// ===================== GRADING =====================

export const getGradingList = async (req: AuthRequest, res: Response): Promise<void> => {
  const lecturerId = req.user!.userId;
  const { role, type, periodId } = req.query;

  let where: any = {};

  if (role === 'GVHD') {
    where = { lecturerId, ...(type ? { type: type as SubmissionType } : {}), ...(periodId ? { periodId: parseInt(periodId as string) } : {}) };
  } else {
    if (role === 'GVPB') {
      // Chỉ lấy sinh viên mà giảng viên này được phân công phản biện (reviewerId)
      const councilStudents = await prisma.councilStudent.findMany({
        where: { reviewerId: lecturerId },
        include: {
          registration: {
            include: {
              student: { select: { id: true, name: true, email: true, mssv: true } },
              lecturer: { select: { id: true, name: true, email: true } },
              submissions: { where: { version: 1 } },
              scores: { where: { graderId: lecturerId, role: 'GVPB' } },
            },
          },
        },
      });
      res.json({ success: true, data: councilStudents.map((cs: any) => cs.registration) });
      return;
    } else if (role === 'COUNCIL') {
      // Lấy sinh viên từ các hội đồng mà giảng viên là thành viên (CTHD, ThukyHD, TVHD)
      const councilMembers = await prisma.councilMember.findMany({
        where: { lecturerId },
        select: { councilId: true }
      });
      const councilIds = councilMembers.map(m => m.councilId);

      const councilStudents = await prisma.councilStudent.findMany({
        where: { councilId: { in: councilIds } },
        include: {
          registration: {
            include: {
              student: { select: { id: true, name: true, email: true, mssv: true } },
              lecturer: { select: { id: true, name: true, email: true } },
              submissions: { where: { version: 1 } },
              scores: { where: { graderId: lecturerId, role: { not: 'GVPB' } } },
            },
          },
        },
      });
      
      const uniqueRegs = Array.from(new Map(councilStudents.map(cs => [cs.registration.id, cs.registration])).values());
      res.json({ success: true, data: uniqueRegs });
      return;
    }
  }

  const registrations = await prisma.registration.findMany({
    where,
    include: {
      student: { select: { id: true, name: true, email: true, mssv: true } },
      lecturer: { select: { id: true, name: true, email: true } },
      submissions: { where: { version: 1 } },
      scores: { where: { graderId: lecturerId } },
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ success: true, data: registrations });
};

export const getRubricTemplate = async (req: AuthRequest, res: Response): Promise<void> => {
  const { type } = req.query;
  const criteria = await prisma.criteria.findMany({
    where: type ? { scoreType: type as SubmissionType } : {},
    orderBy: { code: 'asc' },
  });
  res.json({ success: true, data: criteria });
};

export const submitScore = async (req: AuthRequest, res: Response): Promise<void> => {
  const graderId = req.user!.userId;
  const { studentId, registrationId, role, tc1, tc2, tc3, tc4, tc5, tc6, tc7, tc8, tc9, tc10, comments, questions } = req.body;

  const reg = await prisma.registration.findUnique({ 
    where: { id: parseInt(registrationId) },
    include: { councilEntry: true }
  });
  if (!reg) { res.status(404).json({ success: false, message: 'Không tìm thấy đăng ký' }); return; }

  if (reg.type === SubmissionType.KLTN && !reg.councilEntry) {
    res.status(400).json({ success: false, message: 'Sinh viên chưa được phân công hội đồng, chưa thể chấm điểm.' });
    return;
  }

  const scores_list = [tc1, tc2, tc3, tc4, tc5, tc6, tc7, tc8, tc9, tc10].map(Number);
  const totalScore = scores_list.reduce((a, b) => a + (b || 0), 0);

  // Validate against rubric max scores
  const rubric = await prisma.criteria.findMany({ where: { scoreType: reg.type } });
  for (const c of rubric) {
    const scoreVal = parseFloat(req.body[c.code.toLowerCase()] || 0);
    if (scoreVal > c.maxScore) {
      res.status(400).json({ success: false, message: `Tiêu chí ${c.code} (${c.name}) tối đa là ${c.maxScore} điểm.` });
      return;
    }
  }

  const existing = await prisma.score.findFirst({ where: { studentId: parseInt(studentId), graderId, registrationId: parseInt(registrationId), role } });

  if (existing) {
    await prisma.score.update({
      where: { id: existing.id },
      data: { tc1, tc2, tc3, tc4, tc5, tc6, tc7, tc8, tc9, tc10, totalScore, comments, questions },
    });
  } else {
    await (prisma.score.create as any)({
      data: { studentId: parseInt(studentId), graderId, registrationId: parseInt(registrationId), role, tc1, tc2, tc3, tc4, tc5, tc6, tc7, tc8, tc9, tc10, totalScore, comments, questions },
    });
  }

  // Update registration status
  if (role === 'GVHD') {
    let nextStatus: RegistrationStatus = RegistrationStatus.GRADING;
    if (reg.type === SubmissionType.BCTT) {
      nextStatus = totalScore >= 5.0 ? RegistrationStatus.PASSED : RegistrationStatus.FAILED;
    }
    
    await prisma.registration.update({ where: { id: reg.id }, data: { status: nextStatus } });
    
    const notif = await prisma.notification.create({
      data: {
        receiverId: parseInt(studentId),
        senderId: graderId,
        title: 'Giảng viên đã chấm điểm',
        content: `Giảng viên hướng dẫn đã chấm điểm cho ${reg.type} của bạn. Kết quả: ${nextStatus === 'PASSED' ? 'ĐẠT' : (nextStatus === 'FAILED' ? 'KHÔNG ĐẠT' : 'Đang xử lý')}`,
        type: 'GRADING',
        link: '/student/progress',
      },
    });
    try { emitNotification(parseInt(studentId), notif); } catch {}
  }

  res.json({ success: true, message: 'Lưu điểm thành công', data: { totalScore } });
};

// ===================== COUNCIL =====================

export const getCouncilStudents = async (req: AuthRequest, res: Response): Promise<void> => {
  const lecturerId = req.user!.userId;

  const memberships = await prisma.councilMember.findMany({
    where: { lecturerId },
    include: {
      council: {
        include: {
          students: {
            include: {
              registration: {
                include: {
                  student: { select: { id: true, name: true, email: true, mssv: true } },
                  submissions: true,
                  scores: { include: { grader: { select: { name: true, email: true } } } },
                },
              },
            },
          },
          members: { include: { lecturer: { select: { id: true, name: true, email: true } } } },
        },
      },
    },
  });

  const allBienbans = await prisma.bienban.findMany({ where: { secretaryId: lecturerId } });

  const finalData = memberships.map(mb => {
    if (mb.role === 'ThukyHD') {
      mb.council.students.forEach(cs => {
        const studentEmail = cs.registration?.student?.email;
        if (studentEmail) {
          const bb = allBienbans.find(b => b.studentEmail === studentEmail);
          if (bb) {
            (cs.registration as any).bienban = bb;
          }
        }
      });
    }
    return mb;
  });

  res.json({ success: true, data: finalData });
};

export const getStudentScores = async (req: AuthRequest, res: Response): Promise<void> => {
  const { studentId, registrationId } = req.params;

  const scores = await prisma.score.findMany({
    where: {
      studentId: parseInt(studentId as string),
      ...(registrationId ? { registrationId: parseInt(registrationId as string) } : {}),
    },
    include: { grader: { select: { name: true, email: true, role: true } } },
  });

  const totalScore = scores.length > 0
    ? scores.reduce((sum, s) => sum + (s.totalScore || 0), 0) / scores.length
    : 0;

  res.json({ success: true, data: { scores, finalScore: totalScore.toFixed(2) } });
};

export const createOrUpdateMinutes = async (req: AuthRequest, res: Response): Promise<void> => {
  const secretaryId = req.user!.userId;
  const { studentEmail, councilFeedback } = req.body;
  const file = req.file;

  const existing = await prisma.bienban.findFirst({ where: { studentEmail, secretaryId } });

  if (existing) {
    await prisma.bienban.update({
      where: { id: existing.id },
      data: { councilFeedback, ...(file ? { fileUrl: `/uploads/${file.filename}` } : {}) },
    });
  } else {
    await prisma.bienban.create({
      data: { studentEmail, secretaryId, councilFeedback, ...(file ? { fileUrl: `/uploads/${file.filename}` } : {}) },
    });
  }

  res.json({ success: true, message: 'Lưu biên bản thành công' });
};

export const approveRevision = async (req: AuthRequest, res: Response): Promise<void> => {
  const chairmanId = req.user!.userId;
  const { registrationId, approved, reason } = req.body;

  const submission = await prisma.submission.findFirst({
    where: { registrationId: parseInt(registrationId), version: 2 },
  });
  if (!submission) { res.status(404).json({ success: false, message: 'Không tìm thấy bài chỉnh sửa' }); return; }

  if (submission.gvhdApproval !== ApprovalStatus.APPROVED) {
    res.status(400).json({ success: false, message: 'GVHD chưa duyệt. Chủ tịch chỉ được duyệt sau GVHD.' });
    return;
  }

  await prisma.submission.update({
    where: { id: submission.id },
    data: { cthdApproval: approved ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED },
  });

  const reg = await prisma.registration.findUnique({ where: { id: parseInt(registrationId) } });
  if (reg) {
    if (approved) {
      await prisma.registration.update({ where: { id: reg.id }, data: { status: RegistrationStatus.COMPLETED } });
    }
    const notif = await prisma.notification.create({
      data: {
        receiverId: reg.studentId,
        senderId: chairmanId,
        title: approved ? 'Chủ tịch hội đồng đã duyệt bài chỉnh sửa' : 'Chủ tịch hội đồng từ chối bài chỉnh sửa',
        content: approved ? 'Chúc mừng! Bài chỉnh sửa của bạn đã được hội đồng phê duyệt. KLTN hoàn thành.' : `Lý do: ${reason || ''}`,
        type: 'APPROVAL',
        link: '/student/progress',
      },
    });
    try { emitNotification(reg.studentId, notif); } catch {}
  }

  res.json({ success: true, message: `Đã ${approved ? 'duyệt' : 'từ chối'} bài chỉnh sửa` });
};

// ===================== SUGGESTED TOPICS =====================

export const getSuggestedTopics = async (req: AuthRequest, res: Response): Promise<void> => {
  const lecturerId = req.user!.userId;
  const topics = await prisma.suggestedTopic.findMany({
    where: { lecturerId },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ success: true, data: topics });
};

export const createSuggestedTopic = async (req: AuthRequest, res: Response): Promise<void> => {
  const lecturerId = req.user!.userId;
  const { title, field, major, description, dot } = req.body;

  const topic = await prisma.suggestedTopic.create({
    data: { lecturerId, title, field, major, description, dot },
  });
  res.status(201).json({ success: true, data: topic });
};

export const deleteSuggestedTopic = async (req: AuthRequest, res: Response): Promise<void> => {
  const lecturerId = req.user!.userId;
  const { id } = req.params;

  const topic = await prisma.suggestedTopic.findFirst({ where: { id: parseInt(id as string), lecturerId } });
  if (!topic) { res.status(404).json({ success: false, message: 'Không tìm thấy đề tài' }); return; }

  await prisma.suggestedTopic.delete({ where: { id: parseInt(id as string) } });
  res.json({ success: true, message: 'Đã xóa đề tài gợi ý' });
};

export const submitRevisionApproval = async (req: AuthRequest, res: Response): Promise<void> => {
  const lecturerId = req.user!.userId;
  const { registrationId, approved, reason } = req.body;

  const submission = await prisma.submission.findFirst({
    where: { registrationId: parseInt(registrationId), version: 2 },
  });
  if (!submission) { res.status(404).json({ success: false, message: 'Không tìm thấy bài chỉnh sửa' }); return; }

  const reg = await prisma.registration.findFirst({ where: { id: parseInt(registrationId), lecturerId } });
  if (!reg) { res.status(403).json({ success: false, message: 'Bạn không phải GVHD của sinh viên này' }); return; }

  await prisma.submission.update({
    where: { id: submission.id },
    data: { gvhdApproval: approved ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED },
  });

  const notif = await prisma.notification.create({
    data: {
      receiverId: reg.studentId,
      senderId: lecturerId,
      title: approved ? 'GVHD đã duyệt bài chỉnh sửa' : 'GVHD từ chối bài chỉnh sửa',
      content: approved ? 'GVHD đã đồng ý. Đang chờ Chủ tịch hội đồng duyệt cuối cùng.' : `Lý do: ${reason || ''}`,
      type: 'APPROVAL',
      link: '/student/progress',
    },
  });
  try { emitNotification(reg.studentId, notif); } catch {}

  res.json({ success: true, message: `Đã ${approved ? 'chấp thuận' : 'từ chối'} bản chỉnh sửa` });
};

export const finishDefense = async (req: AuthRequest, res: Response): Promise<void> => {
  const lecturerId = req.user!.userId;
  const { registrationId } = req.body;

  // 1. Kiểm tra quyền và Lấy danh sách thành viên hội đồng
  const councilStudent = await prisma.councilStudent.findUnique({
    where: { registrationId: parseInt(registrationId) },
    include: { 
      council: {
        include: { members: true } // Lấy TOÀN BỘ thành viên
      }
    }
  });

  if (!councilStudent) {
     res.status(404).json({ success: false, message: 'Không tìm thấy thông tin hội đồng cho sinh viên này' });
     return;
  }

  // Kiểm tra xem user hiện tại có phải Thư ký của hội đồng này không
  const isSecretary = councilStudent.council.members.some(m => m.lecturerId === lecturerId && m.role === 'ThukyHD');
  if (!isSecretary) {
    res.status(403).json({ success: false, message: 'Chỉ Thư ký hội đồng mới có quyền kết thúc bảo vệ' });
    return;
  }

  // 2. Kiểm tra xem tất cả thành viên đã chấm điểm chưa
  const totalMembers = councilStudent.council.members.length;
  const scores = await prisma.score.findMany({
    where: { 
      registrationId: parseInt(registrationId),
      role: { in: ['CTHD', 'ThukyHD', 'TVHD', 'GVPB'] } // Các vai trò trong hội đồng
    },
    select: { graderId: true }
  });
  
  // Lấy danh sách graderId duy nhất đã chấm
  const gradedCount = new Set(scores.map(s => s.graderId)).size;

  if (gradedCount < totalMembers) {
    res.status(400).json({ 
      success: false, 
      message: `Chưa thể kết thúc bảo vệ. Hội đồng có ${totalMembers} thành viên nhưng mới có ${gradedCount} người nhập điểm. Vui lòng đợi chấm điểm đầy đủ.` 
    });
    return;
  }

  // 3. Cập nhật trạng thái sinh viên sang REVISING
  await prisma.registration.update({
    where: { id: parseInt(registrationId) },
    data: { status: RegistrationStatus.REVISING }
  });

  // 4. Đánh dấu đã bảo vệ ở bảng councilStudent
  await prisma.councilStudent.update({
    where: { id: councilStudent.id },
    data: { isDefended: true, defenseEnd: true }
  });

  res.json({ success: true, message: 'Đã kết thúc bảo vệ thành công. Sinh viên có thể nộp bản chỉnh sửa.' });
};

