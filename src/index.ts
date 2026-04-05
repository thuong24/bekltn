import 'express-async-errors';
import express from 'express';
import http from 'http';
import cors from 'cors';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

import { initSocket } from './utils/socket';
import authRoutes from './routes/auth.routes';
import studentRoutes from './routes/student.routes';
import lecturerRoutes from './routes/lecturer.routes';
import tbmRoutes from './routes/tbm.routes';
import notificationRoutes from './routes/notification.routes';
import { errorHandler, notFound } from './middlewares/error.middleware';

const app = express();
const server = http.createServer(app);

const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:3000';
const PORT = process.env.PORT || 5000;

// Initialize Socket.io
initSocket(server, CLIENT_URL);

// Middlewares
app.use(cors({ origin: CLIENT_URL, credentials: true }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static file serving for uploads
const uploadPath = path.join(process.cwd(), process.env.UPLOAD_DIR || 'uploads');
app.use('/uploads', express.static(uploadPath, {
   setHeaders: (res, filePath) => {
      const ext = path.extname(filePath).toLowerCase();
      if (['.pdf', '.jpg', '.jpeg', '.png', '.gif'].includes(ext)) {
         res.setHeader('Content-Disposition', 'inline');
      }
   }
}));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/student', studentRoutes);
app.use('/api/lecturer', lecturerRoutes);
app.use('/api/tbm', tbmRoutes);
app.use('/api/notifications', notificationRoutes);

// Also allow shared period/field/lecturer endpoints without student role guard
app.use('/api/periods', (req: express.Request, res: express.Response, next: express.NextFunction) => {
   req.url = req.url === '/' ? '/periods' : req.url;
   next();
});

// Health check
app.get('/api/health', (_req: express.Request, res: express.Response) => {
   res.json({ success: true, message: 'Server đang hoạt động', timestamp: new Date().toISOString() });
});

// Error handlers
app.use(notFound);
app.use(errorHandler);

const HOST = '0.0.0.0';
server.listen(Number(PORT), HOST, () => {
   console.log(`Server chạy tại http://${HOST}:${PORT}`);
   console.log(`Socket.io đang lắng nghe trên ${CLIENT_URL}`);
});

export default app;
