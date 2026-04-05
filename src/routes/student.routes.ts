import { Router } from 'express';
import { authenticate, requireRole } from '../middlewares/auth.middleware';
import { upload } from '../middlewares/upload.middleware';
import {
  getMyProfile, getMyStatus, getPeriods, getFields, getLecturers,
  registerBCTT, getMyBCTT, submitBCTT, getBCTTResult,
  registerKLTN, getMyKLTN, submitKLTN, submitRevision, getRevisionStatus, getMyCouncil, getKLTNResult,
} from '../controllers/student.controller';
import { getRubricTemplate } from '../controllers/lecturer.controller';

const router = Router();

router.use(authenticate);

router.get('/me', getMyProfile);
router.get('/me/status', getMyStatus);

// Metadata endpoints - Allow Lecturer and TBM to see these
router.use('/periods', requireRole('Student', 'Lecturer', 'TBM'));
router.get('/periods', getPeriods);
router.use('/fields', requireRole('Student', 'Lecturer', 'TBM'));
router.get('/fields', getFields);
router.use('/lecturers', requireRole('Student', 'Lecturer', 'TBM'));
router.get('/lecturers', getLecturers);
router.use('/rubric-template', requireRole('Student', 'Lecturer', 'TBM'));
router.get('/rubric-template', getRubricTemplate);

router.use(requireRole('Student')); // Re-apply Student role for other routes

router.post('/registrations/bctt', registerBCTT);
router.get('/registrations/bctt/me', getMyBCTT);
router.post('/submissions/bctt', upload.fields([{ name: 'bcttFile', maxCount: 1 }, { name: 'confirmFile', maxCount: 1 }]), submitBCTT);
router.get('/results/bctt/me', getBCTTResult);

router.post('/registrations/kltn', registerKLTN);
router.get('/registrations/kltn/me', getMyKLTN);
router.get('/councils/kltn/me', getMyCouncil);
router.post('/submissions/kltn', upload.fields([{ name: 'kltnFile', maxCount: 1 }]), submitKLTN);
router.get('/results/kltn/me', getKLTNResult);
router.post('/submissions/kltn/revision', upload.fields([{ name: 'revisionFile', maxCount: 1 }, { name: 'giaiTrinhFile', maxCount: 1 }]), submitRevision);
router.get('/submissions/kltn/revision/status', getRevisionStatus);

export default router;
