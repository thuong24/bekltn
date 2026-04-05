import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth.middleware';
import prisma from '../utils/prisma';
import { emitNotification } from '../utils/socket';

export const getLecturersQuota = async (req: AuthRequest, res: Response): Promise<void> => {
  const { periodId, major } = req.query;

  const quotas = await prisma.lecturerQuota.findMany({
    where: {
      ...(periodId ? { periodId: parseInt(periodId as string) } : {}),
      ...(major ? { major: major as string } : {}),
    },
    include: {
      lecturer: { select: { id: true, name: true, email: true, major: true, heDaoTao: true } },
      period: true,
    },
    orderBy: { lecturerId: 'asc' },
  });
  res.json({ success: true, data: quotas });
};

export const createPeriod = async (req: AuthRequest, res: Response): Promise<void> => {
  const { dot, startReg, endReg, loaiDetai, major } = req.body;
  try {
    const newPeriod = await prisma.period.create({
      data: {
        dot,
        startReg: new Date(startReg),
        endReg: new Date(endReg),
        loaiDetai,
        major,
        active: true,
      },
    });
    res.status(201).json({ success: true, data: newPeriod, message: 'Tạo đợt thành công' });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message || 'Lỗi khi tạo đợt' });
  }
};

export const approveQuota = async (req: AuthRequest, res: Response): Promise<void> => {
  const { quotaIds, approved } = req.body;

  await prisma.lecturerQuota.updateMany({
    where: { id: { in: quotaIds } },
    data: { approved },
  });

  res.json({ success: true, message: `Đã ${approved ? 'duyệt' : 'hủy duyệt'} ${quotaIds.length} quota` });
};

export const setQuota = async (req: AuthRequest, res: Response): Promise<void> => {
  const { lecturerId, periodId, major, heDaoTao, totalQuota } = req.body;

  const existing = await prisma.lecturerQuota.findFirst({
    where: { lecturerId: parseInt(lecturerId), periodId: parseInt(periodId), major, heDaoTao },
  });

  if (existing) {
    await prisma.lecturerQuota.update({
      where: { id: existing.id },
      data: { totalQuota: parseInt(totalQuota) },
    });
  } else {
    await prisma.lecturerQuota.create({
      data: { lecturerId: parseInt(lecturerId), periodId: parseInt(periodId), major, heDaoTao, totalQuota: parseInt(totalQuota), approved: true },
    });
  }

  res.json({ success: true, message: 'Đã cập nhật quota' });
};

export const assignReviewer = async (req: AuthRequest, res: Response): Promise<void> => {
  const { assignments } = req.body; // [{ registrationId, reviewerEmail }]

  for (const item of assignments) {
    const reviewer = await prisma.user.findUnique({ where: { email: item.reviewerEmail } });
    if (!reviewer) continue;

    const councilStudent = await prisma.councilStudent.findFirst({
      where: { registrationId: item.registrationId },
      include: { registration: { include: { student: true } } }
    });

    if (!councilStudent) {
      res.status(400).json({ 
        success: false, 
        message: `Sinh viên ${item.registrationId} chưa được gán vào hội đồng. Hãy thực hiện 'Gán SV vào Hội đồng' trước.` 
      });
      return;
    }

    await prisma.councilStudent.update({
      where: { id: councilStudent.id },
      data: { reviewerId: reviewer.id },
    });

    const reg = councilStudent.registration;
    const notif = await prisma.notification.create({
      data: {
        receiverId: reviewer.id,
        title: 'Phân công phản biện',
        content: `Bạn được phân công phản biện đề tài: "${reg.topicName}" của SV ${reg.student.name || reg.student.email}`,
        type: 'ASSIGNMENT',
        link: '/lecturer/review',
      },
    });
    try { emitNotification(reviewer.id, notif); } catch {}
  }

  res.json({ success: true, message: 'Phân công phản biện thành công' });
};

export const assignCouncilMembers = async (req: AuthRequest, res: Response): Promise<void> => {
  const { councilId, members } = req.body; // members: [{ lecturerEmail, role }]

  const council = await prisma.council.findUnique({ where: { id: councilId } });
  if (!council) { res.status(404).json({ success: false, message: 'Không tìm thấy hội đồng' }); return; }

  for (const m of members) {
    const lecturer = await prisma.user.findUnique({ where: { email: m.lecturerEmail } });
    if (!lecturer) continue;

    await prisma.councilMember.upsert({
      where: { councilId_lecturerId_role: { councilId, lecturerId: lecturer.id, role: m.role } },
      create: { councilId, lecturerId: lecturer.id, role: m.role },
      update: {},
    });

    const notif = await prisma.notification.create({
      data: {
        receiverId: lecturer.id,
        title: 'Phân công hội đồng',
        content: `Bạn được phân công làm ${m.role} trong hội đồng "${council.name}".`,
        type: 'ASSIGNMENT',
        link: '/lecturer/council',
      },
    });
    try { emitNotification(lecturer.id, notif); } catch {}
  }

  res.json({ success: true, message: 'Phân công thành viên hội đồng thành công' });
};

