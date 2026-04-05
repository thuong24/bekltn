import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth.middleware';
import prisma from '../utils/prisma';

export const getNotifications = async (req: AuthRequest, res: Response): Promise<void> => {
  const userId = req.user!.userId;
  const page = parseInt(req.query.page as string) || 1;
  const limit = parseInt(req.query.limit as string) || 20;

  const [notifications, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { receiverId: userId },
      include: { sender: { select: { name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.notification.count({ where: { receiverId: userId } }),
    prisma.notification.count({ where: { receiverId: userId, isRead: false } }),
  ]);

  res.json({ success: true, data: { notifications, total, unreadCount, page, limit } });
};

export const markAsRead = async (req: AuthRequest, res: Response): Promise<void> => {
  const userId = req.user!.userId;
  const { id } = req.params;

  if (id === 'all') {
    await prisma.notification.updateMany({ where: { receiverId: userId, isRead: false }, data: { isRead: true } });
  } else {
    await prisma.notification.updateMany({ where: { id: parseInt(id as string), receiverId: userId }, data: { isRead: true } });
  }

  res.json({ success: true, message: 'Đã đánh dấu đã đọc' });
};

export const deleteNotification = async (req: AuthRequest, res: Response): Promise<void> => {
  const userId = req.user!.userId;
  const { id } = req.params;
  await prisma.notification.deleteMany({ where: { id: parseInt(id as string), receiverId: userId } });
  res.json({ success: true, message: 'Đã xóa thông báo' });
};
