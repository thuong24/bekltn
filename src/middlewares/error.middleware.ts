import { Request, Response, NextFunction } from 'express';

export const errorHandler = (err: any, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[Error]', err);
  const status = err.status || err.statusCode || 500;
  const message = err.message || 'Lỗi máy chủ nội bộ';
  res.status(status).json({ success: false, message });
};

export const notFound = (_req: Request, res: Response) => {
  res.status(404).json({ success: false, message: 'Không tìm thấy tài nguyên' });
};