export const createCouncil = async (req: AuthRequest, res: Response): Promise<void> => {
  const { name, diaPoint, defenseDate, periodId } = req.body;

  const council = await prisma.council.create({
    data: { name, diaPoint, defenseDate: defenseDate ? new Date(defenseDate) : undefined, periodId: periodId ? parseInt(periodId) : undefined },
  });
  res.status(201).json({ success: true, data: council });
};

export const assignStudentToCouncil = async (req: AuthRequest, res: Response): Promise<void> => {
  const { councilId, registrationIds } = req.body;

  const council = await prisma.council.findUnique({ 
    where: { id: councilId },
    include: { members: true }
  });
  if (!council) { res.status(404).json({ success: false, message: 'Không tìm thấy hội đồng' }); return; }

  // Tìm giảng viên có vai trò GVPB trong hội đồng này
  const reviewerMember = council.members.find(m => m.role === 'GVPB');

  for (const regId of registrationIds) {
    const reg = await prisma.registration.findUnique({ where: { id: regId } });
    if (!reg) continue;

    await prisma.councilStudent.upsert({
      where: { registrationId: regId },
      create: { 
        councilId, 
        registrationId: regId,
        reviewerId: reviewerMember?.lecturerId // Tự động gán nếu có
      },
      update: { 
        councilId,
        reviewerId: reviewerMember?.lecturerId // Cập nhật lại nếu thay đổi hội đồng
      },
    });

    const notif = await prisma.notification.create({
      data: {
        receiverId: reg.studentId,
        title: 'Thông báo lịch bảo vệ',
        content: `Bạn đã được xếp vào hội đồng "${council.name}"${council.diaPoint ? ` tại ${council.diaPoint}` : ''}.`,
        type: 'ASSIGNMENT',
        link: '/student/progress',
      },
    });
    try { emitNotification(reg.studentId, notif); } catch {}
  }

  res.json({ success: true, message: 'Gán sinh viên vào hội đồng thành công' });
};

