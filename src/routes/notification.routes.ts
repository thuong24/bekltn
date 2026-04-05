import { Router } from 'express';
import { authenticate } from '../middlewares/auth.middleware';
import { getNotifications, markAsRead, deleteNotification } from '../controllers/notification.controller';

const router = Router();

router.use(authenticate);
router.get('/', getNotifications);
router.patch('/:id/read', markAsRead);
router.delete('/:id', deleteNotification);

export default router;