export const getCouncils = async (req: AuthRequest, res: Response): Promise<void> => {
  const { periodId } = req.query;

  const councils = await (prisma.council.findMany as any)({
    where: periodId ? { periodId: parseInt(periodId as string) } : {},
    include: {
      members: {
        include: { lecturer: { select: { id: true, name: true, email: true } } },
      },
      students: {
        include: {
          registration: {
            include: {
              student: { select: { id: true, name: true, email: true, mssv: true } },
            },
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  res.json({ success: true, data: councils });
};


export const getScoreStats = async (req: AuthRequest, res: Response): Promise<void> => {
  const { periodId, type } = req.query;

  const registrations = await prisma.registration.findMany({
    where: {
      ...(periodId ? { periodId: parseInt(periodId as string) } : {}),
      ...(type ? { type: type as any } : {}),
    },
    include: {
      student: { select: { id: true, name: true, email: true, mssv: true } },
      scores: { include: { grader: { select: { name: true, email: true } } } },
      period: true,
      lecturer: { select: { name: true, email: true } },
    },
    orderBy: { createdAt: 'desc' },
  });

  const data = registrations.map((reg: any) => {
    const avgScore = reg.scores?.length
      ? (reg.scores.reduce((s: number, sc: any) => s + (sc.totalScore || 0), 0) / reg.scores.length).toFixed(2)
      : null;
    return { ...reg, avgScore };
  });

  res.json({ success: true, data });
};

export const getRevisionStats = async (req: AuthRequest, res: Response): Promise<void> => {
  const submissions = await prisma.submission.findMany({
    where: { version: 2 },
    include: {
      student: { select: { name: true, email: true, mssv: true } },
      registration: {
        include: {
          lecturer: { select: { name: true, email: true } },
          period: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ success: true, data: submissions });
};

export const updateFinalStatus = async (req: AuthRequest, res: Response): Promise<void> => {
  const { registrationId, status, lecturerId } = req.body;

  const updateData: any = {};
  if (status) updateData.status = status;
  if (lecturerId) updateData.lecturerId = parseInt(lecturerId);

  await prisma.registration.update({ where: { id: parseInt(registrationId) }, data: updateData });
  res.json({ success: true, message: 'Cập nhật thành công' });
};

export const getAllStudents = async (req: AuthRequest, res: Response): Promise<void> => {
  const { periodId, type, status, major } = req.query;

  const registrations = await prisma.registration.findMany({
    where: {
      ...(periodId ? { periodId: parseInt(periodId as string) } : {}),
      ...(type ? { type: type as any } : {}),
      ...(status ? { status: status as any } : {}),
      ...(major ? { student: { major: major as string } } : {}),
    },
    include: {
      student: { select: { id: true, name: true, email: true, mssv: true, major: true, heDaoTao: true } },
      lecturer: { select: { id: true, name: true, email: true } },
      period: true,
      councilEntry: { include: { council: true } },
    },
    orderBy: { createdAt: 'desc' },
  });

  res.json({ success: true, data: registrations });
};

export const importFromGoogleSheets = async (req: AuthRequest, res: Response): Promise<void> => {
  const { sheetUrl, type } = req.body;
  // type: 'users' | 'periods' | 'quotas'

  // Extract spreadsheet ID from URL
  const match = sheetUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!match) {
    res.status(400).json({ success: false, message: 'URL Google Sheets không hợp lệ' });
    return;
  }

  const spreadsheetId = match[1];

  // Use public CSV export
  const csvUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv`;

  try {
    const response = await fetch(csvUrl);
    if (!response.ok) {
      res.status(400).json({ success: false, message: 'Không thể đọc Google Sheets. Đảm bảo sheet đã public.' });
      return;
    }

    const csvText = await response.text();
    const lines = csvText.trim().split('\n');
    const headers = lines[0].split(',').map(h => h.trim().replace(/"/g, ''));
    const rows = lines.slice(1).map(line => {
      const vals = line.match(/(".*?"|[^,]+)(?=,|$)/g)?.map(v => v.replace(/^"|"$/g, '').trim()) || [];
      const obj: any = {};
      headers.forEach((h, i) => { obj[h] = vals[i] || ''; });
      return obj;
    });

    let imported = 0;

    if (type === 'users') {
      for (const row of rows) {
        if (!row.Email) continue;
        await prisma.user.upsert({
          where: { email: row.Email.toLowerCase().trim() },
          create: {
            email: row.Email.toLowerCase().trim(),
            password: await (await import('bcryptjs')).default.hash(row.MS || '123456', 10),
            name: row.Ten || null,
            mssv: row.MS || null,
            role: row.Role as any,
            major: row.Major || null,
            heDaoTao: row.HeDaoTao || null,
          },
          update: {
            name: row.Ten || undefined,
            mssv: row.MS || undefined,
            role: row.Role as any,
            major: row.Major || undefined,
            heDaoTao: row.HeDaoTao || undefined,
          },
        });
        imported++;
      }
    } else if (type === 'periods') {
      for (const row of rows) {
        if (!row.Dot) continue;
        await prisma.period.create({
          data: {
            startReg: new Date(row.StartReg + ' 2025'),
            endReg: new Date(row.EndReg + ' 2025'),
            loaiDetai: row.Loaidetai as any,
            major: row.Major || 'QLCN',
            dot: row.Dot,
            active: row.Active === 'Yes',
          },
        }).catch(() => {});
        imported++;
      }
    }

    res.json({ success: true, message: `Import thành công ${imported} bản ghi`, imported });
  } catch (err: any) {
    res.status(500).json({ success: false, message: `Lỗi import: ${err.message}` });
  }
};

export const getStatistics = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const totalStudents = await prisma.user.count({ where: { role: 'Student' } });
    
    const registrations = await prisma.registration.findMany({
       include: { period: true, councilEntry: true }
    });

    const activeRegistrations = registrations.filter(r => r.status !== 'COMPLETED' && r.status !== 'FAILED').length;
    const completedRegistrations = registrations.filter(r => r.status === 'COMPLETED').length;
    const failedRegistrations = registrations.filter(r => r.status === 'FAILED').length;
    
    // Tìm KLTN chưa có hội đồng (councilEntry là null)
    const unassignedCount = registrations.filter(r => r.type === 'KLTN' && !r.councilEntry).length;

    // Group by period
    const byPeriodMap: Record<number, any> = {};
    for (const r of registrations) {
       if (!r.period) continue;
       const pId = r.period.id;
       if (!byPeriodMap[pId]) {
         byPeriodMap[pId] = {
           periodId: pId,
           periodName: r.period.dot,
           type: r.period.loaiDetai,
           pendingCount: 0,
           guidingCount: 0,
           completedCount: 0
         };
       }
       
       if (['PENDING', 'REJECTED'].includes(r.status)) byPeriodMap[pId].pendingCount++;
       else if (r.status === 'COMPLETED') byPeriodMap[pId].completedCount++;
       else byPeriodMap[pId].guidingCount++;
    }

    res.json({
      success: true,
      data: {
        totalStudents,
        activeRegistrations,
        completedRegistrations,
        failedRegistrations,
        unassignedCount,
        byPeriod: Object.values(byPeriodMap)
      }
    });

  } catch (error: any) {
    res.status(500).json({ success: false, message: 'Lỗi khi lấy dữ liệu thống kê' });
  }
};
